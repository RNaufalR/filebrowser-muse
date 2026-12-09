package provider

import (
	"github.com/filebrowser/filebrowser/v2/files"
	"github.com/spf13/afero"
)

// LocalProvider is the reference provider: the local filesystem,
// constructed exactly as the server has always constructed it
// (afero.NewOsFs + files.NewFs, i.e. files.ScopedFs with its symlink
// escape guard, or a bare BasePathFs when external symlinks are
// explicitly allowed).
type LocalProvider struct{}

// NewLocal returns the local reference provider.
func NewLocal() *LocalProvider { return &LocalProvider{} }

func (p *LocalProvider) Name() string { return "local" }

func (p *LocalProvider) Capabilities() Capabilities {
	return Capabilities{
		SeekableFiles:    true,
		AtomicRename:     true, // same-filesystem os.Rename within one root
		Symlinks:         true,
		SymlinkGuard:     true, // files.ScopedFs (unless operator disables it)
		NativeCopy:       false,
		ModeBits:         true,
		DiskUsage:        true,
		NativeVersioning: false, // KI-24
		RealPaths:        true,
	}
}

// ScopedFs builds the user's filesystem rooted at the local path
// scope. This is byte-for-byte the construction User.Clean performed
// inline before this package existed.
func (p *LocalProvider) ScopedFs(scope string, followExternal bool) (afero.Fs, error) {
	return files.NewFs(afero.NewOsFs(), scope, followExternal), nil
}
