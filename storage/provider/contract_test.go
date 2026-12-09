package provider

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/filebrowser/filebrowser/v2/fileutils"
	"github.com/spf13/afero"
)

// fsFactory returns a fresh scoped filesystem plus the host-side
// parent directory that contains the scope (used to prove nothing
// escapes). The two providers under contract are exercised through
// the exact same suite.
type fsFactory func(t *testing.T) (fs afero.Fs, scopeHostDir string)

func runContract(t *testing.T, newFs fsFactory) {
	t.Helper()

	t.Run("mkdir_and_listing", func(t *testing.T) {
		fs, _ := newFs(t)
		if err := fs.MkdirAll("/docs/sub", 0o755); err != nil {
			t.Fatalf("MkdirAll: %v", err)
		}
		writeFile(t, fs, "/docs/a.txt", "alpha")
		f, err := fs.Open("/docs")
		if err != nil {
			t.Fatalf("Open dir: %v", err)
		}
		defer f.Close()
		infos, err := f.Readdir(-1)
		if err != nil {
			t.Fatalf("Readdir: %v", err)
		}
		names := map[string]bool{}
		for _, i := range infos {
			names[i.Name()] = true
		}
		if !names["a.txt"] || !names["sub"] {
			t.Fatalf("listing = %v, want a.txt and sub", names)
		}
	})

	t.Run("write_read_roundtrip_and_stat", func(t *testing.T) {
		fs, _ := newFs(t)
		before := time.Now().Add(-5 * time.Second)
		writeFile(t, fs, "/hello.txt", "hello world")
		got := readFile(t, fs, "/hello.txt")
		if got != "hello world" {
			t.Fatalf("read = %q", got)
		}
		fi, err := fs.Stat("/hello.txt")
		if err != nil {
			t.Fatalf("Stat: %v", err)
		}
		if fi.Size() != 11 {
			t.Fatalf("size = %d, want 11", fi.Size())
		}
		if fi.ModTime().Before(before) || fi.ModTime().After(time.Now().Add(5*time.Second)) {
			t.Fatalf("mtime %v outside expected window", fi.ModTime())
		}
	})

	t.Run("range_read_seek_and_readat", func(t *testing.T) {
		fs, _ := newFs(t)
		writeFile(t, fs, "/data.bin", "0123456789")
		f, err := fs.Open("/data.bin")
		if err != nil {
			t.Fatalf("Open: %v", err)
		}
		defer f.Close()
		if _, err := f.Seek(4, io.SeekStart); err != nil {
			t.Fatalf("Seek: %v", err)
		}
		buf := make([]byte, 3)
		if _, err := io.ReadFull(f, buf); err != nil || string(buf) != "456" {
			t.Fatalf("seek read = %q, err %v", buf, err)
		}
		ra, ok := f.(io.ReaderAt)
		if !ok {
			t.Fatalf("opened file does not implement io.ReaderAt")
		}
		if _, err := ra.ReadAt(buf, 7); err != nil || string(buf) != "789" {
			t.Fatalf("ReadAt = %q, err %v", buf, err)
		}
	})

	t.Run("seekable_write_and_truncate", func(t *testing.T) {
		// The TUS handlers' core pattern (minus HTTP): positional
		// writes plus truncate must work, or resumable upload cannot
		// be supported by the backend.
		fs, _ := newFs(t)
		f, err := fs.OpenFile("/up.bin", os.O_CREATE|os.O_RDWR, 0o644)
		if err != nil {
			t.Fatalf("OpenFile: %v", err)
		}
		if _, err := f.WriteAt([]byte("LL"), 2); err != nil {
			t.Fatalf("WriteAt: %v", err)
		}
		if err := f.Truncate(4); err != nil {
			t.Fatalf("Truncate: %v", err)
		}
		if err := f.Close(); err != nil {
			t.Fatalf("Close: %v", err)
		}
		fi, err := fs.Stat("/up.bin")
		if err != nil || fi.Size() != 4 {
			t.Fatalf("size after truncate = %v, err %v", fi, err)
		}
	})

	t.Run("rename_to_fresh_target", func(t *testing.T) {
		fs, _ := newFs(t)
		writeFile(t, fs, "/old.txt", "payload")
		if err := fs.Rename("/old.txt", "/new.txt"); err != nil {
			t.Fatalf("Rename: %v", err)
		}
		if _, err := fs.Stat("/old.txt"); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("old path still exists, err = %v", err)
		}
		if got := readFile(t, fs, "/new.txt"); got != "payload" {
			t.Fatalf("renamed content = %q", got)
		}
	})

	t.Run("copy_streams_content", func(t *testing.T) {
		fs, _ := newFs(t)
		writeFile(t, fs, "/src.txt", "copy me")
		if err := fileutils.Copy(fs, "/src.txt", "/dst.txt", 0o644, 0o755); err != nil {
			t.Fatalf("fileutils.Copy: %v", err)
		}
		if got := readFile(t, fs, "/dst.txt"); got != "copy me" {
			t.Fatalf("copied content = %q", got)
		}
	})

	t.Run("remove_single", func(t *testing.T) {
		fs, _ := newFs(t)
		writeFile(t, fs, "/gone.txt", "x")
		if err := fs.Remove("/gone.txt"); err != nil {
			t.Fatalf("Remove: %v", err)
		}
		if _, err := fs.Stat("/gone.txt"); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("file still exists, err = %v", err)
		}
	})

	t.Run("removeall_actually_deletes_recursively", func(t *testing.T) {
		// Regression test for backends whose RemoveAll is a silent
		// no-op (afero sftpfs upstream): after RemoveAll, every entry
		// must really be gone.
		fs, _ := newFs(t)
		if err := fs.MkdirAll("/tree/a/b", 0o755); err != nil {
			t.Fatalf("MkdirAll: %v", err)
		}
		writeFile(t, fs, "/tree/top.txt", "1")
		writeFile(t, fs, "/tree/a/mid.txt", "2")
		writeFile(t, fs, "/tree/a/b/deep.txt", "3")
		if err := fs.RemoveAll("/tree"); err != nil {
			t.Fatalf("RemoveAll: %v", err)
		}
		for _, p := range []string{"/tree", "/tree/top.txt", "/tree/a/mid.txt", "/tree/a/b/deep.txt"} {
			if _, err := fs.Stat(p); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("%s still exists after RemoveAll, err = %v", p, err)
			}
		}
	})

	t.Run("traversal_is_confined", func(t *testing.T) {
		fs, scopeDir := newFs(t)
		name := "escape-" + strings.ReplaceAll(t.Name(), "/", "-") + ".txt"
		// Attempt to write one level above the scope. The write may
		// fail outright or be confined inside the scope — but the
		// file must never land outside it on the host.
		f, err := fs.Create("/../" + name)
		if err == nil {
			_, _ = f.WriteString("escaped")
			_ = f.Close()
		}
		outside := filepath.Join(filepath.Dir(scopeDir), name)
		if _, err := os.Stat(outside); err == nil {
			t.Fatalf("traversal escaped scope: %s exists outside", outside)
		}
		if _, err := fs.Open("/../../etc/passwd"); err == nil {
			// If it opened, it must be a confined in-scope file, not
			// the host's — content check:
			t.Fatalf("opened /../../etc/passwd without error")
		}
	})

	t.Run("scope_isolation", func(t *testing.T) {
		fsA, _ := newFs(t)
		fsB, _ := newFs(t)
		writeFile(t, fsA, "/only-in-a.txt", "secret-a")
		if _, err := fsB.Open("/only-in-a.txt"); err == nil {
			t.Fatalf("scope B could open a file from scope A")
		}
	})
}

func writeFile(t *testing.T, fs afero.Fs, name, content string) {
	t.Helper()
	f, err := fs.Create(name)
	if err != nil {
		t.Fatalf("Create %s: %v", name, err)
	}
	if _, err := f.WriteString(content); err != nil {
		t.Fatalf("Write %s: %v", name, err)
	}
	if err := f.Close(); err != nil {
		t.Fatalf("Close %s: %v", name, err)
	}
}

func readFile(t *testing.T, fs afero.Fs, name string) string {
	t.Helper()
	f, err := fs.Open(name)
	if err != nil {
		t.Fatalf("Open %s: %v", name, err)
	}
	defer f.Close()
	b, err := io.ReadAll(f)
	if err != nil {
		t.Fatalf("Read %s: %v", name, err)
	}
	return string(b)
}
