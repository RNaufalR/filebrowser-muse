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

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/share"
)

type overviewResponse struct {
	Version string `json:"version"`
	Users   struct {
		Total int `json:"total"`
	} `json:"users"`
	Shares struct {
		Total             int `json:"total"`
		Active            int `json:"active"`
		PasswordProtected int `json:"passwordProtected"`
		Exhausted         int `json:"exhausted"`
		Expired           int `json:"expired"`
	} `json:"shares"`
	Disk *struct {
		Total uint64 `json:"total"`
		Used  uint64 `json:"used"`
	} `json:"disk"`
	Provider struct {
		Name string `json:"name"`
	} `json:"provider"`
	Health struct {
		Status string `json:"status"`
	} `json:"health"`
	Security    *overviewSecurity `json:"security"`
	Unavailable []string          `json:"unavailable"`
}

func getOverview(t *testing.T, f *twoUserShareFixture, token string) (*httptest.ResponseRecorder, *overviewResponse) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, "/api/admin/overview", http.NoBody)
	if token != "" {
		req.Header.Set("X-Auth", token)
	}
	rec := httptest.NewRecorder()
	handle(adminOverviewHandler, "", f.store, &settings.Server{Root: f.root}).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		return rec, nil
	}
	var ov overviewResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &ov); err != nil {
		t.Fatalf("decode overview: %v", err)
	}
	return rec, &ov
}

