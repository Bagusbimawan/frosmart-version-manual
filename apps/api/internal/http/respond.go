// Package httpapi berisi router chi, middleware, dan handler REST /api/v1.
package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
)

// Error adalah error yang aman ditampilkan ke pengguna (pesan Bahasa Indonesia).
type Error struct {
	Status  int               `json:"-"`
	Code    string            `json:"code"`
	Message string            `json:"message"`
	Fields  map[string]string `json:"fields,omitempty"`
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

func NewError(status int, code, msg string) *Error {
	return &Error{Status: status, Code: code, Message: msg}
}

var (
	ErrUnauthorized = NewError(http.StatusUnauthorized, "unauthorized", "Silakan masuk dulu.")
	ErrSessionEnded = NewError(http.StatusUnauthorized, "session_expired", "Sesi berakhir. Silakan masuk lagi.")
	ErrForbidden    = NewError(http.StatusForbidden, "forbidden", "Kamu tidak punya akses ke halaman ini.")
	ErrNotFound     = NewError(http.StatusNotFound, "not_found", "Data tidak ditemukan.")
	ErrRateLimited  = NewError(http.StatusTooManyRequests, "rate_limited", "Terlalu banyak percobaan. Coba lagi sebentar lagi.")
	ErrCSRF         = NewError(http.StatusForbidden, "csrf", "Permintaan ditolak. Muat ulang halaman lalu coba lagi.")
	ErrBadJSON      = NewError(http.StatusBadRequest, "bad_request", "Format permintaan tidak valid.")
)

func Validation(fields map[string]string) *Error {
	return &Error{Status: http.StatusUnprocessableEntity, Code: "validation", Message: "Periksa lagi isian yang ditandai.", Fields: fields}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func ok(w http.ResponseWriter, v any) { writeJSON(w, http.StatusOK, v) }

func writeErr(w http.ResponseWriter, r *http.Request, err error) {
	var e *Error
	if !errors.As(err, &e) {
		slog.ErrorContext(r.Context(), "internal error", "err", err, "path", r.URL.Path)
		e = NewError(http.StatusInternalServerError, "internal", "Terjadi kesalahan di server. Coba lagi.")
	}
	writeJSON(w, e.Status, map[string]any{"error": e})
}

func decode(r *http.Request, v any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return ErrBadJSON
	}
	return nil
}
