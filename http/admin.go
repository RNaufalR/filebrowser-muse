package fbhttp

import (
	"bufio"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"time"

	"github.com/shirou/gopsutil/v4/disk"

	"github.com/filebrowser/filebrowser/v2/share"
	"github.com/filebrowser/filebrowser/v2/storage/provider"
	"github.com/filebrowser/filebrowser/v2/version"
)

// Admin overview (doc Phase 8): a single admin-only aggregation of
// facts the backend can actually produce. Every number traces to a
// source named in docs/architecture/metrics.md. Anything the backend
// cannot observe is listed in Unavailable instead of being rendered
// as a misleading zero.

// auditSummaryWindow bounds the audit-log tail the security summary
// is derived from. The summary is a windowed view of recorded events,
// never a claim about all activity (KI-06).
const (
	auditSummaryWindow  = 1000
	auditTailByteBudget = 1 << 20 // scan at most the last 1 MiB
	healthCheckTimeout  = 2 * time.Second
	expiringSoonWindow  = 7 * 24 * time.Hour // mirrors shareStatus.ts
)

type overviewDisk struct {
	Total uint64 `json:"total"`
	Used  uint64 `json:"used"`
}

type overviewUsers struct {
	Total int `json:"total"`
}

type overviewShares struct {
	Total             int `json:"total"`
	Active            int `json:"active"`
	ExpiringSoon      int `json:"expiringSoon"`
	PasswordProtected int `json:"passwordProtected"`
	Exhausted         int `json:"exhausted"`
	Expired           int `json:"expired"`
}

type overviewProvider struct {
	Name         string                `json:"name"`
	Capabilities provider.Capabilities `json:"capabilities"`
}

type overviewHealthCheck struct {
	Name   string `json:"name"`
	Status string `json:"status"` // ok | error | unknown
}

type overviewHealth struct {
	Status string                `json:"status"` // ok | degraded | unknown
	Checks []overviewHealthCheck `json:"checks"`
}

type overviewMetrics struct {
	StartedAt           string           `json:"startedAt"`
	RequestsByClass     map[string]int64 `json:"requestsByClass"`
	AuthFailures        int64            `json:"authFailures"`
	RateLimitRejections int64            `json:"rateLimitRejections"`
}

// overviewSecurity is derived from the audit log's recorded events
// over the bounded tail window. Fields are counts of *recorded*
// events only; see metrics.md for exact definitions.
type overviewSecurity struct {
	WindowEntries    int    `json:"windowEntries"`
	WindowLimit      int    `json:"windowLimit"`
	LastEventAt      string `json:"lastEventAt,omitempty"`
	LoginFailures    int    `json:"loginFailures"`
	LoginRateLimited int    `json:"loginRateLimited"`
	ShareAccesses    int    `json:"shareAccesses"`
	ShareAccessFails int    `json:"shareAccessFailures"`
	ShareDownloads   int    `json:"shareDownloads"`
	SharesCreated    int    `json:"sharesCreated"`
	SharesDeleted    int    `json:"sharesDeleted"`
}

type adminOverview struct {
	Version       string            `json:"version"`
	Commit        string            `json:"commit"`
	StartedAt     string            `json:"startedAt"`
	UptimeSeconds int64             `json:"uptimeSeconds"`
	Users         overviewUsers     `json:"users"`
	Shares        overviewShares    `json:"shares"`
	Disk          *overviewDisk     `json:"disk"`
	Provider      overviewProvider  `json:"provider"`
	Health        overviewHealth    `json:"health"`
	Metrics       overviewMetrics   `json:"metrics"`
	Security      *overviewSecurity `json:"security"`
	Unavailable   []string          `json:"unavailable"`
}

// classifyShare mirrors the status priority of
// frontend/src/utils/shareStatus.ts (expired > exhausted > expiring >
// active) using the server clock, so the overview and the sharing
// management page never disagree.
func classifyShare(link *share.Link, now time.Time) string {
	if link.Expire != 0 && link.Expire <= now.Unix() {
		return "expired"
	}
	if link.MaxDownloads > 0 && link.Downloads >= link.MaxDownloads {
		return "exhausted"
	}
	if link.Expire != 0 && time.Unix(link.Expire, 0).Sub(now) <= expiringSoonWindow {
		return "expiring"
	}
	return "active"
}

func summarizeShares(links []*share.Link, now time.Time) overviewShares {
	out := overviewShares{Total: len(links)}
	for _, link := range links {
		switch classifyShare(link, now) {
		case "expired":
			out.Expired++
		case "exhausted":
			out.Exhausted++
		case "expiring":
			out.ExpiringSoon++
			out.Active++
		default:
			out.Active++
		}
		if link.PasswordHash != "" {
			out.PasswordProtected++
		}
	}
	return out
}

