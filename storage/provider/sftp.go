package provider

import (
	"errors"
	"fmt"
	"net"
	"os"
	"path"
	"time"

	"github.com/pkg/sftp"
	"github.com/spf13/afero"
	sftpfs "github.com/spf13/afero/sftpfs"
	"golang.org/x/crypto/ssh"
)

const defaultSFTPTimeout = 10 * time.Second

// SFTPConfig configures the SFTP provider. Credentials live only in
// this struct, in memory: they are never logged (see String), never
// returned by any API, and never persisted by this package.
type SFTPConfig struct {
	Host string
	Port int
	User string
	// Password auth (one of Password / KeyBytes / KeyPath is required).
	Password string
	// KeyBytes is PEM-encoded private key material.
	KeyBytes []byte
	// KeyPath loads PEM private key material from a local file.
	KeyPath string
	// KeyPassphrase, if the key is encrypted.
	KeyPassphrase string
	// HostKeyFingerprint is REQUIRED: the server's SSH host key
	// SHA256 fingerprint (e.g. "SHA256:…", as printed by
	// ssh-keygen -lf). There is deliberately no way to disable
	// verification — no auto-trust, no TOFU.
	HostKeyFingerprint string
	// Timeout bounds connection setup. Zero means 10s.
	Timeout time.Duration
}

// String redacts every secret so a config can be logged or formatted
// without leaking credentials.
func (c SFTPConfig) String() string {
	keyDesc := "none"
	switch {
	case len(c.KeyBytes) > 0:
		keyDesc = fmt.Sprintf("pem(%d bytes)", len(c.KeyBytes))
	case c.KeyPath != "":
		keyDesc = "file:" + c.KeyPath
	}
	pw := "unset"
	if c.Password != "" {
		pw = "***"
	}
	return fmt.Sprintf("SFTPConfig{Host:%s Port:%d User:%s Password:%s Key:%s HostKeyFingerprint:%s}",
		c.Host, c.Port, c.User, pw, keyDesc, c.HostKeyFingerprint)
}

// GoString is String, so %#v formatting is redacted too.
func (c SFTPConfig) GoString() string { return c.String() }

func (c SFTPConfig) validate() error {
	switch {
	case c.Host == "":
		return errors.New("sftp: host is required")
	case c.Port < 0 || c.Port > 65535:
		return errors.New("sftp: port out of range")
	case c.User == "":
		return errors.New("sftp: user is required")
	case c.HostKeyFingerprint == "":
		return errors.New("sftp: host key fingerprint is required (no auto-trust)")
	case c.Password == "" && len(c.KeyBytes) == 0 && c.KeyPath == "":
		return errors.New("sftp: one credential (password or key) is required")
	}
	return nil
}

func (c SFTPConfig) port() int {
	if c.Port == 0 {
		return 22
	}
	return c.Port
}

func (c SFTPConfig) timeout() time.Duration {
	if c.Timeout <= 0 {
		return defaultSFTPTimeout
	}
	return c.Timeout
}

func (c SFTPConfig) authMethods() ([]ssh.AuthMethod, error) {
	var methods []ssh.AuthMethod
	if len(c.KeyBytes) > 0 || c.KeyPath != "" {
		pem := c.KeyBytes
		if len(pem) == 0 {
			b, err := os.ReadFile(c.KeyPath)
			if err != nil {
				return nil, fmt.Errorf("sftp: read key file: %w", err)
			}
			pem = b
		}
		var signer ssh.Signer
		var err error
		if c.KeyPassphrase != "" {
			signer, err = ssh.ParsePrivateKeyWithPassphrase(pem, []byte(c.KeyPassphrase))
		} else {
			signer, err = ssh.ParsePrivateKey(pem)
		}
		if err != nil {
			// Never include key material in the error.
			return nil, errors.New("sftp: parse private key failed")
		}
		methods = append(methods, ssh.PublicKeys(signer))
	}
	if c.Password != "" {
		methods = append(methods, ssh.Password(c.Password))
	}
	return methods, nil
}

