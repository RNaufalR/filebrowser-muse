package fbhttp

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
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
	Time   string `json:"time"`
	User   string `json:"user"`
	Action string `json:"action"`
	Path   string `json:"path"`
	Status int    `json:"status"`
	IP     string `json:"ip"`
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
		writeAudit(auditEntry{
			Time:   time.Now().UTC().Format(time.RFC3339),
			User:   username,
			Action: action,
			Path:   path,
			Status: aw.status,
			IP:     realip.FromRequest(r),
		})
	})
}
