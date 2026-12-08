package fbhttp

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"
	"time"
)

// Import from URL (item 41). The server downloads an http(s) URL into
// a folder of the user's scope. Only the http/https schemes are
// accepted, the download is capped, and an existing file is never
// overwritten implicitly.

const maxImportBytes = 512 << 20 // 512 MiB

type importBody struct {
	URL  string `json:"url"`
	Dest string `json:"dest"` // server path of the destination folder
}

var importURLHandler = withUser(func(w http.ResponseWriter, r *http.Request, d *data) (int, error) {
	if !d.user.Perm.Create {
		return http.StatusForbidden, nil
	}

	var body importBody
	if err := json.NewDecoder(io.LimitReader(r.Body, 8192)).Decode(&body); err != nil {
		return http.StatusBadRequest, err
	}

	parsed, err := url.Parse(body.URL)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return http.StatusBadRequest, errors.New("only http(s) URLs can be imported")
	}

	name, err := url.PathUnescape(path.Base(parsed.Path))
	if err != nil || name == "" || name == "." || name == "/" || strings.Contains(name, "/") {
		return http.StatusBadRequest, errors.New("could not determine a file name from the URL")
	}

	destDir := path.Clean("/" + strings.Trim(body.Dest, "/"))
	if !d.Check(destDir) {
		return http.StatusForbidden, nil
	}
	info, err := d.user.Fs.Stat(destDir)
	if err != nil {
		return errToStatus(err), err
	}
	if !info.IsDir() {
		return http.StatusBadRequest, errors.New("destination is not a folder")
	}

	target := path.Join(destDir, name)
	if !d.Check(target) {
		return http.StatusForbidden, nil
	}
	if _, err := d.user.Fs.Stat(target); err == nil {
		return http.StatusConflict, os.ErrExist
	}

	client := &http.Client{
		Timeout: 5 * time.Minute,
		CheckRedirect: func(_ *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return errors.New("too many redirects")
			}
			return nil
		},
	}
	resp, err := client.Get(body.URL) //nolint:bodyclose // closed below
	if err != nil {
		return http.StatusBadGateway, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return http.StatusBadGateway, errors.New("remote server answered " + resp.Status)
	}
	if resp.ContentLength > maxImportBytes {
		return http.StatusRequestEntityTooLarge, errors.New("remote file is too large")
	}

	f, err := d.user.Fs.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, d.settings.FileMode)
	if err != nil {
		return errToStatus(err), err
	}
	written, copyErr := io.Copy(f, io.LimitReader(resp.Body, maxImportBytes+1))
	closeErr := f.Close()
	if copyErr != nil || closeErr != nil || written > maxImportBytes {
		_ = d.user.Fs.Remove(target)
		if written > maxImportBytes {
			return http.StatusRequestEntityTooLarge, errors.New("remote file is too large")
		}
		if copyErr != nil {
			return http.StatusBadGateway, copyErr
		}
		return http.StatusInternalServerError, closeErr
	}

	return renderJSON(w, r, map[string]interface{}{
		"path": target,
		"size": written,
	})
})
