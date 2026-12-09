package fbhttp

import (
	"archive/zip"
	"bytes"
	"errors"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/filebrowser/filebrowser/v2/files"
)

// Safe archive preview (doc Phase 5, plan item 34).
//
// GET /api/archive<path> returns a read-only listing of a ZIP
// archive's central directory. Only the central directory metadata
// (the zip.FileHeader records) is read: entry contents are never
// opened, extracted, decompressed or executed, and nothing is written
// to disk. This makes the endpoint safe to run on untrusted archives
// within the caller's scope, subject to the hard limits below.
//
// Only ZIP is supported in this release. tar and compressed tar
// variants are deferred: their formats are streaming formats without
// a central directory, so a metadata-only listing would require
// reading (and, for compressed variants, decompressing) the whole
// stream. See docs/architecture/archive-security.md.

const (
	// maxArchiveBytes caps the size of an archive file this endpoint
	// will open at all.
	maxArchiveBytes = 512 << 20 // 512 MiB
	// maxArchiveEntries caps how many entries are returned. Totals are
	// still computed over every header; the response is marked
	// truncated when the cap cuts the list.
	maxArchiveEntries = 2000
	// suspiciousCompressionRatio is the aggregate
	// uncompressed/compressed ratio above which an archive is flagged
	// as a possible decompression bomb. The flag is advisory only:
	// nothing is decompressed either way.
	suspiciousCompressionRatio = 100
)

type archiveEntry struct {
	Name             string    `json:"name"`
	IsDir            bool      `json:"isDir"`
	CompressedSize   uint64    `json:"compressedSize"`
	UncompressedSize uint64    `json:"uncompressedSize"`
	Modified         time.Time `json:"modified"`
	// IsSymlink reports the entry mode recorded in the archive. The
	// preview never follows symlinks; the flag exists so the UI can
	// warn about them.
	IsSymlink bool `json:"isSymlink"`
	// UnsafePath marks entry names that would escape an extraction
	// root (absolute paths, ".." segments, drive-letter or backslash
	// forms). The preview never extracts, so this is a warning flag
	// for the user, not a rejection of the whole archive.
	UnsafePath bool `json:"unsafePath"`
}

type archiveListing struct {
	Path              string         `json:"path"`
	Entries           []archiveEntry `json:"entries"`
	TotalEntries      int            `json:"totalEntries"`
	TotalFiles        int            `json:"totalFiles"`
	TotalDirs         int            `json:"totalDirs"`
	TotalCompressed   uint64         `json:"totalCompressed"`
	TotalUncompressed uint64         `json:"totalUncompressed"`
	Truncated         bool           `json:"truncated"`
	SuspiciousRatio   bool           `json:"suspiciousRatio"`
}

// unsafeArchiveEntryName reports whether an entry name would be unsafe
// to use as a path during extraction.
func unsafeArchiveEntryName(name string) bool {
	if name == "" {
		return true
	}
	// Absolute POSIX or Windows paths.
	if strings.HasPrefix(name, "/") || strings.HasPrefix(name, "\\") {
		return true
	}
	// Drive-letter paths such as "C:/..." or "C:\...".
	if len(name) >= 2 && name[1] == ':' {
		return true
	}
	// A backslash anywhere is a path separator on Windows extractors;
	// treat it as suspicious even though it is a legal POSIX filename
	// character.
	if strings.Contains(name, "\\") {
		return true
	}
	for _, seg := range strings.Split(name, "/") {
		if seg == ".." {
			return true
		}
	}
	return false
}

var archiveHandler = withUser(func(w http.ResponseWriter, r *http.Request, d *data) (int, error) {
	file, err := files.NewFileInfo(&files.FileOptions{
		Fs:         d.user.Fs,
		Path:       r.URL.Path,
		Modify:     d.user.Perm.Modify,
		Expand:     false,
		ReadHeader: d.server.TypeDetectionByHeader,
		Checker:    d,
	})
	if err != nil {
		return errToStatus(err), err
	}

	if file.IsDir {
		return http.StatusBadRequest, errors.New("archive preview requires a file")
	}
	if !strings.EqualFold(file.Extension, ".zip") {
		return http.StatusBadRequest, errors.New("only .zip archives can be previewed")
	}
	if file.Size > maxArchiveBytes {
		return http.StatusRequestEntityTooLarge, errors.New("archive is too large to preview")
	}

	f, err := file.Fs.Open(file.Path)
	if err != nil {
		return errToStatus(err), err
	}
	defer f.Close()

	// zip.NewReader needs an io.ReaderAt. afero files backed by the OS
	// provide one; fall back to a bounded in-memory copy otherwise.
	var zr *zip.Reader
	if ra, ok := f.(io.ReaderAt); ok {
		zr, err = zip.NewReader(ra, file.Size)
	} else {
		var buf []byte
		buf, err = io.ReadAll(io.LimitReader(f, maxArchiveBytes+1))
		if err == nil {
			if int64(len(buf)) > maxArchiveBytes {
				return http.StatusRequestEntityTooLarge, errors.New("archive is too large to preview")
			}
			zr, err = zip.NewReader(bytes.NewReader(buf), int64(len(buf)))
		}
	}
	if err != nil {
		return http.StatusBadRequest, errors.New("not a valid zip archive")
	}

	listing := &archiveListing{
		Path:    file.Path,
		Entries: []archiveEntry{},
	}
	for _, fh := range zr.File {
		listing.TotalEntries++
		listing.TotalCompressed += fh.CompressedSize64
		listing.TotalUncompressed += fh.UncompressedSize64
		isDir := fh.FileInfo().IsDir()
		if isDir {
			listing.TotalDirs++
		} else {
			listing.TotalFiles++
		}
		if len(listing.Entries) >= maxArchiveEntries {
			listing.Truncated = true
			continue
		}
		listing.Entries = append(listing.Entries, archiveEntry{
			Name:             fh.Name,
			IsDir:            isDir,
			CompressedSize:   fh.CompressedSize64,
			UncompressedSize: fh.UncompressedSize64,
			Modified:         fh.Modified,
			IsSymlink:        fh.Mode()&os.ModeSymlink != 0,
			UnsafePath:       unsafeArchiveEntryName(fh.Name),
		})
	}
	if listing.TotalCompressed > 0 &&
		listing.TotalUncompressed/listing.TotalCompressed > suspiciousCompressionRatio {
		listing.SuspiciousRatio = true
	}

	return renderJSON(w, r, listing)
})
