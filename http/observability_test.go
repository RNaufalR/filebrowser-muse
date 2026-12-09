package fbhttp

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// A valid inbound request ID is honoured end to end; a dirty or
// oversized one is replaced, never reflected into logs or headers.
func TestRequestIDMiddleware(t *testing.T) {
	echo := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(requestIDFromContext(r.Context())))
	})
	handler := requestIDMiddleware(echo)

	cases := []struct {
		name    string
		inbound string
		honour  bool
	}{
		{"valid id honoured", "abc-DEF_123-xyz", true},
		{"missing id generated", "", false},
		{"spaces rejected", "bad id with spaces", false},
		{"slash rejected", "id/with/slashes", false},
		{"oversized rejected", strings.Repeat("a", 65), false},
		{"max length honoured", strings.Repeat("a", 64), true},
	}
	for _, c := range cases {
		req, _ := http.NewRequest(http.MethodGet, "/api/resources", http.NoBody)
		if c.inbound != "" {
			req.Header.Set(requestIDHeader, c.inbound)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		got := rec.Header().Get(requestIDHeader)
		if c.honour && got != c.inbound {
			t.Errorf("%s: expected inbound ID honoured, got %q", c.name, got)
		}
		if !c.honour {
			if got == c.inbound || !validRequestID(got) {
				t.Errorf("%s: expected a generated valid ID, got %q", c.name, got)
			}
		}
		if rec.Body.String() != got {
			t.Errorf("%s: context ID %q != header ID %q", c.name, rec.Body.String(), got)
		}
	}
}

// Counter definitions (metrics.md): a 403 on POST /api/login is an
// auth failure; a 429 there or on public share paths is a rate-limit
// rejection; the two never double-count.
func TestRuntimeMetricsRecord(t *testing.T) {
	m := newRuntimeMetrics()
	rec := func(method, path string, status int) {
		req, _ := http.NewRequest(method, path, http.NoBody)
		m.record(req, status)
	}

	rec(http.MethodGet, "/api/resources", 200)
	rec(http.MethodGet, "/api/resources", 404)
	rec(http.MethodPost, "/api/login", 403)
	rec(http.MethodPost, "/api/login", 429)
	rec(http.MethodGet, "/api/public/share/abc", 429)
	rec(http.MethodGet, "/api/login", 403) // wrong method: not an auth failure
	rec(http.MethodPost, "/api/resources", 500)

	snap := m.snapshot()
	if snap.RequestsByClass["2xx"] != 1 || snap.RequestsByClass["4xx"] != 5 || snap.RequestsByClass["5xx"] != 1 {
		t.Errorf("status classes wrong: %v", snap.RequestsByClass)
	}
	if snap.AuthFailures != 1 {
		t.Errorf("auth failures = %d, want 1", snap.AuthFailures)
	}
	if snap.RateLimitRejections != 2 {
		t.Errorf("rate-limit rejections = %d, want 2", snap.RateLimitRejections)
	}

	// Snapshots are copies: mutating one must not corrupt the registry.
	snap.RequestsByClass["2xx"] = 999
	if got := m.snapshot().RequestsByClass["2xx"]; got != 1 {
		t.Errorf("snapshot mutation leaked into registry: %d", got)
	}
}

// The counting middleware sees the final status, including an
// implicit 200 from a bare Write.
func TestMetricsMiddlewareCountsFinalStatus(t *testing.T) {
	before := metrics.snapshot().RequestsByClass["4xx"]
	h := metricsMiddleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTeapot)
	}))
	req, _ := http.NewRequest(http.MethodGet, "/api/resources", http.NoBody)
	h.ServeHTTP(httptest.NewRecorder(), req)
	if delta := metrics.snapshot().RequestsByClass["4xx"] - before; delta != 1 {
		t.Errorf("4xx delta = %d, want 1", delta)
	}

	before = metrics.snapshot().RequestsByClass["2xx"]
	h = metricsMiddleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("ok"))
	}))
	h.ServeHTTP(httptest.NewRecorder(), req)
	if delta := metrics.snapshot().RequestsByClass["2xx"] - before; delta != 1 {
		t.Errorf("2xx delta = %d, want 1", delta)
	}
}

// The audit entry for a request carries the request ID assigned by
// the middleware, so an operator can correlate the two.
func TestAuditEntryCarriesRequestID(t *testing.T) {
	tmp := filepath.Join(t.TempDir(), "audit.log")
	old := auditPath
	auditPath = tmp
	defer func() { auditPath = old }()

	inner := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusForbidden) })
	chain := requestIDMiddleware(auditMiddleware(inner))

	req, _ := http.NewRequest(http.MethodPost, "/api/login", strings.NewReader(`{"username":"alice","password":"x"}`))
	req.Header.Set(requestIDHeader, "trace-123_ABC")
	chain.ServeHTTP(httptest.NewRecorder(), req)

	data, err := os.ReadFile(tmp)
	if err != nil {
		t.Fatalf("read audit log: %v", err)
	}
	var entry auditEntry
	if err := json.Unmarshal([]byte(strings.TrimSpace(string(data))), &entry); err != nil {
		t.Fatalf("parse audit entry: %v", err)
	}
	if entry.RequestID != "trace-123_ABC" {
		t.Errorf("audit request_id = %q, want trace-123_ABC", entry.RequestID)
	}
	if entry.Action != "login" || entry.Status != http.StatusForbidden {
		t.Errorf("unexpected entry: %+v", entry)
	}
}

func TestRunHealthCheck(t *testing.T) {
	if c := runHealthCheck("ok", func() error { return nil }); c.Status != "ok" {
		t.Errorf("nil error: status = %q, want ok", c.Status)
	}
	if c := runHealthCheck("bad", func() error { return os.ErrNotExist }); c.Status != "error" {
		t.Errorf("error: status = %q, want error", c.Status)
	}
	start := time.Now()
	c := runHealthCheck("slow", func() error { time.Sleep(3 * healthCheckTimeout); return nil })
	if c.Status != "unknown" {
		t.Errorf("timeout: status = %q, want unknown", c.Status)
	}
	if elapsed := time.Since(start); elapsed > 2*healthCheckTimeout {
		t.Errorf("timeout check took %v, expected ~%v", elapsed, healthCheckTimeout)
	}
}
