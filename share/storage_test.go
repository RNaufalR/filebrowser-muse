package share

import (
	"testing"
	"time"
)

// fakeBackend is an in-memory StorageBackend for testing the wrapper's
// expiry behaviour without a database.
type fakeBackend struct {
	links   []*Link
	deleted map[string]bool
}

func (f *fakeBackend) All() ([]*Link, error)                    { return f.links, nil }
func (f *fakeBackend) FindByUserID(uint) ([]*Link, error)       { return f.links, nil }
func (f *fakeBackend) Gets(string, uint) ([]*Link, error)       { return f.links, nil }
func (f *fakeBackend) GetByHash(string) (*Link, error)          { return f.links[0], nil }
func (f *fakeBackend) GetPermanent(string, uint) (*Link, error) { return f.links[0], nil }
func (f *fakeBackend) Save(*Link) error                         { return nil }
func (f *fakeBackend) DeleteWithPathPrefix(string, uint) error  { return nil }
func (f *fakeBackend) Delete(hash string) error {
	if f.deleted == nil {
		f.deleted = map[string]bool{}
	}
	f.deleted[hash] = true
	return nil
}

// Regression: the previous implementation removed slice elements while
// ranging over the same slice, which shifted the backing array and
// could skip an expired link sitting right behind another expired one.
// Two adjacent expired links must both be purged and deleted.
func TestPurgeExpiredRemovesAdjacentExpiredLinks(t *testing.T) {
	past := time.Now().Unix() - 60
	back := &fakeBackend{links: []*Link{
		{Hash: "expired-1", Expire: past},
		{Hash: "expired-2", Expire: past},
		{Hash: "live", Expire: 0},
		{Hash: "expired-3", Expire: past},
		{Hash: "future", Expire: time.Now().Unix() + 3600},
	}}
	s := NewStorage(back)

	live, err := s.All()
	if err != nil {
		t.Fatalf("All: %v", err)
	}
	if len(live) != 2 || live[0].Hash != "live" || live[1].Hash != "future" {
		t.Fatalf("expected only live+future to survive, got %v", live)
	}
	for _, h := range []string{"expired-1", "expired-2", "expired-3"} {
		if !back.deleted[h] {
			t.Errorf("expired link %s was not deleted from backend", h)
		}
	}
	if back.deleted["live"] || back.deleted["future"] {
		t.Errorf("live links must not be deleted: %v", back.deleted)
	}
}
