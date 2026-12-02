package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/aws/smithy-go"
)

type S3Config struct {
	Endpoint      string
	Region        string
	AccessKey     string
	SecretKey     string
	UsePathStyle  bool
	PublicBaseURL string // mis. https://frosmart.example/api/v1/media (foto produk lewat API)
	// PresignEndpoint: alamat storage yang dibuka BROWSER untuk presigned PUT/GET, kalau berbeda dari
	// alamat yang dipakai server (mis. Docker lokal: server → http://minio:9000, browser → http://localhost:9000).
	PresignEndpoint string
	// BrowserProxyURL: kalau diisi (mis. https://frosmart.id/_storage), URL presigned tetap ditandatangani
	// untuk host storage asli, lalu awalannya diganti ke alamat ini. Reverse proxy (Caddy) meneruskan
	// /_storage/* ke storage dengan Host asli, jadi tanda tangan tetap cocok dan browser tidak butuh CORS.
	BrowserProxyURL string
}

type S3 struct {
	client  *s3.Client
	presign *s3.PresignClient
	cfg     S3Config
}

func NewS3(cfg S3Config) (*S3, error) {
	if cfg.Endpoint == "" || cfg.AccessKey == "" || cfg.SecretKey == "" {
		return nil, errors.New("S3_ENDPOINT, S3_ACCESS_KEY, dan S3_SECRET_KEY wajib diisi")
	}
	client := s3.New(s3.Options{
		Region:       cfg.Region,
		BaseEndpoint: aws.String(cfg.Endpoint),
		UsePathStyle: cfg.UsePathStyle,
		Credentials:  credentials.NewStaticCredentialsProvider(cfg.AccessKey, cfg.SecretKey, ""),
		// Sebagian storage S3-compatible (MinIO lama, mock) belum mendukung checksum CRC default SDK terbaru.
		RequestChecksumCalculation: aws.RequestChecksumCalculationWhenRequired,
		ResponseChecksumValidation: aws.ResponseChecksumValidationWhenRequired,
	})
	presignClient := client
	if cfg.PresignEndpoint != "" && cfg.PresignEndpoint != cfg.Endpoint {
		presignClient = s3.New(s3.Options{
			Region: cfg.Region, BaseEndpoint: aws.String(cfg.PresignEndpoint), UsePathStyle: cfg.UsePathStyle,
			Credentials:                credentials.NewStaticCredentialsProvider(cfg.AccessKey, cfg.SecretKey, ""),
			RequestChecksumCalculation: aws.RequestChecksumCalculationWhenRequired,
			ResponseChecksumValidation: aws.ResponseChecksumValidationWhenRequired,
		})
	}
	return &S3{client: client, presign: s3.NewPresignClient(presignClient), cfg: cfg}, nil
}

func (s *S3) PresignPut(ctx context.Context, bucket, key, contentType string, ttl time.Duration) (string, error) {
	req, err := s.presign.PresignPutObject(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(bucket),
		Key:         aws.String(key),
		ContentType: aws.String(contentType),
	}, s3.WithPresignExpires(ttl))
	if err != nil {
		return "", err
	}
	return s.browserURL(req.URL), nil
}

func (s *S3) PresignGet(ctx context.Context, bucket, key string, ttl time.Duration) (string, error) {
	req, err := s.presign.PresignGetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(bucket),
		Key:    aws.String(key),
	}, s3.WithPresignExpires(ttl))
	if err != nil {
		return "", err
	}
	return s.browserURL(req.URL), nil
}

func (s *S3) browserURL(u string) string {
	if s.cfg.BrowserProxyURL == "" {
		return u
	}
	base := s.cfg.PresignEndpoint
	if base == "" {
		base = s.cfg.Endpoint
	}
	base = strings.TrimRight(base, "/")
	if strings.HasPrefix(u, base+"/") {
		return strings.TrimRight(s.cfg.BrowserProxyURL, "/") + u[len(base):]
	}
	return u
}

func (s *S3) Head(ctx context.Context, bucket, key string) (ObjectInfo, error) {
	out, err := s.client.HeadObject(ctx, &s3.HeadObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)})
	if err != nil {
		var re interface{ HTTPStatusCode() int }
		if errors.As(err, &re) && re.HTTPStatusCode() == http.StatusNotFound {
			return ObjectInfo{}, ErrNotFound
		}
		return ObjectInfo{}, err
	}
	return ObjectInfo{Size: aws.ToInt64(out.ContentLength), ContentType: aws.ToString(out.ContentType)}, nil
}

func (s *S3) Get(ctx context.Context, bucket, key string) (io.ReadCloser, ObjectInfo, error) {
	out, err := s.client.GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)})
	if err != nil {
		var re interface{ HTTPStatusCode() int }
		if errors.As(err, &re) && re.HTTPStatusCode() == http.StatusNotFound {
			return nil, ObjectInfo{}, ErrNotFound
		}
		return nil, ObjectInfo{}, err
	}
	return out.Body, ObjectInfo{Size: aws.ToInt64(out.ContentLength), ContentType: aws.ToString(out.ContentType)}, nil
}

func (s *S3) Put(ctx context.Context, bucket, key, contentType string, body io.Reader, size int64) error {
	_, err := s.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket:        aws.String(bucket),
		Key:           aws.String(key),
		ContentType:   aws.String(contentType),
		ContentLength: aws.Int64(size),
		Body:          body,
	})
	return err
}

func (s *S3) Delete(ctx context.Context, bucket, key string) error {
	_, err := s.client.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)})
	return err
}

func (s *S3) EnsureBucket(ctx context.Context, bucket string) error {
	if _, err := s.client.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: aws.String(bucket)}); err == nil {
		return nil
	}
	_, err := s.client.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: aws.String(bucket)})
	var owned *types.BucketAlreadyOwnedByYou
	var exists *types.BucketAlreadyExists
	var api smithy.APIError
	switch {
	case err == nil, errors.As(err, &owned), errors.As(err, &exists):
		return nil
	case errors.As(err, &api) && (api.ErrorCode() == "BucketAlreadyExists" || api.ErrorCode() == "Duplicate"):
		return nil
	default:
		return fmt.Errorf("gagal membuat bucket %s: %w", bucket, err)
	}
}

func (s *S3) PublicURL(bucket, key string) string {
	if s.cfg.PublicBaseURL == "" {
		return fmt.Sprintf("%s/%s/%s", s.cfg.Endpoint, bucket, key)
	}
	return fmt.Sprintf("%s/%s/%s", s.cfg.PublicBaseURL, bucket, key)
}
