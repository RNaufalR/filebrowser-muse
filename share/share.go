package share

type CreateBody struct {
	Password string `json:"password"`
	Expires  string `json:"expires"`
	Unit     string `json:"unit"`
	// MaxDownloads caps how often a share may be downloaded;
	// 0 means unlimited (item 53).
	MaxDownloads int `json:"maxDownloads"`
}

// Link is the information needed to build a shareable link.
type Link struct {
	Hash   string `json:"hash" storm:"id,index"`
	Path   string `json:"path" storm:"index"`
	UserID uint   `json:"userID"`
	// Created is the unix time the share was created (server clock).
	// Shares created before this field existed have 0 (unknown).
	Created      int64  `json:"created,omitempty"`
	Expire       int64  `json:"expire"`
	PasswordHash string `json:"password_hash,omitempty"`
	// Token is a random value that will only be set when PasswordHash is set. It is
	// URL-Safe and is used to download links in password-protected shares via a
	// query arg.
	Token string `json:"token,omitempty"`
	// MaxDownloads caps the number of downloads; 0 means unlimited.
	// Downloads counts the downloads served so far (item 53).
	MaxDownloads int `json:"maxDownloads,omitempty"`
	Downloads    int `json:"downloads,omitempty"`
}
