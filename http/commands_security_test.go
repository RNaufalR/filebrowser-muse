package fbhttp

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gorilla/websocket"

	"github.com/filebrowser/filebrowser/v2/settings"
	"github.com/filebrowser/filebrowser/v2/users"
)

func TestCommandsHandlerRejectsWhenExecDisabled(t *testing.T) {
	key := []byte("test-signing-key")
	perm := users.Permissions{Execute: true}
	st := scopedUserStorage(t, t.TempDir(), perm, key)
	signed := signToken(t, perm, key)

	server := httptest.NewServer(handle(commandsHandler, "", st, &settings.Server{EnableExec: false}))
	defer server.Close()

	wsURL := "ws" + strings.TrimPrefix(server.URL, "http") + "/api/command"
	header := http.Header{}
	header.Set("X-Auth", signed)
	conn, _, err := websocket.DefaultDialer.Dial(wsURL, header)
	if err != nil {
		t.Fatalf("websocket dial: %v", err)
	}
	defer conn.Close()

	if err := conn.WriteMessage(websocket.TextMessage, []byte("touch")); err != nil {
		t.Fatalf("websocket write: %v", err)
	}
	_, message, err := conn.ReadMessage()
	if err != nil {
		t.Fatalf("websocket read: %v", err)
	}
	if string(message) != string(cmdNotAllowed) {
		t.Fatalf("message = %q, want %q", message, cmdNotAllowed)
	}
}
