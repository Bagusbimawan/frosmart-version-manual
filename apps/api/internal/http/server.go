package httpapi

import (
	"net/http"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/config"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/storage"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type Server struct {
	cfg      config.Config
	pool     *pgxpool.Pool
	q        *store.Queries
	redis    *redis.Client
	storage  storage.ObjectStorage
	supa     *auth.Supabase
	verifier *auth.Verifier
	uploads  *service.Uploads
}

type Deps struct {
	Config   config.Config
	Pool     *pgxpool.Pool
	Redis    *redis.Client
	Storage  storage.ObjectStorage
	Supabase *auth.Supabase
	Verifier *auth.Verifier
}

func New(d Deps) *Server {
	q := store.New(d.Pool)
	return &Server{
		cfg: d.Config, pool: d.Pool, q: q, redis: d.Redis, storage: d.Storage,
		supa: d.Supabase, verifier: d.Verifier,
		uploads: &service.Uploads{
			Q: q, Store: d.Storage,
			PrivateBucket: d.Config.S3BucketPrivate, PublicBucket: d.Config.S3BucketPublic,
			MaxBytes: d.Config.UploadMaxBytes, TTL: d.Config.PresignTTL,
		},
	}
}

func (s *Server) Routes() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.RealIP, requestLogger, middleware.Recoverer, securityHeaders)
	r.Use(cors(s.cfg.WebOrigin, s.cfg.AdminOrigin))

	r.Get("/healthz", s.health)

	r.Route("/api/v1", func(r chi.Router) {
		r.Use(csrf)
		r.Get("/health", s.health)

		// Pembeli
		r.Group(func(r chi.Router) {
			r.Use(s.requireUser)
			r.With(rateLimit("upload", 20, 10)).Post("/uploads/presign", s.userPresign)
			r.Post("/uploads/confirm", s.userConfirm)
			r.Get("/uploads/{id}/url", s.userReadURL)
		})

		// Admin
		r.Route("/admin", func(r chi.Router) {
			r.Group(func(r chi.Router) {
				r.Use(s.requireAdmin)
				r.Get("/me", s.adminMe)
				r.With(rateLimit("admin-upload", 60, 20)).Post("/uploads/presign", s.adminPresign)
				r.Post("/uploads/confirm", s.adminConfirm)
				r.Get("/uploads/{id}/url", s.adminReadURL)
				r.With(requirePerm(domain.PermAdminAccounts)).Get("/activity", s.adminActivity)
			})
		})
	})
	return r
}

func (s *Server) HTTPServer() *http.Server {
	return &http.Server{
		Addr:              s.cfg.HTTPAddr,
		Handler:           s.Routes(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
}