// The overview aggregates only real backend facts, and only for
// admins: non-admins get 403, anonymous callers 401, and no user's
// individual data appears in the payload.
func TestAdminOverviewAuthorizationAndContent(t *testing.T) {
	f := newTwoUserShareFixture(t)

	if rec, _ := getOverview(t, f, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous: expected 401, got %d", rec.Code)
	}
	if rec, _ := getOverview(t, f, f.token(f.alice)); rec.Code != http.StatusForbidden {
		t.Fatalf("non-admin: expected 403, got %d", rec.Code)
	}

	rec, ov := getOverview(t, f, f.token(f.admin))
	if rec.Code != http.StatusOK || ov == nil {
		t.Fatalf("admin: expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if ov.Users.Total != 3 {
		t.Errorf("users total = %d, want 3", ov.Users.Total)
	}
	if ov.Shares.Total != 2 || ov.Shares.Active != 2 {
		t.Errorf("shares = %+v, want total 2 active 2", ov.Shares)
	}
	if ov.Provider.Name != "local" {
		t.Errorf("provider = %q, want local", ov.Provider.Name)
	}
	if ov.Health.Status != "ok" {
		t.Errorf("health = %q, want ok", ov.Health.Status)
	}
	if ov.Disk == nil || ov.Disk.Total == 0 {
		t.Errorf("disk usage missing: %+v", ov.Disk)
	}
	foundUnavailable := false
	for _, u := range ov.Unavailable {
		if u == "onlineUsers" {
			foundUnavailable = true
		}
	}
	if !foundUnavailable {
		t.Errorf("unavailable list must name onlineUsers, got %v", ov.Unavailable)
	}
	// Isolation: the aggregate must not leak individual usernames.
	if strings.Contains(rec.Body.String(), "alice") || strings.Contains(rec.Body.String(), "bob") {
		t.Errorf("overview leaks per-user data: %s", rec.Body.String())
	}
}

// Expired and exhausted shares are counted from storage as it
// actually is. Expired links must be counted via AllIncludingExpired:
// the purging All() would report zero by construction.
func TestAdminOverviewShareAccounting(t *testing.T) {
	f := newTwoUserShareFixture(t)

	past := time.Now().Add(-time.Hour).Unix()
	if err := f.store.Share.Save(&share.Link{Hash: "expiredhash", UserID: f.alice.ID, Path: "/file.txt", Expire: past}); err != nil {
		t.Fatal(err)
	}
	if err := f.store.Share.Save(&share.Link{Hash: "exhaustedhash", UserID: f.alice.ID, Path: "/file.txt", MaxDownloads: 2, Downloads: 2, PasswordHash: "x"}); err != nil {
		t.Fatal(err)
	}

	_, ov := getOverview(t, f, f.token(f.admin))
	if ov == nil {
		t.Fatal("overview failed")
	}
	if ov.Shares.Total != 4 {
		t.Errorf("total = %d, want 4", ov.Shares.Total)
	}
	if ov.Shares.Expired != 1 {
		t.Errorf("expired = %d, want 1", ov.Shares.Expired)
	}
	if ov.Shares.Exhausted != 1 {
		t.Errorf("exhausted = %d, want 1", ov.Shares.Exhausted)
	}
	if ov.Shares.PasswordProtected != 1 {
		t.Errorf("passwordProtected = %d, want 1", ov.Shares.PasswordProtected)
	}
	if ov.Shares.Active != 2 {
		t.Errorf("active = %d, want 2", ov.Shares.Active)
	}
}

// The security summary is derived from the audit tail with its
// window stated; a missing audit file yields a null summary, not
// fabricated zeros.
func TestAdminOverviewSecuritySummary(t *testing.T) {
	f := newTwoUserShareFixture(t)

	tmp := filepath.Join(t.TempDir(), "audit.log")
	old := auditPath
	auditPath = tmp
	defer func() { auditPath = old }()

	// Missing file → security must be null.
	_, ov := getOverview(t, f, f.token(f.admin))
	if ov == nil {
		t.Fatal("overview failed")
	}
	if ov.Security != nil {
		t.Fatalf("security should be null without an audit log, got %+v", ov.Security)
	}

	lines := []auditEntry{
		{Time: "2026-12-09T00:00:00Z", Action: "login", Status: 403},
		{Time: "2026-12-09T00:01:00Z", Action: "login", Status: 429},
		{Time: "2026-12-09T00:02:00Z", Action: "login", Status: 200},
		{Time: "2026-12-09T00:03:00Z", Action: "share.access", Status: 200, Path: "/api/public/share/sha256:abc"},
		{Time: "2026-12-09T00:04:00Z", Action: "share.access", Status: 401, Path: "/api/public/share/sha256:abc"},
		{Time: "2026-12-09T00:05:00Z", Action: "share.download", Status: 200},
		{Time: "2026-12-09T00:06:00Z", Action: "share.create", Status: 200},
		{Time: "2026-12-09T00:07:00Z", Action: "share.delete", Status: 200},
	}
	var sb strings.Builder
	for _, e := range lines {
		b, _ := json.Marshal(e)
		sb.Write(b)
		sb.WriteByte('\n')
	}
	if err := os.WriteFile(tmp, []byte(sb.String()), 0o600); err != nil {
		t.Fatal(err)
	}

	_, ov = getOverview(t, f, f.token(f.admin))
	if ov == nil || ov.Security == nil {
		t.Fatal("security summary missing")
	}
	s := ov.Security
	if s.WindowEntries != len(lines) || s.WindowLimit != auditSummaryWindow {
		t.Errorf("window = %d/%d, want %d/%d", s.WindowEntries, s.WindowLimit, len(lines), auditSummaryWindow)
	}
	if s.LoginFailures != 1 || s.LoginRateLimited != 1 {
		t.Errorf("login counts wrong: %+v", s)
	}
	if s.ShareAccesses != 2 || s.ShareAccessFails != 1 || s.ShareDownloads != 1 {
		t.Errorf("share access counts wrong: %+v", s)
	}
	if s.SharesCreated != 1 || s.SharesDeleted != 1 {
		t.Errorf("share lifecycle counts wrong: %+v", s)
	}
	if s.LastEventAt != "2026-12-09T00:07:00Z" {
		t.Errorf("last event = %q", s.LastEventAt)
	}
}

// The tail reader honours its entry limit and tolerates a torn line.
func TestReadAuditTailLimit(t *testing.T) {
	tmp := filepath.Join(t.TempDir(), "audit.log")
	old := auditPath
	auditPath = tmp
	defer func() { auditPath = old }()

	var sb strings.Builder
	for i := 0; i < 10; i++ {
		b, _ := json.Marshal(auditEntry{Action: "login", Status: 200})
		sb.Write(b)
		sb.WriteByte('\n')
	}
	sb.WriteString("{torn json\n")
	if err := os.WriteFile(tmp, []byte(sb.String()), 0o600); err != nil {
		t.Fatal(err)
	}
	entries, err := readAuditTail(3)
	if err != nil {
		t.Fatalf("readAuditTail: %v", err)
	}
	if len(entries) != 3 {
		t.Errorf("entries = %d, want 3", len(entries))
	}
}
