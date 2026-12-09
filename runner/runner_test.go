package runner

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/spf13/afero"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/users"
)

func TestRunHookDoesNotExecuteCommandsWhenDisabled(t *testing.T) {
	scope := t.TempDir()
	marker := filepath.Join(t.TempDir(), "hook-executed")
	user := &users.User{
		Username: "u",
		Scope:    scope,
		Fs:       afero.NewBasePathFs(afero.NewOsFs(), scope),
	}
	r := &Runner{
		Enabled: false,
		Settings: &settings.Settings{
			Commands: map[string][]string{
				"before_upload": {"/bin/touch " + marker},
				"after_upload":  {"/bin/touch " + marker},
			},
		},
	}

	called := false
	err := r.RunHook(func() error {
		called = true
		return nil
	}, "upload", "/file.txt", "", user)
	if err != nil {
		t.Fatalf("RunHook: %v", err)
	}
	if !called {
		t.Fatal("wrapped operation was not called")
	}
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatalf("disabled hook created marker or stat failed unexpectedly: %v", err)
	}
}
