package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/share"
	"github.com/filebrowser/filebrowser/v2/users"
)

// Item 53: a share with MaxDownloads=1 serves exactly one download.
func TestPublicDownloadLimit(t *testing.T) {
	scope := t.TempDir()
	if err := os.WriteFile(filepath.Join(scope, "f.txt"), []byte("data"), 0o644); err != nil {
		t.Fatal(err)
	}

	key := []byte("test-signing-key")
	perm := users.Permissions{Share: true, Download: true}
	st := scopedUserStorage(t, scope, perm, key)
	if err := st.Share.Save(&share.Link{Hash: "h", UserID: 1, Path: "/f.txt", MaxDownloads: 1}); err != nil {
		t.Fatalf("failed to save share: %v", err)
	}

	handler := handle(publicDlHandler, "", st, &settings.Server{})
	get := func() int {
		req, _ := http.NewRequest(http.MethodGet, "h", http.NoBody)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code
	}

	if code := get(); code != http.StatusOK {
		t.Fatalf("first download = %d, want 200", code)
	}
	if code := get(); code != http.StatusGone {
		t.Errorf("second download = %d, want 410", code)
	}

	link, err := st.Share.GetByHash("h")
	if err != nil {
		t.Fatal(err)
	}
	if link.Downloads != 1 {
		t.Errorf("stored download count = %d, want 1", link.Downloads)
	}
}
