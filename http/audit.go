package fbhttp

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/tomasen/realip"
)

// Audit log (item 64). Important actions — logins, uploads, deletes,
// moves, shares and downloads — are appended as JSON lines to a log
// file outside the served tree whenever possible. The file location
// defaults to "audit.log" in the server's working directory (the
// deployment starts the server from its config directory) and can be
// overridden with the FB_AUDIT_LOG environment variable.

type auditEntry struct {
	Time      string `json:"time"`
	User      string `json:"user"`
	Action    string `json:"action"`
	Path      string `json:"path"`
	Status    int    `json:"status"`
	IP        string `json:"ip"`
	RequestID string `json:"request_id,omitempty"`
}

var (
	auditMu   sync.Mutex
	auditPath = func() string {
		if p := os.Getenv("FB_AUDIT_LOG"); p != "" {
			return p
		}
		return "audit.log"
	}()
)

func writeAudit(entry auditEntry) {
	auditMu.Lock()
	defer auditMu.Unlock()
	f, err := os.OpenFile(auditPath, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	line, err := json.Marshal(entry)
	if err != nil {
		return
	}
	_, _ = f.Write(append(line, '\n'))
}

type auditResponseWriter struct {
	http.ResponseWriter
	status int
}

func (w *auditResponseWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

// auditAction classifies a request into an auditable action, or ""
// when the request is not auditable.
func auditAction(r *http.Request) string {
	p := r.URL.Path
	switch {
	case p == "/api/login" && r.Method == http.MethodPost:
		return "login"
	case strings.HasPrefix(p, "/api/resources"):
		switch r.Method {
		case http.MethodPost:
			return "create"
		case http.MethodPut:
			return "save"
		case http.MethodPatch:
			return "move"
		case http.MethodDelete:
			return "delete"
		}
	case strings.HasPrefix(p, "/api/tus") && r.Method == http.MethodPost:
		return "upload"
	case p == "/api/share" || strings.HasPrefix(p, "/api/share/"):
		if r.Method == http.MethodPost {
			return "share.create"
		}
		if r.Method == http.MethodDelete {
			return "share.delete"
		}
	case strings.HasPrefix(p, "/api/raw") && r.Method == http.MethodGet:
		return "download"
	case strings.HasPrefix(p, "/api/public/share") && r.Method == http.MethodGet:
		// Metadata view of a public share. Recorded with its response
		// status, so a 200 entry is an access that actually happened
		// (after share authentication inside the handler).
		return "share.access"
	case strings.HasPrefix(p, "/api/public/dl") && r.Method == http.MethodGet:
		return "share.download"
	case strings.HasPrefix(p, "/api/users"):
		switch r.Method {
		case http.MethodPost:
			return "user.create"
		case http.MethodPut:
			return "user.update"
		case http.MethodDelete:
			return "user.delete"
		}
	}
	return ""
}

// auditUsername extracts the username claim from the request's JWT
// without verifying it — the value is only recorded in the audit log,
// never used for authorization.
func auditUsername(r *http.Request) string {
	token := r.Header.Get("X-Auth")
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return ""
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return ""
	}
	var claims struct {
		User struct {
			Username string `json:"username"`
		} `json:"user"`
	}
	if err := json.Unmarshal(payload, &claims); err != nil {
		return ""
	}
	return claims.User.Username
}

// auditHashPseudonym returns a stable, non-reversible stand-in for a
// share credential: "sha256:" plus the first 12 hex characters of its
// SHA-256. An operator can correlate entries about the same share
// without the log becoming a list of working share links.
func auditHashPseudonym(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return "sha256:" + hex.EncodeToString(sum[:6])
}

// redactAuditPath strips share credentials out of a path destined for
// the audit log. A share hash is a bearer credential and the bypass
// token of a password-protected share is worse, so neither may ever be
// written to the log in raw form:
//
//   - /api/public/(dl|share)/<hash>/... — the hash segment is replaced
//     by its pseudonym;
//   - DELETE /api/share/<hash> — same replacement;
//   - any "token" or "auth" query parameter value becomes "redacted";
//     an unparseable query string is dropped entirely.
func redactAuditPath(r *http.Request, rawPath string) string {
	pathPart, queryPart := rawPath, ""
	if i := strings.Index(rawPath, "?"); i >= 0 {
		pathPart, queryPart = rawPath[:i], rawPath[i+1:]
	}

	segments := strings.Split(pathPart, "/")
	redact := func(idx int) {
		if idx < len(segments) && segments[idx] != "" {
			segments[idx] = auditHashPseudonym(segments[idx])
		}
	}
	switch {
	case len(segments) > 4 && segments[1] == "api" && segments[2] == "public":
		redact(4)
	case len(segments) > 3 && segments[1] == "api" && segments[2] == "share" && r.Method == http.MethodDelete:
		redact(3)
	}

	out := strings.Join(segments, "/")
	if queryPart != "" {
		out += "?" + redactAuditQuery(queryPart)
	}
	return out
}

func redactAuditQuery(q string) string {
	values, err := url.ParseQuery(q)
	if err != nil {
		return ""
	}
	for _, key := range []string{"token", "auth"} {
		if _, ok := values[key]; ok {
			values.Set(key, "redacted")
		}
	}
	return values.Encode()
}

func auditMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		action := auditAction(r)
		if action == "" {
			next.ServeHTTP(w, r)
			return
		}

		username := auditUsername(r)
		if action == "login" && r.Body != nil {
			// recover the attempted username from the login body
			body, err := io.ReadAll(io.LimitReader(r.Body, 8192))
			if err == nil {
				r.Body = io.NopCloser(bytes.NewReader(body))
				var login struct {
					Username string `json:"username"`
				}
				if json.Unmarshal(body, &login) == nil {
					username = login.Username
				}
			}
		}

		aw := &auditResponseWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(aw, r)

		path := r.URL.Path
		if r.URL.RawQuery != "" && (action == "move" || action == "download") {
			path += "?" + r.URL.RawQuery
		}
		path = redactAuditPath(r, path)
		writeAudit(auditEntry{
			Time:      time.Now().UTC().Format(time.RFC3339),
			User:      username,
			Action:    action,
			Path:      path,
			Status:    aw.status,
			IP:        realip.FromRequest(r),
			RequestID: requestIDFromContext(r.Context()),
		})
	})
}
