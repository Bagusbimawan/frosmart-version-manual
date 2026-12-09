package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// GET /healthz — dipakai docker healthcheck.
// Version: versi aplikasi, diisi saat build (-ldflags -X …/internal/http.Version=1.7.0).
var Version = "dev"

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	checks := map[string]string{"db": "ok", "redis": "ok"}
	status := http.StatusOK
	if err := s.pool.Ping(ctx); err != nil {
		checks["db"], status = "error", http.StatusServiceUnavailable
	}
	if s.redis == nil {
		checks["redis"] = "disabled"
	} else if err := s.redis.Ping(ctx).Err(); err != nil {
		checks["redis"], status = "error", http.StatusServiceUnavailable
	}
	writeJSON(w, status, map[string]any{"status": map[bool]string{true: "ok", false: "degraded"}[status == 200], "checks": checks, "version": Version, "time": time.Now().UTC()})
}

func mapServiceErr(err error) error {
	var fe service.FieldErrors
	if errors.As(err, &fe) {
		return Validation(map[string]string(fe))
	}
	var ue *service.UserError
	if errors.As(err, &ue) {
		return NewError(ue.Status, ue.Code, ue.Message)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

type presignReq struct {
	Purpose string `json:"purpose"`
	Mime    string `json:"mime"`
	Size    int64  `json:"size"`
}

type confirmReq struct {
	Key string `json:"key"`
}

func (s *Server) presign(w http.ResponseWriter, r *http.Request, owner service.Owner) {
	var in presignReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	res, err := s.uploads.Presign(r.Context(), owner, in.Purpose, in.Mime, in.Size)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, res)
}

func (s *Server) confirm(w http.ResponseWriter, r *http.Request, owner service.Owner) {
	var in confirmReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	rec, err := s.uploads.Confirm(r.Context(), owner, in.Key)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"upload_id": rec.ID, "key": rec.ObjectKey, "size": rec.SizeBytes, "mime": rec.Mime})
}

func (s *Server) readURL(w http.ResponseWriter, r *http.Request, viewer service.Owner) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	rec, err := s.q.GetUpload(r.Context(), id)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	url, err := s.uploads.ReadURL(r.Context(), rec, viewer, 2*time.Minute)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	if r.URL.Query().Get("redirect") == "1" {
		w.Header().Set("Cache-Control", "no-store")
		http.Redirect(w, r, url, http.StatusFound)
		return
	}
	ok(w, map[string]string{"url": url})
}

func (s *Server) userOwner(r *http.Request) service.Owner {
	u, _ := UserFrom(r.Context())
	return service.Owner{Type: "user", ID: u.ID}
}

func (s *Server) adminOwner(r *http.Request) service.Owner {
	a, _ := AdminFrom(r.Context())
	return service.Owner{Type: "admin", ID: a.ID}
}

func (s *Server) userPresign(w http.ResponseWriter, r *http.Request) { s.presign(w, r, s.userOwner(r)) }
func (s *Server) userConfirm(w http.ResponseWriter, r *http.Request) { s.confirm(w, r, s.userOwner(r)) }
func (s *Server) userReadURL(w http.ResponseWriter, r *http.Request) { s.readURL(w, r, s.userOwner(r)) }

func (s *Server) adminPresign(w http.ResponseWriter, r *http.Request) {
	// Peek purpose untuk cek izin per tujuan (mis. foto kiriman butuh izin "shipments").
	var in presignReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	a, _ := AdminFrom(r.Context())
	if pol, ok := service.UploadPolicies[in.Purpose]; ok && pol.AdminPerm != "" &&
		!domain.Role(a.Role).Can(domain.Permission(pol.AdminPerm)) {
		writeErr(w, r, ErrForbidden)
		return
	}
	res, err := s.uploads.Presign(r.Context(), s.adminOwner(r), in.Purpose, in.Mime, in.Size)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, res)
}
func (s *Server) adminConfirm(w http.ResponseWriter, r *http.Request) {
	s.confirm(w, r, s.adminOwner(r))
}
func (s *Server) adminReadURL(w http.ResponseWriter, r *http.Request) {
	s.readURL(w, r, s.adminOwner(r))
}

func (s *Server) adminMe(w http.ResponseWriter, r *http.Request) {
	a, _ := AdminFrom(r.Context())
	role := domain.Role(a.Role)
	ok(w, map[string]any{
		"id": a.ID, "name": a.Name, "email": a.Email, "role": a.Role, "role_label": role.Label(),
		"permissions": role.Permissions(),
	})
}

// GET /admin/activity?limit=&offset= — log aktivitas admin (Pemilik).
func (s *Server) adminActivity(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := s.q.ListAdminActivity(r.Context(), store.ListAdminActivityParams{Limit: int32(limit), Offset: int32(max(offset, 0))})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": rows})
}
