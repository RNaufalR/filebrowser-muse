package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/users"
)

func TestImportFromURL(t *testing.T) {
	remote := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("hello import"))
	}))
	defer remote.Close()

	key := []byte("test-signing-key")
	perm := users.Permissions{Create: true}
	scope := t.TempDir()
	st := scopedUserStorage(t, scope, perm, key)
	token := signToken(t, perm, key)

	post := func(body string) *httptest.ResponseRecorder {
		req, _ := http.NewRequest(http.MethodPost, "/api/import", strings.NewReader(body))
		req.Header.Set("X-Auth", token)
		rec := httptest.NewRecorder()
		handle(importURLHandler, "", st, &settings.Server{}).ServeHTTP(rec, req)
		return rec
	}

	if rec := post(`{"url":"` + remote.URL + `/hello.txt","dest":"/"}`); rec.Code != http.StatusOK {
		t.Fatalf("import = %d, body=%q; want 200", rec.Code, rec.Body.String())
	}
	data, err := os.ReadFile(filepath.Join(scope, "hello.txt"))
	if err != nil || string(data) != "hello import" {
		t.Fatalf("imported file = %q, err=%v", data, err)
	}

	if rec := post(`{"url":"ftp://example.com/x","dest":"/"}`); rec.Code != http.StatusBadRequest {
		t.Errorf("ftp import = %d, want 400", rec.Code)
	}
	if rec := post(`{"url":"` + remote.URL + `/hello.txt","dest":"/"}`); rec.Code != http.StatusConflict {
		t.Errorf("re-import over existing file = %d, want 409", rec.Code)
	}
}
