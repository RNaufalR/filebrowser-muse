package fbhttp

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/users"
)

// writeZip creates a zip archive at path with the given entries. Entry
// bodies are written verbatim; a name ending in "/" creates a
// directory entry.
func writeZip(t *testing.T, path string, entries map[string]string) {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, body := range entries {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatalf("create entry %q: %v", name, err)
		}
		if _, err := w.Write([]byte(body)); err != nil {
			t.Fatalf("write entry %q: %v", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("close zip: %v", err)
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o600); err != nil {
		t.Fatalf("write zip file: %v", err)
	}
}

func getArchive(t *testing.T, scope string, perm users.Permissions, key []byte, reqPath, token string) *httptest.ResponseRecorder {
	t.Helper()
	st := scopedUserStorage(t, scope, perm, key)
	req, _ := http.NewRequest(http.MethodGet, "/api/archive"+reqPath, http.NoBody)
	if token != "" {
		req.Header.Set("X-Auth", token)
	}
	rec := httptest.NewRecorder()
	handle(archiveHandler, "/api/archive", st, &settings.Server{}).ServeHTTP(rec, req)
	return rec
}

func decodeListing(t *testing.T, rec *httptest.ResponseRecorder) archiveListing {
	t.Helper()
	var listing archiveListing
	if err := json.Unmarshal(rec.Body.Bytes(), &listing); err != nil {
		t.Fatalf("decode listing: %v; body=%q", err, rec.Body.String())
	}
	return listing
}

func TestArchiveListsCentralDirectory(t *testing.T) {
	scope := t.TempDir()
	writeZip(t, filepath.Join(scope, "docs.zip"), map[string]string{
		"docs/":      "",
		"docs/a.txt": "hello",
		"b.txt":      "world!",
	})

	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	signed := signToken(t, perm, key)
	rec := getArchive(t, scope, perm, key, "/docs.zip", signed)
	if rec.Code != http.StatusOK {
		t.Fatalf("archive listing = %d, body=%q; want 200", rec.Code, rec.Body.String())
	}
	listing := decodeListing(t, rec)
	if listing.TotalFiles != 2 || listing.TotalDirs != 1 || listing.TotalEntries != 3 {
		t.Errorf("totals files=%d dirs=%d entries=%d; want 2/1/3",
			listing.TotalFiles, listing.TotalDirs, listing.TotalEntries)
	}
	if listing.Truncated || listing.SuspiciousRatio {
		t.Errorf("unexpected flags truncated=%v suspicious=%v", listing.Truncated, listing.SuspiciousRatio)
	}
	byName := map[string]archiveEntry{}
	for _, e := range listing.Entries {
		byName[e.Name] = e
		if e.UnsafePath {
			t.Errorf("entry %q wrongly flagged unsafe", e.Name)
		}
		if e.IsSymlink {
			t.Errorf("entry %q wrongly flagged symlink", e.Name)
		}
	}
	if got := byName["docs/a.txt"].UncompressedSize; got != 5 {
		t.Errorf("docs/a.txt uncompressed size = %d, want 5", got)
	}
	if !byName["docs/"].IsDir {
		t.Errorf("docs/ should be a directory entry")
	}
}

func TestArchiveFlagsUnsafeEntryNames(t *testing.T) {
	scope := t.TempDir()
	writeZip(t, filepath.Join(scope, "evil.zip"), map[string]string{
		"../evil.txt":   "x",
		"/abs.txt":      "x",
		"a/../../b.txt": "x",
		`C:\win.txt`:    "x",
		`back\slash`:    "x",
		"good.txt":      "x",
	})

	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	signed := signToken(t, perm, key)
	rec := getArchive(t, scope, perm, key, "/evil.zip", signed)
	if rec.Code != http.StatusOK {
		t.Fatalf("archive listing = %d, body=%q; want 200", rec.Code, rec.Body.String())
	}
	listing := decodeListing(t, rec)
	for _, e := range listing.Entries {
		wantUnsafe := e.Name != "good.txt"
		if e.UnsafePath != wantUnsafe {
			t.Errorf("entry %q unsafe=%v, want %v", e.Name, e.UnsafePath, wantUnsafe)
		}
	}
}

func TestArchiveFlagsSymlinkEntries(t *testing.T) {
	scope := t.TempDir()
	zipPath := filepath.Join(scope, "links.zip")
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	hdr := &zip.FileHeader{Name: "link.txt", Method: zip.Store}
	hdr.SetMode(os.ModeSymlink | 0o777)
	w, err := zw.CreateHeader(hdr)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write([]byte("/etc/passwd")); err != nil {
		t.Fatal(err)
	}
	zw2, err := zw.Create("real.txt")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := zw2.Write([]byte("data")); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(zipPath, buf.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}

	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	signed := signToken(t, perm, key)
	rec := getArchive(t, scope, perm, key, "/links.zip", signed)
	if rec.Code != http.StatusOK {
		t.Fatalf("archive listing = %d, body=%q; want 200", rec.Code, rec.Body.String())
	}
	listing := decodeListing(t, rec)
	byName := map[string]archiveEntry{}
	for _, e := range listing.Entries {
		byName[e.Name] = e
	}
	if !byName["link.txt"].IsSymlink {
		t.Errorf("link.txt should be flagged as symlink")
	}
	if byName["real.txt"].IsSymlink {
		t.Errorf("real.txt should not be flagged as symlink")
	}
}

func TestArchiveTruncatesEntryList(t *testing.T) {
	scope := t.TempDir()
	zipPath := filepath.Join(scope, "many.zip")
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for i := 0; i < maxArchiveEntries+3; i++ {
		w, err := zw.Create("e" + strconv.Itoa(i) + ".txt")
		if err != nil {
			t.Fatalf("create entry %d: %v", i, err)
		}
		if _, err := w.Write([]byte("x")); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(zipPath, buf.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}

	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	signed := signToken(t, perm, key)
	rec := getArchive(t, scope, perm, key, "/many.zip", signed)
	if rec.Code != http.StatusOK {
		t.Fatalf("archive listing = %d, body=%q; want 200", rec.Code, rec.Body.String())
	}
	listing := decodeListing(t, rec)
	if !listing.Truncated {
		t.Errorf("expected truncated=true for %d entries", maxArchiveEntries+3)
	}
	if len(listing.Entries) != maxArchiveEntries {
		t.Errorf("returned %d entries, want cap %d", len(listing.Entries), maxArchiveEntries)
	}
	if listing.TotalEntries != maxArchiveEntries+3 {
		t.Errorf("total entries = %d, want %d (totals cover all headers)", listing.TotalEntries, maxArchiveEntries+3)
	}
}

func TestArchiveFlagsSuspiciousCompressionRatio(t *testing.T) {
	scope := t.TempDir()
	zipPath := filepath.Join(scope, "bomb.zip")
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, err := zw.Create("zeros.bin")
	if err != nil {
		t.Fatal(err)
	}
	// 16 MiB of zeros deflate to roughly 16 KiB: an aggregate ratio
	// around 1000:1, far above the flagging threshold. The handler
	// only reads headers, so this stays cheap.
	if _, err := w.Write(make([]byte, 16<<20)); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(zipPath, buf.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}

	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	signed := signToken(t, perm, key)
	rec := getArchive(t, scope, perm, key, "/bomb.zip", signed)
	if rec.Code != http.StatusOK {
		t.Fatalf("archive listing = %d, body=%q; want 200", rec.Code, rec.Body.String())
	}
	listing := decodeListing(t, rec)
	if !listing.SuspiciousRatio {
		t.Errorf("expected suspiciousRatio=true (compressed=%d uncompressed=%d)",
			listing.TotalCompressed, listing.TotalUncompressed)
	}
	if listing.TotalUncompressed != 16<<20 {
		t.Errorf("total uncompressed = %d, want %d", listing.TotalUncompressed, 16<<20)
	}
}

func TestArchiveRejectsCorruptAndNonZip(t *testing.T) {
	scope := t.TempDir()
	if err := os.WriteFile(filepath.Join(scope, "broken.zip"), []byte("this is not a zip"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(scope, "plain.txt"), []byte("text"), 0o600); err != nil {
		t.Fatal(err)
	}

	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	signed := signToken(t, perm, key)

	if rec := getArchive(t, scope, perm, key, "/broken.zip", signed); rec.Code != http.StatusBadRequest {
		t.Errorf("corrupt zip = %d, want 400; body=%q", rec.Code, rec.Body.String())
	}
	if rec := getArchive(t, scope, perm, key, "/plain.txt", signed); rec.Code != http.StatusBadRequest {
		t.Errorf("non-zip file = %d, want 400; body=%q", rec.Code, rec.Body.String())
	}
	if rec := getArchive(t, scope, perm, key, "/missing.zip", signed); rec.Code != http.StatusNotFound {
		t.Errorf("missing file = %d, want 404; body=%q", rec.Code, rec.Body.String())
	}
}

func TestArchiveRejectsOversizedArchive(t *testing.T) {
	scope := t.TempDir()
	big := filepath.Join(scope, "big.zip")
	f, err := os.Create(big)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.Truncate(maxArchiveBytes + 1); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}

	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	signed := signToken(t, perm, key)
	if rec := getArchive(t, scope, perm, key, "/big.zip", signed); rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("oversized archive = %d, want 413; body=%q", rec.Code, rec.Body.String())
	}
}

func TestArchiveRequiresAuthAndScope(t *testing.T) {
	root := t.TempDir()
	scope := filepath.Join(root, "user")
	outside := filepath.Join(root, "outside")
	for _, dir := range []string{scope, outside} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	writeZip(t, filepath.Join(scope, "in.zip"), map[string]string{"a.txt": "a"})
	writeZip(t, filepath.Join(outside, "secret.zip"), map[string]string{"s.txt": "secret"})

	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	signed := signToken(t, perm, key)

	// No token at all -> 401.
	if rec := getArchive(t, scope, perm, key, "/in.zip", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("unauthenticated = %d, want 401; body=%q", rec.Code, rec.Body.String())
	}
	// Archive outside the user scope must not be listed.
	if rec := getArchive(t, scope, perm, key, "/../outside/secret.zip", signed); rec.Code == http.StatusOK {
		t.Errorf("out-of-scope archive was listed: %d body=%q", rec.Code, rec.Body.String())
	}
}
