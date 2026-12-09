package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/storage"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Owner: siapa yang mengunggah/membaca file.
type Owner struct {
	Type string // user | admin
	ID   uuid.UUID
}

type UploadPolicy struct {
	Actors    []string // user, admin
	Public    bool     // bucket publik (foto produk)
	Mimes     []string
	AdminPerm string // izin admin yang dibutuhkan (dicek handler)
}

var imageMimes = []string{"image/jpeg", "image/png", "image/webp", "image/heic"}

// UploadPolicies: tujuan → siapa boleh mengunggah dan tipe file.
var UploadPolicies = map[string]UploadPolicy{
	"payment_proof":   {Actors: []string{"user"}, Mimes: append([]string{"application/pdf"}, imageMimes...)},
	"complaint_photo": {Actors: []string{"user"}, Mimes: imageMimes},
	"review_photo":    {Actors: []string{"user"}, Mimes: imageMimes},
	"avatar":          {Actors: []string{"user"}, Mimes: imageMimes},
	"shipment_photo":  {Actors: []string{"admin"}, Mimes: imageMimes, AdminPerm: "shipments"},
	"refund_proof":    {Actors: []string{"admin"}, Mimes: append([]string{"application/pdf"}, imageMimes...), AdminPerm: "cancel_refund"},
	"payout_proof":    {Actors: []string{"admin"}, Mimes: append([]string{"application/pdf"}, imageMimes...), AdminPerm: "payouts"},
	"product_image":   {Actors: []string{"admin", "kitchen"}, Mimes: imageMimes, Public: true, AdminPerm: "products"},
	"kitchen_doc":     {Actors: []string{"admin"}, Mimes: append([]string{"application/pdf"}, imageMimes...), AdminPerm: "kitchens"},
	// Portal penjual: foto paket tersegel, foto tanggapan komplain (privat), foto sampul dapur (publik, tayang setelah dicek admin).
	"sealed_photo":           {Actors: []string{"kitchen"}, Mimes: imageMimes},
	"kitchen_response_photo": {Actors: []string{"kitchen"}, Mimes: imageMimes},
	"kitchen_cover":          {Actors: []string{"kitchen"}, Mimes: imageMimes, Public: true},
}

var extByMime = map[string]string{
	"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "application/pdf": "pdf",
}

type Uploads struct {
	Q             *store.Queries
	Store         storage.ObjectStorage
	PrivateBucket string
	PublicBucket  string
	MaxBytes      int64
	TTL           time.Duration
}

// UserError: kesalahan input yang aman ditampilkan; handler memetakannya ke 4xx.
type UserError struct {
	Code, Message string
	Status        int
}

func (e *UserError) Error() string { return e.Message }

func userErr(status int, code, msg string) error {
	return &UserError{Status: status, Code: code, Message: msg}
}

type PresignResult struct {
	UploadID  uuid.UUID         `json:"upload_id"`
	Key       string            `json:"key"`
	URL       string            `json:"url"`
	Method    string            `json:"method"`
	Headers   map[string]string `json:"headers"`
	ExpiresAt time.Time         `json:"expires_at"`
}

func (u *Uploads) Presign(ctx context.Context, owner Owner, purpose, mime string, size int64) (PresignResult, error) {
	pol, ok := UploadPolicies[purpose]
	if !ok || !contains(pol.Actors, owner.Type) {
		return PresignResult{}, userErr(403, "forbidden", "Jenis unggahan ini tidak diizinkan.")
	}
	mime = strings.ToLower(strings.TrimSpace(mime))
	if !contains(pol.Mimes, mime) {
		return PresignResult{}, userErr(422, "file_type", "Tipe file tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.")
	}
	if size <= 0 || size > u.MaxBytes {
		return PresignResult{}, userErr(422, "file_size", fmt.Sprintf("Ukuran file maksimal %d MB.", u.MaxBytes>>20))
	}
	bucket := u.PrivateBucket
	if pol.Public {
		bucket = u.PublicBucket
	}
	now := time.Now().UTC()
	key := fmt.Sprintf("%s/%04d/%02d/%s.%s", purpose, now.Year(), now.Month(), uuid.NewString(), extByMime[mime])
	url, err := u.Store.PresignPut(ctx, bucket, key, mime, u.TTL)
	if err != nil {
		return PresignResult{}, err
	}
	ownerID := owner.ID
	rec, err := u.Q.CreateUpload(ctx, store.CreateUploadParams{
		Bucket: bucket, ObjectKey: key, Purpose: purpose, Mime: mime, SizeBytes: size,
		OwnerType: owner.Type, OwnerID: &ownerID, IsPrivate: !pol.Public,
	})
	if err != nil {
		return PresignResult{}, err
	}
	return PresignResult{
		UploadID: rec.ID, Key: key, URL: url, Method: "PUT",
		Headers: map[string]string{"Content-Type": mime}, ExpiresAt: now.Add(u.TTL),
	}, nil
}

// Confirm dipanggil setelah klien selesai PUT. Ukuran dan tipe dicek ulang dari objek sebenarnya.
func (u *Uploads) Confirm(ctx context.Context, owner Owner, key string) (store.Upload, error) {
	rec, err := u.Q.GetUploadByKey(ctx, key)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !sameOwner(rec, owner)) {
		return store.Upload{}, userErr(404, "not_found", "Unggahan tidak ditemukan.")
	} else if err != nil {
		return store.Upload{}, err
	}
	if rec.Status == "confirmed" {
		return rec, nil
	}
	info, err := u.Store.Head(ctx, rec.Bucket, rec.ObjectKey)
	if errors.Is(err, storage.ErrNotFound) {
		return store.Upload{}, userErr(409, "upload_missing", "File belum terunggah. Coba unggah ulang.")
	} else if err != nil {
		return store.Upload{}, err
	}
	if info.Size > u.MaxBytes || (info.ContentType != "" && !strings.EqualFold(info.ContentType, rec.Mime)) {
		_ = u.Store.Delete(ctx, rec.Bucket, rec.ObjectKey)
		return store.Upload{}, userErr(422, "file_invalid", fmt.Sprintf("File ditolak: tipe tidak sesuai atau lebih dari %d MB.", u.MaxBytes>>20))
	}
	return u.Q.ConfirmUpload(ctx, store.ConfirmUploadParams{ID: rec.ID, SizeBytes: info.Size})
}

// ReadURL mengembalikan URL baca. File private hanya untuk pemiliknya atau admin;
// aturan tambahan (mis. pembeli melihat foto kiriman pesanannya) dicek di service pesanan.
func (u *Uploads) ReadURL(ctx context.Context, rec store.Upload, viewer Owner, ttl time.Duration) (string, error) {
	if !rec.IsPrivate {
		return u.Store.PublicURL(rec.Bucket, rec.ObjectKey), nil
	}
	if viewer.Type != "admin" && !sameOwner(rec, viewer) {
		return "", userErr(404, "not_found", "File tidak ditemukan.")
	}
	return u.Store.PresignGet(ctx, rec.Bucket, rec.ObjectKey, ttl)
}

func sameOwner(rec store.Upload, o Owner) bool {
	return rec.OwnerType == o.Type && rec.OwnerID != nil && *rec.OwnerID == o.ID
}

func contains(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}
