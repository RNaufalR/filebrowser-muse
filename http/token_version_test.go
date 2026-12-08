package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/users"
)

// Item 59: bumping a user's token version must invalidate JWTs issued
// before the bump, while tokens carrying the new version keep working.
func TestTokenVersionRevokesOldTokens(t *testing.T) {
	key := []byte("test-signing-key")
	perm := users.Permissions{Download: true}
	st := scopedUserStorage(t, t.TempDir(), perm, key)

	protected := withUser(func(w http.ResponseWriter, _ *http.Request, _ *data) (int, error) {
		w.WriteHeader(http.StatusOK)
		return 0, nil
	})

	get := func(token string) int {
		req, _ := http.NewRequest(http.MethodGet, "/", http.NoBody)
		req.Header.Set("X-Auth", token)
		rec := httptest.NewRecorder()
		handle(protected, "", st, &settings.Server{}).ServeHTTP(rec, req)
		return rec.Code
	}

	signVersion := func(tv uint) string {
		claims := &authToken{
			User:         userInfo{ID: 1, Username: "u", Perm: perm},
			TokenVersion: tv,
			RegisteredClaims: jwt.RegisteredClaims{
				IssuedAt:  jwt.NewNumericDate(time.Now().Add(-time.Minute)),
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
			},
		}
		signed, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(key)
		if err != nil {
			t.Fatalf("failed to sign token: %v", err)
		}
		return signed
	}

	oldToken := signVersion(0)
	if code := get(oldToken); code != http.StatusOK {
		t.Fatalf("token with current version = %d, want 200", code)
	}

	// Revoke all sessions through the real handler.
	req, _ := http.NewRequest(http.MethodPost, "/api/revoke-sessions", http.NoBody)
	req.Header.Set("X-Auth", oldToken)
	rec := httptest.NewRecorder()
	handle(revokeSessionsHandler, "", st, &settings.Server{}).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("revoke-sessions = %d, want 200", rec.Code)
	}

	if code := get(oldToken); code != http.StatusUnauthorized {
		t.Errorf("token issued before revoke = %d, want 401", code)
	}
	if code := get(signVersion(1)); code != http.StatusOK {
		t.Errorf("token with new version = %d, want 200", code)
	}
}
