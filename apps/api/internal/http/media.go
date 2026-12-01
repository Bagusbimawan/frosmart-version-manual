package httpapi

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/frosmart/frosmart-manual/apps/api/internal/storage"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
)

// GET /media/{bucket}/{key...} — foto produk/dapur/kategori dari bucket privat (mis. R2 satu bucket).
// Hanya objek yang tercatat publik di tabel uploads; bukti transfer dll. tetap lewat presigned GET.
// Kunci objek unik per unggahan, jadi boleh di-cache selamanya (browser, Cloudflare, optimizer Next).
func (s *Server) media(w http.ResponseWriter, r *http.Request) {
	bucket := chi.URLParam(r, "bucket")
	key := chi.URLParam(r, "*")
	if bucket == "" || key == "" || strings.Contains(key, "..") {
		writeErr(w, r, ErrNotFound)
		return
	}
	up, err := s.q.GetPublicUploadByKey(r.Context(), store.GetPublicUploadByKeyParams{Bucket: bucket, ObjectKey: key})
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	body, info, err := s.storage.Get(r.Context(), bucket, key)
	if errors.Is(err, storage.ErrNotFound) {
		writeErr(w, r, ErrNotFound)
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	defer body.Close()
	ct := up.Mime
	if ct == "" {
		ct = info.ContentType
	}
	h := w.Header()
	h.Set("Content-Type", ct)
	if info.Size > 0 {
		h.Set("Content-Length", strconv.FormatInt(info.Size, 10))
	}
	h.Set("Cache-Control", "public, max-age=31536000, immutable")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	_, _ = io.Copy(w, body)
}