// SFTPProvider serves scopes from a remote SFTP server. Each ScopedFs
// call dials a fresh connection (see storage-security.md for the
// lifecycle discussion). Confinement is lexical (BasePathFs): the
// local ScopedFs symlink-escape guard cannot evaluate remote
// targets, so Capabilities reports SymlinkGuard false — an explicit,
// documented downgrade, never a silent one.
type SFTPProvider struct {
	cfg SFTPConfig
}

// NewSFTP validates cfg and returns the provider. It does not dial.
func NewSFTP(cfg SFTPConfig) (*SFTPProvider, error) {
	if err := cfg.validate(); err != nil {
		return nil, err
	}
	return &SFTPProvider{cfg: cfg}, nil
}

func (p *SFTPProvider) Name() string { return "sftp" }

func (p *SFTPProvider) Capabilities() Capabilities {
	return Capabilities{
		SeekableFiles:    true, // proven by contract tests (Seek/ReadAt/Truncate)
		AtomicRename:     false,
		Symlinks:         true, // protocol-level; see SymlinkGuard
		SymlinkGuard:     false,
		NativeCopy:       false,
		ModeBits:         false, // best-effort Chmod only; not claimed
		DiskUsage:        false,
		NativeVersioning: false,
		RealPaths:        false,
	}
}

// ScopedFs dials the server, verifies the host key fingerprint
// (fail-closed), and returns a filesystem confined to scope (a remote
// POSIX-style path, e.g. "/srv/files/alice").
func (p *SFTPProvider) ScopedFs(scope string, _ bool) (afero.Fs, error) {
	auth, err := p.cfg.authMethods()
	if err != nil {
		return nil, err
	}
	want := p.cfg.HostKeyFingerprint
	sshCfg := &ssh.ClientConfig{
		User:            p.cfg.User,
		Auth:            auth,
		HostKeyCallback: verifyFingerprint(want),
		Timeout:         p.cfg.timeout(),
	}
	addr := net.JoinHostPort(p.cfg.Host, fmt.Sprint(p.cfg.port()))
	tcp, err := net.DialTimeout("tcp", addr, p.cfg.timeout())
	if err != nil {
		return nil, fmt.Errorf("sftp: dial %s: %w", addr, err)
	}
	conn, chans, reqs, err := ssh.NewClientConn(tcp, addr, sshCfg)
	if err != nil {
		_ = tcp.Close()
		return nil, fmt.Errorf("sftp: ssh handshake with %s: %w", addr, err)
	}
	client, err := sftp.NewClient(ssh.NewClient(conn, chans, reqs))
	if err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("sftp: open sftp subsystem on %s: %w", addr, err)
	}
	raw := &recursiveFs{Fs: sftpfs.New(client), client: client}
	return afero.NewBasePathFs(raw, scope), nil
}

func verifyFingerprint(want string) ssh.HostKeyCallback {
	return func(_ string, _ net.Addr, key ssh.PublicKey) error {
		if ssh.FingerprintSHA256(key) != want {
			return errors.New("sftp: host key fingerprint mismatch")
		}
		return nil
	}
}

// recursiveFs repairs a dangerous gap in the upstream sftpfs
// backend: its RemoveAll is a no-op that returns nil (verified in
// afero/sftpfs v1.15.0, sftp.go: "TODO have a look at
// os.RemoveAll"). Recursive delete is implemented here, explicitly,
// and the contract tests verify the data is actually gone.
type recursiveFs struct {
	afero.Fs
	client *sftp.Client
}

func (r *recursiveFs) RemoveAll(p string) error {
	info, err := r.client.Lstat(p)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	if !info.IsDir() {
		return r.client.Remove(p)
	}
	entries, err := r.client.ReadDir(p)
	if err != nil {
		return err
	}
	for _, e := range entries {
		if err := r.RemoveAll(path.Join(p, e.Name())); err != nil {
			return err
		}
	}
	return r.client.RemoveDirectory(p)
}
