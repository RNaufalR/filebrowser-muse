package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	fbAuth "github.com/filebrowser/filebrowser/v2/auth"
	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/users"
)

func TestLoginAttemptLimiterWindow(t *testing.T) {
	limiter := newLoginAttemptLimiter(3, time.Minute)
	start := time.Unix(1_700_000_000, 0)
	key := "192.0.2.1\x00alice"

	if limiter.blocked(key, start) {
		t.Fatal("new key must not be blocked")
	}
	for i := 0; i < 3; i++ {
		limiter.recordFailure(key, start.Add(time.Duration(i)*time.Second))
	}
	if !limiter.blocked(key, start.Add(59*time.Second)) {
		t.Fatal("key must be blocked at the failure threshold inside the window")
	}
	if limiter.blocked(key, start.Add(time.Minute)) {
		t.Fatal("key must stop being blocked once the window expires")
	}

	limiter.recordFailure(key, start.Add(time.Minute))
	limiter.reset(key)
	if limiter.blocked(key, start.Add(time.Minute)) {
		t.Fatal("reset must clear the key")
	}
}

func TestLoginHandlerRateLimitsRepeatedFailures(t *testing.T) {
	key := []byte("test-signing-key")
	root := t.TempDir()
	perm := users.Permissions{Download: true}
	st := scopedUserStorage(t, root, perm, key)

	hash, err := users.ValidateAndHashPwd("CorrectPassword123!", 1)
	if err != nil {
		t.Fatalf("hash password: %v", err)
	}
	stored, err := st.Users.Get(root, false, uint(1))
	if err != nil {
		t.Fatalf("get test user: %v", err)
	}
	stored.Password = hash
	if err := st.Users.Save(stored); err != nil {
		t.Fatalf("save test user: %v", err)
	}
	if err := st.Settings.Save(&settings.Settings{
		Key:                   key,
		AuthMethod:            fbAuth.MethodJSONAuth,
		MinimumPasswordLength: 1,
	}); err != nil {
		t.Fatalf("save settings: %v", err)
	}
	if err := st.Auth.Save(&fbAuth.JSONAuth{}); err != nil {
		t.Fatalf("save JSON auther: %v", err)
	}

	loginAttempts.reset("192.0.2.10\x00u")
	t.Cleanup(func() { loginAttempts.reset("192.0.2.10\x00u") })

	login := func(password string) int {
		body := `{"username":"u","password":"` + password + `"}`
		req, _ := http.NewRequest(http.MethodPost, "/api/login", strings.NewReader(body))
		req.RemoteAddr = "192.0.2.10:43110"
		rec := httptest.NewRecorder()
		handle(loginHandler(time.Hour), "", st, &settings.Server{Root: root}).ServeHTTP(rec, req)
		return rec.Code
	}

	for i := 1; i <= maxLoginFailures; i++ {
		if code := login("WrongPassword123!"); code != http.StatusForbidden {
			t.Fatalf("failed login %d = %d, want 403", i, code)
		}
	}
	if code := login("WrongPassword123!"); code != http.StatusTooManyRequests {
		t.Fatalf("login after threshold = %d, want 429", code)
	}
	if code := login("CorrectPassword123!"); code != http.StatusTooManyRequests {
		t.Fatalf("correct login while limited = %d, want 429", code)
	}
}
