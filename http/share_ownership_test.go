package fbhttp

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/asdine/storm/v3"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/share"
	"github.com/filebrowser/filebrowser/v2/storage"
	"github.com/filebrowser/filebrowser/v2/storage/bolt"
	"github.com/filebrowser/filebrowser/v2/users"
)

// twoUserShareFixture builds a root with two disjoint user scopes
// (alice, bob), one share each, plus an admin, in a temporary Bolt DB.
type twoUserShareFixture struct {
	t     *testing.T
	root  string
	store *storage.Storage
	key   []byte
	alice *users.User
	bob   *users.User
	admin *users.User
	perm  users.Permissions
}

func newTwoUserShareFixture(t *testing.T) *twoUserShareFixture {
	t.Helper()
	root := t.TempDir()
	for _, scope := range []string{"alice", "bob"} {
		dir := filepath.Join(root, scope)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "file.txt"), []byte("data-"+scope), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	db, err := storm.Open(filepath.Join(t.TempDir(), "db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	st, err := bolt.NewStorage(db)
	if err != nil {
		t.Fatalf("storage: %v", err)
	}

	perm := users.Permissions{Share: true, Download: true}
	mk := func(name, scope string, p users.Permissions) *users.User {
		u := &users.User{Username: name, Password: "pw", Scope: "/" + scope, Perm: p}
		if scope == "" {
			u.Scope = "/"
		}
		if err := st.Users.Save(u); err != nil {
			t.Fatalf("save user %s: %v", name, err)
		}
		return u
	}
	f := &twoUserShareFixture{t: t, root: root, store: st, key: []byte("test-signing-key"), perm: perm}
	f.alice = mk("alice", "alice", perm)
	f.bob = mk("bob", "bob", perm)
	f.admin = mk("admin", "", users.Permissions{Admin: true, Share: true, Download: true})

	if err := st.Share.Save(&share.Link{Hash: "alicehash", UserID: f.alice.ID, Path: "/file.txt"}); err != nil {
		t.Fatal(err)
	}
	if err := st.Share.Save(&share.Link{Hash: "bobhash", UserID: f.bob.ID, Path: "/file.txt"}); err != nil {
		t.Fatal(err)
	}
	if err := st.Settings.Save(&settings.Settings{Key: f.key}); err != nil {
		t.Fatal(err)
	}
	return f
}

func (f *twoUserShareFixture) token(u *users.User) string {
	return signShareTestToken(f.t, u.ID, u.Username, u.Perm, f.key)
}

func listHashes(t *testing.T, f *twoUserShareFixture, u *users.User) []string {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, "/api/shares", http.NoBody)
	req.Header.Set("X-Auth", f.token(u))
	rec := httptest.NewRecorder()
	handle(shareListHandler, "", f.store, &settings.Server{Root: f.root}).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("list as %s: expected 200, got %d: %s", u.Username, rec.Code, rec.Body.String())
	}
	var links []struct {
		Hash string `json:"hash"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &links); err != nil {
		t.Fatalf("decode list: %v", err)
	}
	hashes := make([]string, 0, len(links))
	for _, l := range links {
		hashes = append(hashes, l.Hash)
	}
	return hashes
}

// A non-admin must only ever see their own shares; an admin sees all.
func TestShareListIsolatesUsers(t *testing.T) {
	f := newTwoUserShareFixture(t)

	if got := listHashes(t, f, f.alice); len(got) != 1 || got[0] != "alicehash" {
		t.Fatalf("alice should see only her share, got %v", got)
	}
	if got := listHashes(t, f, f.bob); len(got) != 1 || got[0] != "bobhash" {
		t.Fatalf("bob should see only his share, got %v", got)
	}
	if got := listHashes(t, f, f.admin); len(got) != 2 {
		t.Fatalf("admin should see both shares, got %v", got)
	}
}

// A non-admin must not be able to revoke another user's share.
func TestShareDeleteForbiddenAcrossUsers(t *testing.T) {
	f := newTwoUserShareFixture(t)

	req, _ := http.NewRequest(http.MethodDelete, "/alicehash", http.NoBody)
	req.Header.Set("X-Auth", f.token(f.bob))
	rec := httptest.NewRecorder()
	handle(shareDeleteHandler, "", f.store, &settings.Server{Root: f.root}).ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 deleting another user's share, got %d", rec.Code)
	}
	if _, err := f.store.Share.GetByHash("alicehash"); err != nil {
		t.Fatalf("alice's share must survive bob's delete attempt: %v", err)
	}

	// The owner can delete it.
	req, _ = http.NewRequest(http.MethodDelete, "/alicehash", http.NoBody)
	req.Header.Set("X-Auth", f.token(f.alice))
	rec = httptest.NewRecorder()
	handle(shareDeleteHandler, "", f.store, &settings.Server{Root: f.root}).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("owner delete: expected 200, got %d", rec.Code)
	}
	if _, err := f.store.Share.GetByHash("alicehash"); err == nil {
		t.Fatal("share should be gone after owner delete")
	}
}

// Revoking a share must immediately cut public access, and a share
// whose target file was deleted must fail safe with 404.
func TestPublicShareRevokeAndDeletedTarget(t *testing.T) {
	f := newTwoUserShareFixture(t)

	public := func(hash string) int {
		req := newHTTPRequest(t, func(r *http.Request) { r.URL.Path = hash })
		rec := httptest.NewRecorder()
		handle(publicShareHandler, "", f.store, &settings.Server{Root: f.root}).ServeHTTP(rec, req)
		return rec.Code
	}

	if code := public("alicehash"); code != http.StatusOK {
		t.Fatalf("public access before revoke: expected 200, got %d", code)
	}

	// Revoke via the API as the owner.
	req, _ := http.NewRequest(http.MethodDelete, "/alicehash", http.NoBody)
	req.Header.Set("X-Auth", f.token(f.alice))
	rec := httptest.NewRecorder()
	handle(shareDeleteHandler, "", f.store, &settings.Server{Root: f.root}).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("revoke: expected 200, got %d", rec.Code)
	}
	if code := public("alicehash"); code != http.StatusNotFound {
		t.Fatalf("public access after revoke: expected 404, got %d", code)
	}

	// Bob's share target disappears from disk: access must 404, not leak.
	if err := os.Remove(filepath.Join(f.root, "bob", "file.txt")); err != nil {
		t.Fatal(err)
	}
	if code := public("bobhash"); code != http.StatusNotFound {
		t.Fatalf("public access to deleted target: expected 404, got %d", code)
	}
}
