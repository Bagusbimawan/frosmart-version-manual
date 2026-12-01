// Package storage membungkus object storage S3-compatible (Cloudflare R2, S3, MinIO).
package storage

import (
	"context"
	"io"
	"time"
)

// ObjectInfo adalah metadata objek yang sudah ada di bucket.
type ObjectInfo struct {
	Size        int64
	ContentType string
}

// ObjectStorage adalah satu-satunya pintu API ke file. Bucket private dibaca lewat presigned GET.
type ObjectStorage interface {
	// PresignPut membuat URL PUT berumur pendek. Content-Type ikut ditandatangani,
	// jadi klien wajib mengirim header yang sama.
	PresignPut(ctx context.Context, bucket, key, contentType string, ttl time.Duration) (string, error)
	PresignGet(ctx context.Context, bucket, key string, ttl time.Duration) (string, error)
	Head(ctx context.Context, bucket, key string) (ObjectInfo, error)
	// Get membuka isi objek (dipakai GET /media untuk foto produk dari bucket privat).
	Get(ctx context.Context, bucket, key string) (io.ReadCloser, ObjectInfo, error)
	Put(ctx context.Context, bucket, key, contentType string, body io.Reader, size int64) error
	Delete(ctx context.Context, bucket, key string) error
	EnsureBucket(ctx context.Context, bucket string) error
	// PublicURL untuk objek di bucket publik (foto produk).
	PublicURL(bucket, key string) string
}

// ErrNotFound dikembalikan Head kalau objek tidak ada (klien belum mengunggah).
type notFound struct{}

func (notFound) Error() string { return "objek tidak ditemukan" }

var ErrNotFound error = notFound{}
