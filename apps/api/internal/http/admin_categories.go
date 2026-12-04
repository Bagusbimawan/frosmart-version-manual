package httpapi

import (
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

/* ---------- Kategori (Pemilik & Admin katalog) ---------- */

type categoryAdminDTO struct {
	ID            int64      `json:"id"`
	Name          string     `json:"name"`
	Slug          string     `json:"slug"`
	SortOrder     int32      `json:"sort_order"`
	ImageUploadID *uuid.UUID `json:"image_upload_id"`
	ImageURL      string     `json:"image_url"`
	ProductCount  int32      `json:"product_count"`
	LiveCount     int32      `json:"live_count"`
}

// GET /admin/categories
func (s *Server) adminCategories(w http.ResponseWriter, r *http.Request) {
	rows, err := s.q.AdminListCategoriesFull(r.Context())
	if err != nil {
		writeErr(w, r, err)
		return
	}
	out := make([]categoryAdminDTO, len(rows))
	for i, c := range rows {
		out[i] = categoryAdminDTO{ID: c.ID, Name: c.Name, Slug: c.Slug, SortOrder: c.SortOrder, ImageUploadID: c.ImageUploadID,
			ImageURL: s.img(c.Image), ProductCount: c.ProductCount, LiveCount: c.LiveCount}
	}
	ok(w, map[string]any{"items": out})
}

type categoryReq struct {
	Name          string     `json:"name"`
	ImageUploadID *uuid.UUID `json:"image_upload_id"`
}

// validCatalogImage: foto katalog harus unggahan publik yang sudah terkonfirmasi.
func (s *Server) validCatalogImage(r *http.Request, id *uuid.UUID) bool {
	if id == nil {
		return true
	}
	u, err := s.q.GetUpload(r.Context(), *id)
	return err == nil && u.Purpose == "product_image" && u.Status == "confirmed" && !u.IsPrivate
}

func (s *Server) validateCategory(r *http.Request, id int64, in *categoryReq) (string, map[string]string) {
	fe := map[string]string{}
	in.Name = strings.Join(strings.Fields(in.Name), " ")
	slug := slugify(in.Name)
	if n := utf8.RuneCountInString(in.Name); n < 2 || n > 40 || slug == "" {
		fe["name"] = "Tulis nama kategori 2–40 huruf."
	} else if taken, err := s.q.CategoryNameTaken(r.Context(), store.CategoryNameTakenParams{Name: in.Name, Slug: slug, ID: id}); err == nil && taken {
		fe["name"] = "Nama kategori ini sudah dipakai."
	}
	if !s.validCatalogImage(r, in.ImageUploadID) {
		fe["image"] = "Gambar belum selesai terunggah. Unggah ulang."
	}
	return slug, fe
}

// POST /admin/categories
func (s *Server) adminCreateCategory(w http.ResponseWriter, r *http.Request) {
	var in categoryReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	slug, fe := s.validateCategory(r, 0, &in)
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	id, err := s.q.CreateCategory(r.Context(), store.CreateCategoryParams{Name: in.Name, Slug: slug, ImageUploadID: in.ImageUploadID})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "category.create", "category", strconv.FormatInt(id, 10), in)
	ok(w, map[string]any{"id": id})
}

func categoryID(r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	return id, err == nil && id > 0
}

// PUT /admin/categories/{id} — ganti nama dan/atau gambar (image_upload_id null = hapus gambar).
func (s *Server) adminUpdateCategory(w http.ResponseWriter, r *http.Request) {
	id, okID := categoryID(r)
	if !okID {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in categoryReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	slug, fe := s.validateCategory(r, id, &in)
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	n, err := s.q.UpdateCategory(r.Context(), store.UpdateCategoryParams{ID: id, Name: in.Name, Slug: slug, ImageUploadID: in.ImageUploadID})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n == 0 {
		writeErr(w, r, ErrNotFound)
		return
	}
	s.logAct(r, "category.update", "category", strconv.FormatInt(id, 10), in)
	ok(w, map[string]any{"ok": true})
}

// PUT /admin/categories/order — {"ids":[3,1,2]} urutan tampil di web pembeli.
func (s *Server) adminOrderCategories(w http.ResponseWriter, r *http.Request) {
	var in struct {
		IDs []int64 `json:"ids"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if len(in.IDs) == 0 || len(in.IDs) > 200 {
		writeErr(w, r, Validation(map[string]string{"ids": "Urutan kategori tidak valid."}))
		return
	}
	err := s.shop().Tx(r.Context(), func(q *store.Queries) error {
		for i, id := range in.IDs {
			if err := q.SetCategoryOrder(r.Context(), store.SetCategoryOrderParams{ID: id, SortOrder: int32(i + 1)}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "category.reorder", "category", "", in)
	ok(w, map[string]any{"ok": true})
}

// DELETE /admin/categories/{id} — hanya kalau belum ada produk (termasuk draf/arsip) di kategori itu.
func (s *Server) adminDeleteCategory(w http.ResponseWriter, r *http.Request) {
	id, okID := categoryID(r)
	if !okID {
		writeErr(w, r, ErrNotFound)
		return
	}
	cnt, err := s.q.CategoryProductCount(r.Context(), id)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if cnt > 0 {
		writeErr(w, r, NewError(http.StatusConflict, "category_in_use",
			"Kategori ini masih dipakai "+strconv.Itoa(int(cnt))+" produk. Pindahkan produknya ke kategori lain dulu."))
		return
	}
	n, err := s.q.DeleteCategory(r.Context(), id)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n == 0 {
		writeErr(w, r, ErrNotFound)
		return
	}
	s.logAct(r, "category.delete", "category", strconv.FormatInt(id, 10), nil)
	ok(w, map[string]any{"ok": true})
}

/* ---------- Sampul dapur ---------- */

// PUT /admin/kitchens/{id}/cover — {"upload_id": "…"} atau null untuk menghapus sampul.
func (s *Server) adminKitchenCover(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in struct {
		UploadID *uuid.UUID `json:"upload_id"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if !s.validCatalogImage(r, in.UploadID) {
		writeErr(w, r, Validation(map[string]string{"cover": "Foto belum selesai terunggah. Unggah ulang."}))
		return
	}
	n, err := s.q.SetKitchenCover(r.Context(), store.SetKitchenCoverParams{ID: id, CoverUploadID: in.UploadID})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n == 0 {
		writeErr(w, r, ErrNotFound)
		return
	}
	s.logAct(r, "kitchen.cover", "kitchen", id.String(), in)
	ok(w, map[string]any{"ok": true})
}

// kitchenCoverURL: URL publik sampul dapur (kosong kalau belum ada).
func (s *Server) kitchenCoverURL(r *http.Request, uploadID *uuid.UUID) string {
	if uploadID == nil {
		return ""
	}
	u, err := s.q.GetUpload(r.Context(), *uploadID)
	if err != nil {
		return ""
	}
	return s.img(u.Bucket + "|" + u.ObjectKey)
}
