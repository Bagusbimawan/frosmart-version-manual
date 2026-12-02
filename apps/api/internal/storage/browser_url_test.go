package storage

import "testing"

func TestBrowserURL(t *testing.T) {
	s := &S3{cfg: S3Config{Endpoint: "https://acc.r2.cloudflarestorage.com", BrowserProxyURL: "https://frosmart.id/_storage/"}}
	got := s.browserURL("https://acc.r2.cloudflarestorage.com/b/k/x.jpg?X-Amz-Signature=abc")
	if want := "https://frosmart.id/_storage/b/k/x.jpg?X-Amz-Signature=abc"; got != want {
		t.Fatalf("got %s, want %s", got, want)
	}
	// Host lain tidak disentuh.
	if got := s.browserURL("https://lain.example/b/k"); got != "https://lain.example/b/k" {
		t.Fatalf("host lain berubah: %s", got)
	}
	// Tanpa proxy: URL apa adanya.
	s.cfg.BrowserProxyURL = ""
	if got := s.browserURL("https://acc.r2.cloudflarestorage.com/b/k"); got != "https://acc.r2.cloudflarestorage.com/b/k" {
		t.Fatalf("tanpa proxy berubah: %s", got)
	}
}
