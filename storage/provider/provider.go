// Package provider formalizes how the server constructs the per-user
// filesystems it serves. A Provider produces a confined afero.Fs for a
// user's scope; everything above that seam (handlers, sharing, search,
// TUS, previews) consumes afero.Fs exactly as it always has.
//
// Capabilities are explicit data, proven by the contract tests in this
// package — never aspirational. See
// docs/architecture/storage-provider-design.md and
// docs/architecture/storage-capabilities.md.
package provider

import (
	"github.com/spf13/afero"
)

// Capabilities describes what a provider's filesystems genuinely
// support. A field is true only where a contract test proves it.
type Capabilities struct {
	// SeekableFiles: opened files support Seek/ReadAt (range reads,
	// TUS-style resume, fast archive inspection).
	SeekableFiles bool
	// AtomicRename: rename within a scope is atomic.
	AtomicRename bool
	// Symlinks: symbolic links can exist in the backend.
	Symlinks bool
	// SymlinkGuard: symlink targets escaping the scope are refused
	// (the local ScopedFs guard). Lexical confinement alone is false.
	SymlinkGuard bool
	// NativeCopy: the provider can copy server-side. False means
	// copies stream through the client (fileutils), as they do today.
	NativeCopy bool
	// ModeBits: POSIX mode bits are stored and meaningful.
	ModeBits bool
	// DiskUsage: host-style total/used disk figures exist.
	DiskUsage bool
	// NativeVersioning: the provider keeps restorable versions.
	// False everywhere today (KI-24).
	NativeVersioning bool
	// RealPaths: RealPath()/FullPath() strings identify real local
	// paths (TUS/preview cache keys, disk usage, exec working dir).
	RealPaths bool
}

// Provider constructs scoped filesystems for one storage backend.
type Provider interface {
	// Name is a short stable identifier ("local", "sftp").
	Name() string
	// Capabilities reports the proven capability set.
	Capabilities() Capabilities
	// ScopedFs returns a filesystem confined to scope — a path in the
	// provider's own namespace — for one user. followExternal mirrors
	// the server's FollowExternalSymlinks setting; providers that
	// cannot honour it ignore it only where Capabilities say so
	// (SymlinkGuard false means escapes are not guarded at all).
	ScopedFs(scope string, followExternal bool) (afero.Fs, error)
}
