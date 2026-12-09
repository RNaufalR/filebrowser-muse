package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The audit log must never become a list of working share links:
// share hashes and bypass tokens are redacted to stable pseudonyms,
// while ordinary paths stay untouched for operator usefulness.
func TestRedactAuditPath(t *testing.T) {
	const hash = "supersecrethash"
	cases := []struct {
		method, path string
		mustContain  string
		mustNotLeak  string
	}{
		{"GET", "/api/public/dl/" + hash + "/file.txt", "sha256:", hash},
		{"GET", "/api/public/share/" + hash, "sha256:", hash},
		{"DELETE", "/api/share/" + hash, "sha256:", hash},
		{"GET", "/api/share/some/file.txt", "/api/share/some/file.txt", ""},
		{"POST", "/api/share/some/file.txt", "/api/share/some/file.txt", ""},
		{"GET", "/api/resources/docs/readme.md", "/api/resources/docs/readme.md", ""},
		{"GET", "/api/public/dl/" + hash + "/f.txt?token=bypasstoken", "token=redacted", "bypasstoken"},
	}
	for _, c := range cases {
		req, _ := http.NewRequest(c.method, c.path, http.NoBody)
		got := redactAuditPath(req, req.URL.RequestURI())
		if c.mustContain != "" && !strings.Contains(got, c.mustContain) {
			t.Errorf("%s %s: expected %q in %q", c.method, c.path, c.mustContain, got)
		}
		if c.mustNotLeak != "" && strings.Contains(got, c.mustNotLeak) {
			t.Errorf("%s %s: leaked %q in %q", c.method, c.path, c.mustNotLeak, got)
		}
	}

	// Pseudonyms are stable for the same secret and differ across secrets.
	req, _ := http.NewRequest(http.MethodGet, "/api/public/dl/"+hash, http.NoBody)
	a := redactAuditPath(req, req.URL.RequestURI())
	b := redactAuditPath(req, req.URL.RequestURI())
	if a != b {
		t.Errorf("pseudonym not stable: %q vs %q", a, b)
	}
	req2, _ := http.NewRequest(http.MethodGet, "/api/public/dl/differenthash", http.NoBody)
	if c := redactAuditPath(req2, req2.URL.RequestURI()); c == a {
		t.Errorf("different hashes produced the same pseudonym: %q", c)
	}
}

// End to end: a share download request flowing through the middleware
// leaves a redacted audit entry, and the public share metadata view is
// classified as an observed access.
func TestAuditMiddlewareRedactsShareDownload(t *testing.T) {
	tmp := filepath.Join(t.TempDir(), "audit.log")
	old := auditPath
	auditPath = tmp
	t.Cleanup(func() { auditPath = old })

	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	handler := auditMiddleware(next)

	req := httptest.NewRequest(http.MethodGet, "/api/public/dl/tophash/file.txt?token=topsecret", http.NoBody)
	handler.ServeHTTP(httptest.NewRecorder(), req)

	req2 := httptest.NewRequest(http.MethodGet, "/api/public/share/tophash", http.NoBody)
	handler.ServeHTTP(httptest.NewRecorder(), req2)

	data, err := os.ReadFile(tmp)
	if err != nil {
		t.Fatalf("read audit log: %v", err)
	}
	log := string(data)
	if strings.Contains(log, "tophash") || strings.Contains(log, "topsecret") {
		t.Fatalf("audit log leaked a share credential: %s", log)
	}
	if !strings.Contains(log, `"action":"share.download"`) {
		t.Errorf("share.download entry missing: %s", log)
	}
	if !strings.Contains(log, `"action":"share.access"`) {
		t.Errorf("share.access entry missing: %s", log)
	}
	if !strings.Contains(log, "sha256:") {
		t.Errorf("redacted pseudonym missing: %s", log)
	}
}