// readAuditTail parses the last `limit` audit entries from the audit
// log, scanning at most the final auditTailByteBudget bytes. It
// returns the entries in file order and the number of entries parsed.
func readAuditTail(limit int) ([]auditEntry, error) {
	f, err := os.Open(auditPath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	truncated := false
	if info.Size() > auditTailByteBudget {
		if _, err := f.Seek(info.Size()-auditTailByteBudget, io.SeekStart); err != nil {
			return nil, err
		}
		truncated = true
	}

	var entries []auditEntry
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	first := true
	for scanner.Scan() {
		line := scanner.Bytes()
		if first && truncated {
			// The first line of a truncated window may be partial.
			first = false
			continue
		}
		first = false
		if len(line) == 0 {
			continue
		}
		var e auditEntry
		if err := json.Unmarshal(line, &e); err != nil {
			continue // tolerate a torn final line
		}
		entries = append(entries, e)
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	if len(entries) > limit {
		entries = entries[len(entries)-limit:]
	}
	return entries, nil
}

func summarizeAudit(entries []auditEntry) *overviewSecurity {
	s := &overviewSecurity{WindowEntries: len(entries), WindowLimit: auditSummaryWindow}
	for _, e := range entries {
		if e.Time > s.LastEventAt {
			s.LastEventAt = e.Time
		}
		switch e.Action {
		case "login":
			if e.Status == http.StatusForbidden {
				s.LoginFailures++
			}
			if e.Status == http.StatusTooManyRequests {
				s.LoginRateLimited++
			}
		case "share.access":
			s.ShareAccesses++
			if e.Status >= 400 {
				s.ShareAccessFails++
			}
		case "share.download":
			s.ShareDownloads++
		case "share.create":
			s.SharesCreated++
		case "share.delete":
			s.SharesDeleted++
		}
	}
	return s
}

// runHealthCheck runs fn with a timeout and reports ok/error. The
// check functions are cheap local operations; the timeout guards the
// endpoint against a wedged store, it is not a latency promise.
func runHealthCheck(name string, fn func() error) overviewHealthCheck {
	done := make(chan error, 1)
	go func() { done <- fn() }()
	select {
	case err := <-done:
		if err != nil {
			return overviewHealthCheck{Name: name, Status: "error"}
		}
		return overviewHealthCheck{Name: name, Status: "ok"}
	case <-time.After(healthCheckTimeout):
		return overviewHealthCheck{Name: name, Status: "unknown"}
	}
}

var adminOverviewHandler = withAdmin(func(w http.ResponseWriter, r *http.Request, d *data) (int, error) {
	now := time.Now()
	started := processStartedAt()

	users, err := d.store.Users.Gets(d.server.Root, d.server.FollowExternalSymlinks)
	if err != nil {
		return http.StatusInternalServerError, err
	}

	links, err := d.store.Share.AllIncludingExpired()
	if err != nil {
		return http.StatusInternalServerError, err
	}

	ov := adminOverview{
		Version:       version.Version,
		Commit:        version.CommitSHA,
		StartedAt:     started.UTC().Format(time.RFC3339),
		UptimeSeconds: int64(now.Sub(started).Seconds()),
		Users:         overviewUsers{Total: len(users)},
		Shares:        summarizeShares(links, now),
		Unavailable: []string{
			"perUserStorageDistribution",
			"onlineUsers",
			"requestLatency",
			"purgedExpiredShares",
		},
	}

	// Root-volume usage. A failure leaves Disk nil (unavailable)
	// rather than fabricating zeros.
	if usage, err := disk.UsageWithContext(r.Context(), d.server.Root); err == nil {
		ov.Disk = &overviewDisk{Total: usage.Total, Used: usage.Used}
	}

	// The running server always serves the local reference provider
	// (KI-11: remote providers are not deployment-wired).
	local := provider.NewLocal()
	ov.Provider = overviewProvider{Name: local.Name(), Capabilities: local.Capabilities()}

	// Readiness: checks actually performed now, not configuration
	// presence. handle() has already read settings once; repeat a
	// lightweight read so the check reflects this moment.
	checks := []overviewHealthCheck{
		runHealthCheck("database", func() error {
			_, err := d.store.Settings.Get()
			return err
		}),
		runHealthCheck("storageRoot", func() error {
			_, err := os.Stat(d.server.Root)
			return err
		}),
	}
	healthStatus := "ok"
	for _, c := range checks {
		if c.Status == "error" {
			healthStatus = "degraded"
		} else if c.Status == "unknown" && healthStatus == "ok" {
			healthStatus = "unknown"
		}
	}
	ov.Health = overviewHealth{Status: healthStatus, Checks: checks}

	snap := metrics.snapshot()
	ov.Metrics = overviewMetrics{
		StartedAt:           snap.StartedAt.UTC().Format(time.RFC3339),
		RequestsByClass:     snap.RequestsByClass,
		AuthFailures:        snap.AuthFailures,
		RateLimitRejections: snap.RateLimitRejections,
	}

	if entries, err := readAuditTail(auditSummaryWindow); err == nil {
		ov.Security = summarizeAudit(entries)
	}

	return renderJSON(w, r, ov)
})
