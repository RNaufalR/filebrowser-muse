package provider

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/spf13/afero"
)

func TestContractLocal(t *testing.T) {
	p := NewLocal()
	if p.Name() != "local" {
		t.Fatalf("Name = %q", p.Name())
	}
	caps := p.Capabilities()
	if !caps.SeekableFiles || !caps.AtomicRename || !caps.SymlinkGuard || caps.NativeVersioning {
		t.Fatalf("unexpected local capabilities: %+v", caps)
	}
	runContract(t, func(t *testing.T) (afero.Fs, string) {
		scope := filepath.Join(t.TempDir(), "scope")
		// ScopedFs's symlink guard resolves the scope root, so —
		// exactly as in production — the scope directory must exist.
		if err := os.MkdirAll(scope, 0o755); err != nil {
			t.Fatalf("mkdir scope: %v", err)
		}
		fs, err := p.ScopedFs(scope, false)
		if err != nil {
			t.Fatalf("ScopedFs: %v", err)
		}
		return fs, scope
	})
}
