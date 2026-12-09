package share

import (
	"time"

	fberrors "github.com/filebrowser/filebrowser/v2/errors"
)

// StorageBackend is the interface to implement for a share storage.
type StorageBackend interface {
	All() ([]*Link, error)
	FindByUserID(id uint) ([]*Link, error)
	GetByHash(hash string) (*Link, error)
	GetPermanent(path string, id uint) (*Link, error)
	Gets(path string, id uint) ([]*Link, error)
	Save(s *Link) error
	Delete(hash string) error
	DeleteWithPathPrefix(path string, userID uint) error
}

// Storage is a storage.
type Storage struct {
	back StorageBackend
}

// NewStorage creates a share links storage from a backend.
func NewStorage(back StorageBackend) *Storage {
	return &Storage{back: back}
}

// All wraps a StorageBackend.All.
func (s *Storage) All() ([]*Link, error) {
	links, err := s.back.All()

	if err != nil {
		return nil, err
	}

	return s.purgeExpired(links)
}

// AllIncludingExpired returns every stored link without purging
// expired ones. It exists for administrative accounting (doc
// Phase 8): All() deletes expired links as a side effect, so an
// "expired" count taken from it would always read zero. Callers must
// not serve links obtained here without the expiry checks GetByHash
// performs.
func (s *Storage) AllIncludingExpired() ([]*Link, error) {
	return s.back.All()
}

// FindByUserID wraps a StorageBackend.FindByUserID.
func (s *Storage) FindByUserID(id uint) ([]*Link, error) {
	links, err := s.back.FindByUserID(id)

	if err != nil {
		return nil, err
	}

	return s.purgeExpired(links)
}

// GetByHash wraps a StorageBackend.GetByHash.
func (s *Storage) GetByHash(hash string) (*Link, error) {
	link, err := s.back.GetByHash(hash)
	if err != nil {
		return nil, err
	}

	if link.Expire != 0 && link.Expire <= time.Now().Unix() {
		if err := s.Delete(link.Hash); err != nil {
			return nil, err
		}
		return nil, fberrors.ErrNotExist
	}

	return link, nil
}

// purgeExpired removes expired links from the list, deleting them from
// the backend. It builds a new slice instead of removing elements while
// ranging: the previous in-place removal shifted the backing array
// mid-iteration and could skip an expired link that followed another
// expired link, leaving it listed (access was still blocked by
// GetByHash, but enumeration lied).
func (s *Storage) purgeExpired(links []*Link) ([]*Link, error) {
	now := time.Now().Unix()
	live := links[:0]
	for _, link := range links {
		if link.Expire != 0 && link.Expire <= now {
			if err := s.Delete(link.Hash); err != nil {
				return nil, err
			}
			continue
		}
		live = append(live, link)
	}
	return live, nil
}

// GetPermanent wraps a StorageBackend.GetPermanent
func (s *Storage) GetPermanent(path string, id uint) (*Link, error) {
	return s.back.GetPermanent(path, id)
}

// Gets wraps a StorageBackend.Gets
func (s *Storage) Gets(path string, id uint) ([]*Link, error) {
	links, err := s.back.Gets(path, id)

	if err != nil {
		return nil, err
	}

	return s.purgeExpired(links)
}

// Save wraps a StorageBackend.Save
func (s *Storage) Save(l *Link) error {
	return s.back.Save(l)
}

// Delete wraps a StorageBackend.Delete
func (s *Storage) Delete(hash string) error {
	return s.back.Delete(hash)
}

func (s *Storage) DeleteWithPathPrefix(path string, userID uint) error {
	return s.back.DeleteWithPathPrefix(path, userID)
}
