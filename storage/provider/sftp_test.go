package provider

import (
	"crypto/ed25519"
	"crypto/rand"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/pkg/sftp"
	"github.com/spf13/afero"
	"golang.org/x/crypto/ssh"
)

const (
	testSFTPUser     = "alice"
	testSFTPPassword = "correct horse battery staple"
)

// testSFTPServer runs a real SSH/SFTP server in-process on localhost:
// OpenSSH protocol via golang.org/x/crypto/ssh, SFTP subsystem via
// github.com/pkg/sftp, backed by a real temp directory on disk. No
// external account, no user data.
type testSFTPServer struct {
	addr        string
	fingerprint string
	remoteRoot  string
	conns       atomic.Int32
}

func startTestSFTPServer(t *testing.T) *testSFTPServer {
	t.Helper()
	srv := &testSFTPServer{remoteRoot: t.TempDir()}

	_, hostKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate host key: %v", err)
	}
	signer, err := ssh.NewSignerFromKey(hostKey)
	if err != nil {
		t.Fatalf("host signer: %v", err)
	}
	srv.fingerprint = ssh.FingerprintSHA256(signer.PublicKey())

	cfg := &ssh.ServerConfig{
		PasswordCallback: func(c ssh.ConnMetadata, password []byte) (*ssh.Permissions, error) {
			if c.User() == testSFTPUser && string(password) == testSFTPPassword {
				return nil, nil
			}
			return nil, fmt.Errorf("invalid credentials")
		},
	}
	cfg.AddHostKey(signer)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })
	srv.addr = ln.Addr().String()

	go func() {
		for {
			tcp, err := ln.Accept()
			if err != nil {
				return
			}
			srv.conns.Add(1)
			go serveSSH(t, tcp, cfg)
		}
	}()
	return srv
}

func serveSSH(t *testing.T, tcp net.Conn, cfg *ssh.ServerConfig) {
	conn, chans, reqs, err := ssh.NewServerConn(tcp, cfg)
	if err != nil {
		return // failed auth/handshake attempts land here; fine
	}
	go ssh.DiscardRequests(reqs)
	for ch := range chans {
		if ch.ChannelType() != "session" {
			_ = ch.Reject(ssh.UnknownChannelType, "only session channels")
			continue
		}
		channel, requests, err := ch.Accept()
		if err != nil {
			continue
		}
		go func() {
			for req := range requests {
				if req.Type == "subsystem" && len(req.Payload) > 4 && string(req.Payload[4:]) == "sftp" {
					_ = req.Reply(true, nil)
					server, err := sftp.NewServer(channel)
					if err != nil {
						return
					}
					_ = server.Serve()
					return
				}
				_ = req.Reply(false, nil)
			}
		}()
	}
	_ = conn
}

func (s *testSFTPServer) config() SFTPConfig {
	host, portStr, _ := net.SplitHostPort(s.addr)
	var port int
	_, _ = fmt.Sscanf(portStr, "%d", &port)
	return SFTPConfig{
		Host:               host,
		Port:               port,
		User:               testSFTPUser,
		Password:           testSFTPPassword,
		HostKeyFingerprint: s.fingerprint,
	}
}

func TestContractSFTP(t *testing.T) {
	srv := startTestSFTPServer(t)
	p, err := NewSFTP(srv.config())
	if err != nil {
		t.Fatalf("NewSFTP: %v", err)
	}
	if caps := p.Capabilities(); caps.SymlinkGuard || caps.AtomicRename || caps.RealPaths || caps.NativeVersioning {
		t.Fatalf("sftp capabilities over-claim: %+v", caps)
	}
	var scopeSeq atomic.Int32
	runContract(t, func(t *testing.T) (afero.Fs, string) {
		// Unique scope per call: the isolation subtest builds two
		// scopes inside one (sub)test and they must not coincide.
		scope := filepath.Join(srv.remoteRoot, fmt.Sprintf("scope-%s-%d", sanitize(t.Name()), scopeSeq.Add(1)))
		if err := os.MkdirAll(scope, 0o755); err != nil {
			t.Fatalf("mkdir scope: %v", err)
		}
		fs, err := p.ScopedFs(scope, false)
		if err != nil {
			t.Fatalf("ScopedFs: %v", err)
		}
		return fs, scope
	})
	if srv.conns.Load() == 0 {
		t.Fatalf("test server saw no connections — contract did not exercise SFTP")
	}
}

func TestSFTPRejectsWrongHostKeyFingerprint(t *testing.T) {
	srv := startTestSFTPServer(t)
	cfg := srv.config()
	cfg.HostKeyFingerprint = "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	p, err := NewSFTP(cfg)
	if err != nil {
		t.Fatalf("NewSFTP: %v", err)
	}
	_, err = p.ScopedFs(srv.remoteRoot, false)
	if err == nil || !strings.Contains(err.Error(), "fingerprint") {
		t.Fatalf("expected fingerprint rejection, got %v", err)
	}
}

func TestSFTPRejectsWrongPassword(t *testing.T) {
	srv := startTestSFTPServer(t)
	cfg := srv.config()
	cfg.Password = "wrong password"
	p, err := NewSFTP(cfg)
	if err != nil {
		t.Fatalf("NewSFTP: %v", err)
	}
	if _, err := p.ScopedFs(srv.remoteRoot, false); err == nil {
		t.Fatalf("wrong password was accepted")
	}
}

func TestSFTPRequiresFingerprintAndCredential(t *testing.T) {
	base := SFTPConfig{Host: "127.0.0.1", User: "alice", Password: "x"}
	if _, err := NewSFTP(base); err == nil {
		t.Fatalf("missing fingerprint accepted — auto-trust must not exist")
	}
	base.HostKeyFingerprint = "SHA256:abc"
	base.Password = ""
	if _, err := NewSFTP(base); err == nil {
		t.Fatalf("missing credential accepted")
	}
}

func TestSFTPConfigRedactsSecrets(t *testing.T) {
	cfg := SFTPConfig{
		Host:               "sftp.example.com",
		User:               "alice",
		Password:           "super-secret-password",
		KeyBytes:           []byte("-----BEGIN OPENSSH PRIVATE KEY-----\nSECRETKEYMATERIAL\n-----END OPENSSH PRIVATE KEY-----"),
		KeyPassphrase:      "key-passphrase-secret",
		HostKeyFingerprint: "SHA256:abc",
	}
	for _, format := range []string{"%v", "%+v", "%#v", "%s"} {
		out := fmt.Sprintf(format, cfg)
		for _, secret := range []string{"super-secret-password", "SECRETKEYMATERIAL", "key-passphrase-secret"} {
			if strings.Contains(out, secret) {
				t.Fatalf("format %s leaked %q: %s", format, secret, out)
			}
		}
	}
	// A failed dial must not echo the password either.
	cfg.KeyBytes = nil
	p, err := NewSFTP(cfg)
	if err != nil {
		t.Fatalf("NewSFTP: %v", err)
	}
	cfg2 := cfg
	cfg2.Host = "127.0.0.1"
	cfg2.Port = 1 // nothing listens here
	p, _ = NewSFTP(cfg2)
	if _, err := p.ScopedFs("/nowhere", false); err != nil && strings.Contains(err.Error(), cfg.Password) {
		t.Fatalf("dial error leaked password: %v", err)
	}
}

func sanitize(s string) string {
	return strings.NewReplacer("/", "-", " ", "-").Replace(s)
}
