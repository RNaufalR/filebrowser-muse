package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/mux"

	fbAuth "github.com/filebrowser/filebrowser/v2/auth"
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

// Password changes must have the same revoke-all effect as the explicit
// revoke-sessions endpoint, both for the self-service partial update used by
// Profile and for an administrator's full user update.
func TestPasswordChangeRevokesOldTokens(t *testing.T) {
	const (
		oldPassword = "OldPassword123!"
		newPassword = "NewPassword123!"
	)

	testCases := []struct {
		name  string
		which string
		data  string
		perm  users.Permissions
	}{
		{
			name:  "self-service password field",
			which: `["password"]`,
			data:  `{"id":1,"password":"` + newPassword + `"}`,
			perm:  users.Permissions{Download: true},
		},
		{
			name:  "administrator all fields",
			which: `["all"]`,
			data:  `{"id":1,"username":"u","scope":"","password":"` + newPassword + `","perm":{"admin":true,"download":true}}`,
			perm:  users.Permissions{Admin: true, Download: true},
		},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			key := []byte("test-signing-key")
			root := t.TempDir()
			st := scopedUserStorage(t, root, tc.perm, key)

			hash, err := users.ValidateAndHashPwd(oldPassword, 1)
			if err != nil {
				t.Fatalf("hash old password: %v", err)
			}
			stored, err := st.Users.Get(root, false, uint(1))
			if err != nil {
				t.Fatalf("get test user: %v", err)
			}
			stored.Password = hash
			if err := st.Users.Save(stored); err != nil {
				t.Fatalf("save hashed test user: %v", err)
			}
			if err := st.Settings.Save(&settings.Settings{
				Key:                   key,
				AuthMethod:            fbAuth.MethodJSONAuth,
				MinimumPasswordLength: 1,
			}); err != nil {
				t.Fatalf("save settings: %v", err)
			}

			oldToken := signToken(t, tc.perm, key)
			body := `{"what":"user","which":` + tc.which + `,"current_password":"` + oldPassword + `","data":` + tc.data + `}`
			req, _ := http.NewRequest(http.MethodPut, "/api/users/1", strings.NewReader(body))
			req = mux.SetURLVars(req, map[string]string{"id": "1"})
			req.Header.Set("X-Auth", oldToken)
			rec := httptest.NewRecorder()
			handle(userPutHandler, "", st, &settings.Server{Root: root}).ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Fatalf("password update = %d, want 200; body=%q", rec.Code, rec.Body.String())
			}

			updated, err := st.Users.Get(root, false, uint(1))
			if err != nil {
				t.Fatalf("get updated user: %v", err)
			}
			if updated.TokenVersion != 1 {
				t.Fatalf("TokenVersion = %d, want 1", updated.TokenVersion)
			}
			if !users.CheckPwd(newPassword, updated.Password) {
				t.Fatal("updated record does not match the new password")
			}

			protected := withUser(func(w http.ResponseWriter, _ *http.Request, _ *data) (int, error) {
				w.WriteHeader(http.StatusOK)
				return 0, nil
			})
			get := func(token string) int {
				getReq, _ := http.NewRequest(http.MethodGet, "/", http.NoBody)
				getReq.Header.Set("X-Auth", token)
				getRec := httptest.NewRecorder()
				handle(protected, "", st, &settings.Server{Root: root}).ServeHTTP(getRec, getReq)
				return getRec.Code
			}
			if code := get(oldToken); code != http.StatusUnauthorized {
				t.Errorf("token issued before password change = %d, want 401", code)
			}

			claims := &authToken{
				User:         userInfo{ID: 1, Username: "u", Perm: tc.perm},
				TokenVersion: 1,
				RegisteredClaims: jwt.RegisteredClaims{
					IssuedAt:  jwt.NewNumericDate(time.Now().Add(-time.Minute)),
					ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
				},
			}
			newToken, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(key)
			if err != nil {
				t.Fatalf("sign new-version token: %v", err)
			}
			if code := get(newToken); code != http.StatusOK {
				t.Errorf("token with post-change version = %d, want 200", code)
			}
		})
	}
}

func TestTokenVersionCannotBeSetDirectlyByNonAdmin(t *testing.T) {
	key := []byte("test-signing-key")
	root := t.TempDir()
	perm := users.Permissions{Download: true}
	st := scopedUserStorage(t, root, perm, key)
	token := signToken(t, perm, key)

	body := `{"what":"user","which":["tokenVersion"],"data":{"id":1,"tokenVersion":99}}`
	req, _ := http.NewRequest(http.MethodPut, "/api/users/1", strings.NewReader(body))
	req = mux.SetURLVars(req, map[string]string{"id": "1"})
	req.Header.Set("X-Auth", token)
	rec := httptest.NewRecorder()
	handle(userPutHandler, "", st, &settings.Server{Root: root}).ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("direct TokenVersion update = %d, want 403; body=%q", rec.Code, rec.Body.String())
	}

	stored, err := st.Users.Get(root, false, uint(1))
	if err != nil {
		t.Fatalf("get stored user: %v", err)
	}
	if stored.TokenVersion != 0 {
		t.Fatalf("stored TokenVersion = %d, want 0", stored.TokenVersion)
	}
}
