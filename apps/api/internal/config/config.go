// Package config membaca konfigurasi dari environment.
package config

import (
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Env      string // development | production | test
	HTTPAddr string

	DatabaseURL string
	RedisURL    string

	WebOrigin         string
	AdminOrigin       string // scheme://host panel admin (untuk CORS), diturunkan dari AdminURL
	AdminURL          string // alamat panel admin lengkap, mis. https://frosmart.id/admin (tautan email)
	CookieDomainWeb   string
	CookieDomainAdmin string
	CookieSecure      bool

	// Autentikasi sendiri (internal/auth): kunci tanda tangan JWT HS256, minimal 32 karakter acak.
	AuthJWTSecret string

	// Login dengan Google (OAuth). Kosong = tombol Google tidak tampil.
	GoogleClientID     string
	GoogleClientSecret string

	// Object storage S3-compatible (Cloudflare R2, MinIO, S3). Boleh satu bucket untuk privat & publik.
	S3Endpoint        string
	S3Region          string
	S3AccessKey       string
	S3SecretKey       string
	S3BucketPrivate   string
	S3BucketPublic    string
	S3PublicBaseURL   string
	S3PresignEndpoint string // opsional: alamat storage untuk browser (lihat storage.S3Config)
	S3BrowserProxyURL string // opsional: proxy storage satu domain, mis. https://frosmart.id/_storage
	S3UsePathStyle    bool

	UploadMaxBytes int64
	PresignTTL     time.Duration

	FrosmartWA string

	// Saat war: maks. checkout bersamaan per produk yang boleh menunggu kunci stok di DB (gerbang Redis).
	CheckoutGatePerProduct int
	// Ukuran pool koneksi Postgres per proses (total semua proses < max_connections).
	DBMaxConns int

	// SMTP: reset sandi, undangan admin, dan email status pesanan ke pembeli.
	SMTPHost     string
	SMTPPort     int
	SMTPUsername string
	SMTPPassword string
	SMTPFrom     string // "Frosmart <noreply@domainanda>"

	// WhatsApp otomatis lewat sesi WhatsApp Web (whatsmeow) di worker. false = worker tidak membuka sesi.
	WAAutoEnabled bool

	AdminIdleTimeout time.Duration
	AdminMaxAttempts int
	AdminLockFor     time.Duration
	AdminTOTPEnabled bool
}

func Load() (Config, error) {
	c := Config{
		Env:                    get("APP_ENV", "development"),
		HTTPAddr:               get("HTTP_ADDR", ":8080"),
		DatabaseURL:            os.Getenv("DATABASE_URL"),
		RedisURL:               get("REDIS_URL", "redis://127.0.0.1:6379/0"),
		WebOrigin:              get("WEB_ORIGIN", "http://localhost:3000"),
		AdminURL:               strings.TrimRight(get("ADMIN_URL", get("ADMIN_ORIGIN", "http://localhost:3001/admin")), "/"),
		CookieDomainWeb:        os.Getenv("COOKIE_DOMAIN_WEB"),
		CookieDomainAdmin:      os.Getenv("COOKIE_DOMAIN_ADMIN"),
		AuthJWTSecret:          os.Getenv("AUTH_JWT_SECRET"),
		GoogleClientID:         strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID")),
		GoogleClientSecret:     strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_SECRET")),
		S3Endpoint:             os.Getenv("S3_ENDPOINT"),
		S3Region:               get("S3_REGION", "auto"),
		S3AccessKey:            get("S3_ACCESS_KEY", os.Getenv("S3_ACCESS_KEY_ID")),
		S3SecretKey:            get("S3_SECRET_KEY", os.Getenv("S3_SECRET_ACCESS_KEY")),
		S3BucketPrivate:        get("S3_BUCKET_PRIVATE", get("S3_BUCKET", "frosmart-private")),
		S3BucketPublic:         get("S3_BUCKET_PUBLIC", get("S3_BUCKET", "frosmart-public")),
		S3PublicBaseURL:        strings.TrimRight(os.Getenv("S3_PUBLIC_BASE_URL"), "/"),
		S3PresignEndpoint:      strings.TrimRight(os.Getenv("S3_PRESIGN_ENDPOINT"), "/"),
		S3BrowserProxyURL:      strings.TrimRight(os.Getenv("S3_BROWSER_PROXY_URL"), "/"),
		S3UsePathStyle:         getBool("S3_USE_PATH_STYLE", true),
		UploadMaxBytes:         int64(getInt("UPLOAD_MAX_MB", 5)) << 20,
		PresignTTL:             time.Duration(getInt("PRESIGN_TTL_SECONDS", 300)) * time.Second,
		FrosmartWA:             get("FROSMART_WA", "6283879357540"),
		CheckoutGatePerProduct: getInt("CHECKOUT_GATE_PER_PRODUCT", 4),
		DBMaxConns:             getInt("DB_MAX_CONNS", 8),
		SMTPHost:               os.Getenv("SMTP_HOST"),
		SMTPPort:               getInt("SMTP_PORT", 587),
		SMTPUsername:           os.Getenv("SMTP_USERNAME"),
		SMTPPassword:           os.Getenv("SMTP_PASSWORD"),
		SMTPFrom:               os.Getenv("SMTP_FROM"),
		WAAutoEnabled:          getBool("WA_AUTO_ENABLED", true),
		AdminIdleTimeout:       8 * time.Hour,
		AdminMaxAttempts:       5,
		AdminLockFor:           15 * time.Minute,
		AdminTOTPEnabled:       getBool("ADMIN_TOTP_ENABLED", false),
	}
	c.CookieSecure = getBool("COOKIE_SECURE", c.Env == "production")
	c.AdminOrigin = originOf(c.AdminURL)

	var missing []string
	for k, v := range map[string]string{
		"DATABASE_URL":    c.DatabaseURL,
		"AUTH_JWT_SECRET": c.AuthJWTSecret,
	} {
		if v == "" {
			missing = append(missing, k)
		}
	}
	if len(missing) > 0 {
		return c, fmt.Errorf("env wajib belum diisi: %s", strings.Join(missing, ", "))
	}
	if len(c.AuthJWTSecret) < 32 {
		return c, fmt.Errorf("AUTH_JWT_SECRET minimal 32 karakter (buat dengan: openssl rand -base64 48)")
	}
	return c, nil
}

// originOf: "https://frosmart.id/admin" → "https://frosmart.id".
func originOf(u string) string {
	if p, err := url.Parse(u); err == nil && p.Scheme != "" && p.Host != "" {
		return p.Scheme + "://" + p.Host
	}
	return u
}

func get(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func getInt(k string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(k)); err == nil {
		return v
	}
	return def
}

func getBool(k string, def bool) bool {
	if v, err := strconv.ParseBool(os.Getenv(k)); err == nil {
		return v
	}
	return def
}
