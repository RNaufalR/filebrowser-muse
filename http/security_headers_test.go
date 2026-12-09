package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/filebrowser/filebrowser/v2/diskcache"
	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/users"
)

func TestSecurityHeadersAreSetByRouter(t *testing.T) {
	key := []byte("test-signing-key")
	root := t.TempDir()
	st := scopedUserStorage(t, root, users.Permissions{}, key)

	handler, err := NewHandler(nil, diskcache.NewNoOp(), nil, st, &settings.Server{Root: root}, fstest.MapFS{})
	if err != nil {
		t.Fatalf("NewHandler: %v", err)
	}

	req, _ := http.NewRequest(http.MethodGet, "/health", http.NoBody)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health = %d, want 200", rec.Code)
	}

	want := map[string]string{
		"Content-Security-Policy": "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
		"Referrer-Policy":         "same-origin",
		"X-Content-Type-Options":  "nosniff",
		"X-Frame-Options":         "SAMEORIGIN",
	}
	for name, expected := range want {
		if got := rec.Header().Get(name); got != expected {
			t.Errorf("%s = %q, want %q", name, got, expected)
		}
	}
}
