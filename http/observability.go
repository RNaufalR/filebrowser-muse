package fbhttp

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Runtime observability (doc Phase 8): a request-ID middleware and a
// small in-memory metrics registry. Everything here is deliberately
// lightweight — no new dependencies, no persistence, no time-series
// store. Counters reset when the process restarts; that limitation is
// part of the documented metric definitions (docs/architecture/
// metrics.md), not a bug to hide.

// ---------------------------------------------------------------------
// Process start

var (
	startOnce sync.Once
	startedAt time.Time
)

// markStarted records the process start time the first time the HTTP
// handler is constructed. Uptime and the metrics window are both
// anchored here.
func markStarted() {
	startOnce.Do(func() { startedAt = time.Now() })
}

func processStartedAt() time.Time {
	markStarted()
	return startedAt
}

// ---------------------------------------------------------------------
// Request IDs

const requestIDHeader = "X-Request-Id"

// maxRequestIDLength bounds an inbound request ID. The accepted
// alphabet is the URL/log-safe set [A-Za-z0-9-_]: anything else
// (spaces, control characters, log-injection attempts) is rejected
// and replaced with a generated ID.
const maxRequestIDLength = 64

type requestIDContextKey struct{}

func validRequestID(s string) bool {
	if len(s) == 0 || len(s) > maxRequestIDLength {
		return false
	}
	for _, c := range s {
		switch {
		case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z', c >= '0' && c <= '9', c == '-', c == '_':
		default:
			return false
		}
	}
	return true
}

func newRequestID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		// crypto/rand failure leaves no safe source of uniqueness;
		// fall back to a timestamp so the header is still well-formed.
		return "t" + time.Now().UTC().Format("20060102150405.000000000")
	}
	return hex.EncodeToString(b[:])
}

// requestIDFromContext returns the request ID assigned by
// requestIDMiddleware, or "" when the middleware did not run.
func requestIDFromContext(ctx context.Context) string {
	if v, ok := ctx.Value(requestIDContextKey{}).(string); ok {
		return v
	}
	return ""
}

// requestIDMiddleware assigns every request an ID: a valid inbound
// X-Request-Id is honoured, anything else is replaced. The ID is set
// on the response header, stored in the request context for the audit
// log, and is never treated as a credential or authorization input.
func requestIDMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get(requestIDHeader)
		if !validRequestID(id) {
			id = newRequestID()
		}
		w.Header().Set(requestIDHeader, id)
		ctx := context.WithValue(r.Context(), requestIDContextKey{}, id)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// ---------------------------------------------------------------------
// Runtime metrics

// runtimeMetrics is a thread-safe set of counters describing traffic
// since process start. Definitions (metrics.md):
//
//   - RequestsByClass: completed responses grouped by status class.
//   - AuthFailures: POST /api/login responses with status 403 (the
//     credential check rejected the attempt). A 429 is not counted
//     here — the attempt was rejected before any credential check.
//   - RateLimitRejections: responses with status 429 on the paths
//     guarded by a limiter (POST /api/login, /api/public/*). Counted
//     from the final response status, so it measures rejections the
//     client actually received.
type runtimeMetrics struct {
	mu                  sync.Mutex
	requestsByClass     map[string]int64
	authFailures        int64
	rateLimitRejections int64
}

func newRuntimeMetrics() *runtimeMetrics {
	return &runtimeMetrics{requestsByClass: map[string]int64{}}
}

var metrics = newRuntimeMetrics()

func statusClass(status int) string {
	switch {
	case status >= 200 && status < 300:
		return "2xx"
	case status >= 300 && status < 400:
		return "3xx"
	case status >= 400 && status < 500:
		return "4xx"
	case status >= 500:
		return "5xx"
	default:
		return "other"
	}
}

func (m *runtimeMetrics) record(r *http.Request, status int) {
	class := statusClass(status)
	m.mu.Lock()
	defer m.mu.Unlock()
	m.requestsByClass[class]++
	if r.Method == http.MethodPost && r.URL.Path == "/api/login" && status == http.StatusForbidden {
		m.authFailures++
	}
	if status == http.StatusTooManyRequests &&
		(r.URL.Path == "/api/login" || strings.HasPrefix(r.URL.Path, "/api/public/")) {
		m.rateLimitRejections++
	}
}

type metricsSnapshot struct {
	StartedAt           time.Time
	RequestsByClass     map[string]int64
	AuthFailures        int64
	RateLimitRejections int64
}

func (m *runtimeMetrics) snapshot() metricsSnapshot {
	m.mu.Lock()
	defer m.mu.Unlock()
	byClass := make(map[string]int64, len(m.requestsByClass))
	for k, v := range m.requestsByClass {
		byClass[k] = v
	}
	return metricsSnapshot{
		StartedAt:           processStartedAt(),
		RequestsByClass:     byClass,
		AuthFailures:        m.authFailures,
		RateLimitRejections: m.rateLimitRejections,
	}
}

// statusCaptureWriter records the final status code while passing
// writes through untouched. An implicit 200 (Write without
// WriteHeader) is captured as 200.
type statusCaptureWriter struct {
	http.ResponseWriter
	status int
	wrote  bool
}

func (w *statusCaptureWriter) WriteHeader(code int) {
	if !w.wrote {
		w.status = code
		w.wrote = true
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusCaptureWriter) Write(b []byte) (int, error) {
	if !w.wrote {
		w.status = http.StatusOK
		w.wrote = true
	}
	return w.ResponseWriter.Write(b)
}

// Unwrap lets http.ResponseController reach the underlying writer
// (needed by handlers that flush, e.g. downloads).
func (w *statusCaptureWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func metricsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cw := &statusCaptureWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(cw, r)
		metrics.record(r, cw.status)
	})
}
