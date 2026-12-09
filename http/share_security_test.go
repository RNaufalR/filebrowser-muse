package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/asdine/storm/v3"
	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/share"
	"github.com/filebrowser/filebrowser/v2/storage/bolt"
	"github.com/filebrowser/filebrowser/v2/users"
)

// publicShareFixture wires a public handler to a store holding a
// single share for a MemMapFs-backed owner (mirrors public_test.go).
func publicShareFixture(t *testing.T, link *share.Link) http.Handler {
	t.Helper()
	db, err := storm.Open(filepath.Join(t.TempDir(), "db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	storage, err := bolt.NewStorage(db)
	if err != nil {
		t.Fatalf("storage: %v", err)
	}
	if err := storage.Share.Save(link); err != nil {
		t.Fatalf("save share: %v", err)
	}
	if err := storage.Users.Save(&users.User{
		Username: "owner",
		Password: "pw",
		Perm:     users.Permissions{Share: true, Download: true},
	}); err != nil {
		t.Fatalf("save user: %v", err)
	}
	if err := storage.Settings.Save(&settings.Settings{Key: []byte("key")}); err != nil {
		t.Fatalf("save settings: %v", err)
	}
	storage.Users = &customFSUser{Store: storage.Users, fs: &afero.MemMapFs{}}
	return handle(publicShareHandler, "", storage, &settings.Server{})
}

const shareTestBcrypt = "$2y$10$TFAmdCbyd/mEZDe5fUeZJu.MaJQXRTwdqb/IQV.eTn6dWrF58gCSe" // "password"

// Wrong share passwords are rate limited per IP+share: after 10
// failures even the correct password gets 429 until the window lapses.
// Requests that present no password (the normal first load that
// triggers the password prompt) are never counted or blocked.
func TestPublicSharePasswordRateLimit(t *testing.T) {
	handler := publicShareFixture(t, &share.Link{
		Hash: "ratelimithash", UserID: 1, PasswordHash: shareTestBcrypt, Token: "tok",
	})

	attempt := func(password string) int {
		req := newHTTPRequest(t, func(r *http.Request) {
			r.URL.Path = "ratelimithash"
			r.RemoteAddr = "203.0.113.7:5555"
			if password != "" {
				r.Header.Set("X-SHARE-PASSWORD", password)
			}
		})
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code
	}

	// Opening the link without a password: 401, and must not count.
	for i := 0; i < 3; i++ {
		if code := attempt(""); code != http.StatusUnauthorized {
			t.Fatalf("no-password attempt %d: expected 401, got %d", i, code)
		}
	}
	for i := 0; i < maxShareAuthFailures; i++ {
		if code := attempt("wrong"); code != http.StatusUnauthorized {
			t.Fatalf("wrong-password attempt %d: expected 401, got %d", i, code)
		}
	}
	if code := attempt("password"); code != http.StatusTooManyRequests {
		t.Fatalf("correct password while limited: expected 429, got %d", code)
	}
	// A different share from the same IP is unaffected.
	handler2 := publicShareFixture(t, &share.Link{
		Hash: "othershare", UserID: 1, PasswordHash: shareTestBcrypt, Token: "tok",
	})
	req := newHTTPRequest(t, func(r *http.Request) {
		r.URL.Path = "othershare"
		r.RemoteAddr = "203.0.113.7:5555"
		r.Header.Set("X-SHARE-PASSWORD", "password")
	})
	rec := httptest.NewRecorder()
	handler2.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("other share from same IP: expected 200, got %d", rec.Code)
	}
}

// Public share responses must not be stored by caches, so revocation
// cannot be undone by a cached copy.
func TestPublicShareResponsesAreNotCacheable(t *testing.T) {
	handler := publicShareFixture(t, &share.Link{Hash: "cachehash", UserID: 1})
	req := newHTTPRequest(t, func(r *http.Request) { r.URL.Path = "cachehash" })
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("expected Cache-Control: no-store, got %q", cc)
	}
}
