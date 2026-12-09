package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/share"
	"github.com/filebrowser/filebrowser/v2/users"
)

func TestResourceTraversalCannotEscapeUserScope(t *testing.T) {
	root := t.TempDir()
	userScope := filepath.Join(root, "user")
	outside := filepath.Join(root, "outside")
	for _, dir := range []string{userScope, outside} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(outside, "outside.txt"), []byte("OUTSIDE-SECRET"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(userScope, "inside.txt"), []byte("INSIDE"), 0o600); err != nil {
		t.Fatal(err)
	}

	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := scopedUserStorage(t, userScope, perm, key)
	signed := signToken(t, perm, key)

	paths := []string{
		"/../outside.txt",
		"/%2e%2e/outside.txt",
		"/inside/../../outside.txt",
		"/..%2foutside.txt",
		"/..\\outside.txt",
	}
	for _, path := range paths {
		t.Run(path, func(t *testing.T) {
			req, _ := http.NewRequest(http.MethodGet, path, http.NoBody)
			req.Header.Set("X-Auth", signed)
			rec := httptest.NewRecorder()
			handle(resourceGetHandler, "", st, &settings.Server{}).ServeHTTP(rec, req)
			if rec.Code == http.StatusOK || strings.Contains(rec.Body.String(), "OUTSIDE-SECRET") {
				t.Fatalf("traversal path %q escaped scope: status=%d body=%q", path, rec.Code, rec.Body.String())
			}
		})
	}
}

func TestPublicShareExpiredAndWrongPasswordAreRejected(t *testing.T) {
	root := t.TempDir()
	userScope := filepath.Join(root, "user")
	if err := os.MkdirAll(userScope, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(userScope, "file.txt"), []byte("SHARED"), 0o600); err != nil {
		t.Fatal(err)
	}

	key := []byte("test-signing-key")
	perm := users.Permissions{Share: true, Download: true}
	st := scopedUserStorage(t, userScope, perm, key)

	if err := st.Share.Save(&share.Link{
		Hash:   "expired",
		UserID: 1,
		Path:   "/file.txt",
		Expire: time.Now().Add(-time.Hour).Unix(),
	}); err != nil {
		t.Fatalf("save expired share: %v", err)
	}

	passwordHash, err := bcrypt.GenerateFromPassword([]byte("CorrectSharePassword123!"), bcrypt.MinCost)
	if err != nil {
		t.Fatalf("hash share password: %v", err)
	}
	if err := st.Share.Save(&share.Link{
		Hash:         "protected",
		UserID:       1,
		Path:         "/file.txt",
		PasswordHash: string(passwordHash),
		Token:        "server-side-token",
	}); err != nil {
		t.Fatalf("save protected share: %v", err)
	}

	getShare := func(hash, password string) *httptest.ResponseRecorder {
		req, _ := http.NewRequest(http.MethodGet, "/api/public/share/"+hash, http.NoBody)
		if password != "" {
			req.Header.Set("X-SHARE-PASSWORD", password)
		}
		rec := httptest.NewRecorder()
		handle(publicShareHandler, "/api/public/share/", st, &settings.Server{Root: root}).ServeHTTP(rec, req)
		return rec
	}

	if rec := getShare("expired", ""); rec.Code != http.StatusNotFound {
		t.Errorf("expired share = %d, want 404; body=%q", rec.Code, rec.Body.String())
	}
	if rec := getShare("protected", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("protected share without password = %d, want 401", rec.Code)
	}
	if rec := getShare("protected", "WrongSharePassword123!"); rec.Code != http.StatusUnauthorized {
		t.Errorf("protected share with wrong password = %d, want 401", rec.Code)
	}
	if rec := getShare("protected", "CorrectSharePassword123!"); rec.Code != http.StatusOK {
		t.Errorf("protected share with correct password = %d, want 200; body=%q", rec.Code, rec.Body.String())
	}
}
