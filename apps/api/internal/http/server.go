package httpapi

import (
	"net/http"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/config"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/gate"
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
	idp      *auth.Local
	verifier *auth.Verifier
	uploads  *service.Uploads
	gate     *gate.Gate
}

type Deps struct {
	Config   config.Config
	Pool     *pgxpool.Pool
	Redis    *redis.Client
	Storage  storage.ObjectStorage
	Auth     *auth.Local
	Verifier *auth.Verifier
}

func New(d Deps) *Server {
	q := store.New(d.Pool)
	return &Server{
		cfg: d.Config, pool: d.Pool, q: q, redis: d.Redis, storage: d.Storage,
		idp: d.Auth, verifier: d.Verifier,
		gate: &gate.Gate{Redis: d.Redis, PerProduct: d.Config.CheckoutGatePerProduct},
		uploads: &service.Uploads{
			Q: q, Store: d.Storage,
			PrivateBucket: d.Config.S3BucketPrivate, PublicBucket: d.Config.S3BucketPublic,
			MaxBytes: d.Config.UploadMaxBytes, TTL: d.Config.PresignTTL,
		},
	}
}

func (s *Server) Routes() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.RequestID, trustedRealIP, requestLogger, middleware.Recoverer, securityHeaders)
	r.Use(cors(s.cfg.WebOrigin, s.cfg.AdminOrigin))

	r.Get("/healthz", s.health)

	r.Route("/api/v1", func(r chi.Router) {
		r.Use(csrf)
		// Foto publik (produk, dapur, kategori) dari bucket privat.
		r.With(rateLimit("media", 3000, 500)).Get("/media/{bucket}/*", s.media)
		r.Get("/health", s.health)

		// Publik: katalog
		r.Get("/catalog/home", s.catalogHome)
		r.Get("/categories", s.listCategories)
		r.Get("/products", s.listProducts)
		r.Get("/products/{slug}", s.productDetail)
		r.Get("/kitchens", s.listKitchens)
		r.Get("/kitchens/{slug}", s.kitchenDetail)
		r.Get("/reviews", s.listReviews)
		r.Get("/cities", s.listCities)
		r.With(rateLimit("suggest", 120, 30)).Get("/search/suggest", s.searchSuggest)
		r.With(rateLimit("product-request", 10, 5)).Post("/product-requests", s.createProductRequest)
		r.With(rateLimit("cart-resolve", 120, 30)).Post("/cart/resolve", s.resolveCart)
		r.With(rateLimit("kitchen-application", 5, 3)).Post("/public/kitchen-applications", s.publicApplication)

		// Auth pembeli
		r.Route("/auth", func(r chi.Router) {
			r.With(rateLimit("register", 5, 5)).Post("/register", s.register)
			r.With(rateLimit("login", 10, 5)).Post("/login", s.login)
			r.Post("/logout", s.logout)
			r.With(rateLimit("refresh", 30, 10)).Post("/refresh", s.refresh)
			r.With(rateLimit("forgot", 3, 3)).Post("/forgot", s.forgot)
			r.With(rateLimit("reset", 5, 5)).Post("/reset", s.resetPassword)
			r.Get("/providers", s.authProviders)
			r.With(rateLimit("google", 30, 10)).Get("/google/start", s.googleStart)
			r.With(rateLimit("google", 30, 10)).Get("/google/callback", s.googleCallback)
			r.Get("/google/pending", s.googlePendingInfo)
			r.With(rateLimit("register", 5, 5)).Post("/google/complete", s.googleComplete)
			r.With(rateLimit("google-link", 5, 5)).Post("/google/link", s.googleLink)
		})

		// Pembeli
		r.Group(func(r chi.Router) {
			r.Use(s.requireUser)
			r.Get("/me", s.getMe)
			r.Put("/me", s.updateMe)
			r.With(rateLimit("password", 5, 5)).Post("/me/password", s.changePassword)
			r.Delete("/me", s.deleteMe)
			r.Get("/me/addresses", s.listAddresses)
			r.Post("/me/addresses", s.createAddress)
			r.Put("/me/addresses/{id}", s.updateAddress)
			r.Post("/me/addresses/{id}/default", s.setDefaultAddress)
			r.Delete("/me/addresses/{id}", s.deleteAddress)
			r.Get("/me/reviews", s.myReviews)
			r.Post("/reviews", s.createReview)
			r.With(rateLimitUser("upload", 20, 10)).Post("/uploads/presign", s.userPresign)
			r.Post("/uploads/confirm", s.userConfirm)
			r.Get("/uploads/{id}/url", s.userReadURL)

			// Keranjang, checkout, pembayaran
			r.Get("/cart", s.getCart)
			r.With(rateLimitUser("cart", 120, 30)).Put("/cart", s.putCart)
			r.With(rateLimitUser("cart", 120, 30)).Post("/cart/merge", s.mergeCart)
			r.With(rateLimitUser("quote", 60, 20)).Post("/checkout/quote", s.checkoutQuote)
			r.With(rateLimitUser("checkout", 30, 10)).Post("/orders", s.createOrder)
			r.Get("/orders/{no}/payment", s.orderPayment)
			r.With(rateLimit("proof", 10, 5)).Post("/orders/{no}/payment-proofs", s.submitProof)
			r.Get("/orders", s.myOrders)
			r.Get("/orders/{no}", s.myOrderDetail)
			r.With(rateLimit("order-action", 20, 10)).Post("/orders/{no}/cancel", s.myOrderCancel)
			r.With(rateLimit("order-action", 20, 10)).Post("/orders/{no}/complete", s.myOrderComplete)
			r.Get("/orders/{no}/complaint-form", s.complaintForm)
			r.With(rateLimit("complaint", 5, 3)).Post("/orders/{no}/complaints", s.createComplaint)
			r.With(rateLimit("order-action", 20, 10)).Post("/orders/{no}/shipments/{n}/received", s.myShipmentReceived)
			r.Get("/notifications", s.myNotifications)
			r.Post("/notifications/read-all", s.readAllNotifications)
			r.Post("/notifications/{id}/read", s.readNotification)
			r.Put("/me/notif-prefs", s.updateNotifPrefs)
		})

		// Portal penjual (dapur mitra)
		r.Route("/kitchen", func(r chi.Router) {
			r.With(rateLimit("kitchen-login", 10, 5)).Post("/auth/login", s.kitchenLogin)
			r.Post("/auth/logout", s.kitchenLogout)
			r.With(rateLimit("kitchen-refresh", 30, 10)).Post("/auth/refresh", s.kitchenRefresh)
			// Aktivasi / atur ulang sandi lewat tautan undangan (publik, token sekali pakai).
			r.With(rateLimit("kitchen-invite-view", 120, 30)).Get("/invites/{token}", s.kitchenInvite)
			r.With(rateLimit("kitchen-invite", 20, 5)).Post("/invites/{token}/accept", s.kitchenAcceptInvite)
			r.Group(func(r chi.Router) {
				r.Use(s.requireKitchen)
				r.Get("/me", s.kitchenMe)
				r.With(rateLimit("kitchen-password", 5, 5)).Post("/auth/password", s.kitchenChangePassword)
				r.Get("/orders", s.kitchenOrdersV2)
				r.Get("/home", s.kitchenHome)
				r.With(rateLimit("kitchen-action", 60, 20)).Patch("/settings", s.kitchenSettings)
				r.With(rateLimit("kitchen-submit", 30, 10)).Post("/profile", s.kitchenSubmitProfile)
				r.With(rateLimit("kitchen-password", 5, 5)).Post("/auth/logout-all", s.kitchenLogoutAll)
				r.With(rateLimit("kitchen-action", 60, 20)).Post("/shipments/{id}/ready", s.kitchenShipmentReadyV2)
				r.With(rateLimit("kitchen-action", 60, 20)).Put("/shipments/{id}/pack", s.kitchenShipmentPack)
				r.With(rateLimit("kitchen-action", 60, 20)).Post("/shipments/{id}/production", s.kitchenShipmentProduction)
				r.With(rateLimit("kitchen-action", 30, 10)).Post("/shipments/{id}/issue", s.kitchenShipmentIssue)
				r.Get("/products", s.kitchenProducts)
				r.With(rateLimit("kitchen-submit", 30, 10)).Post("/products", s.kitchenSubmitNew)
				r.Get("/products/{id}", s.kitchenProduct)
				r.With(rateLimit("kitchen-submit", 30, 10)).Put("/products/{id}", s.kitchenSubmitChange)
				r.Get("/products/activity", s.kitchenProductActivity)
				r.With(rateLimit("kitchen-action", 120, 30)).Patch("/products/{id}/stock", s.kitchenProductStockV2)
				r.With(rateLimit("kitchen-action", 60, 20)).Patch("/products/{id}/preorder", s.kitchenProductPreorder)
				r.With(rateLimit("kitchen-action", 60, 20)).Patch("/products/{id}/visible", s.kitchenProductVisible)
				r.Get("/submissions/{id}", s.kitchenSubmission)
				r.With(rateLimit("kitchen-submit", 30, 10)).Put("/submissions/{id}", s.kitchenSubmitNew)
				r.Delete("/submissions/{id}", s.kitchenCancelSubmission)
				r.With(rateLimit("kitchen-upload", 60, 20)).Post("/uploads/presign", s.kitchenPresign)
				r.Post("/uploads/confirm", s.kitchenConfirm)
				r.Get("/finance", s.kitchenFinance)
				r.Get("/finance/ledger.csv", s.kitchenLedgerCSV)
				r.With(rateLimit("kitchen-payout", 10, 3)).Post("/payout-requests", s.kitchenRequestPayout)
				r.Get("/payout-requests/{id}/proof", s.kitchenPayoutProof)
				r.Get("/complaints", s.kitchenComplaints)
				r.Get("/complaints/{id}", s.kitchenComplaint)
				r.With(rateLimit("kitchen-submit", 30, 10)).Post("/complaints/{id}/response", s.kitchenRespondComplaint)
			})
		})

		// Admin
		r.Route("/admin", func(r chi.Router) {
			r.With(rateLimit("admin-login", 10, 5)).Post("/auth/login", s.adminLogin)
			r.With(rateLimit("admin-forgot", 3, 3)).Post("/auth/forgot", s.adminForgot)
			r.Post("/auth/logout", s.adminLogout)
			r.With(rateLimit("admin-refresh", 30, 10)).Post("/auth/refresh", s.adminRefresh)
			r.With(rateLimit("admin-reset", 5, 5)).Post("/auth/reset", s.adminResetPassword)
			r.Group(func(r chi.Router) {
				r.Use(s.requireAdmin)
				r.Get("/me", s.adminMe)
				r.Get("/badges", s.adminBadges)
				r.With(requirePerm(domain.PermDashboard)).Get("/dashboard", s.adminDashboard)
				r.Post("/wa-logs", s.adminWaLog)

				// Verifikasi pembayaran
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermVerifyPayment))
					r.Get("/payment-proofs", s.adminListProofs)
					r.Get("/verifications/{no}", s.adminProofDetail)
					r.Post("/payment-proofs/{id}/accept", s.adminAcceptProof)
					r.Post("/payment-proofs/{id}/undo", s.adminUndoAccept)
					r.Post("/payment-proofs/{id}/reject", s.adminRejectProof)
				})

				// Pesanan & pengiriman
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermShipments))
					r.Get("/orders", s.adminOrders)
					r.Get("/orders/{no}", s.adminOrderDetail)
					r.Patch("/orders/{no}/shipments/{n}", s.adminUpdateShipment)
					r.Post("/orders/{no}/notes", s.adminAddNote)
					r.Post("/shipments/{id}/issue/resolve", s.adminResolveShipmentIssue)
					r.Put("/shipments/{id}/kitchen-note", s.adminShipmentKitchenNote)
				})
				r.With(requirePerm(domain.PermCancelRefund)).Post("/orders/{no}/cancel", s.adminCancelOrder)

				// Komplain & refund
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermComplaints))
					r.Get("/complaints", s.adminComplaints)
					r.Get("/complaints/{no}", s.adminComplaintDetail)
					r.Post("/complaints/{no}/decide", s.adminDecideComplaint)
					r.Post("/complaints/{no}/close", s.adminCloseComplaint)
					r.Post("/complaints/{no}/reopen", s.adminReopenComplaint)
					r.Post("/complaints/{no}/kitchen-request", s.adminRequestChronology)
				})
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermCancelRefund))
					r.Get("/refunds/{id}", s.adminRefundDetail)
					r.Post("/refunds/{id}/transfer", s.adminTransferRefund)
				})

				// Produk (Pemilik & Admin katalog)
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermProducts))
					r.Get("/products", s.adminProducts)
					r.Get("/products/{id}", s.adminProduct)
					r.Post("/products", s.adminSaveProduct)
					r.Put("/products/{id}", s.adminSaveProduct)
					r.Patch("/products/{id}/visible", s.adminProductVisible)
					r.Get("/categories", s.adminCategories)
					r.Post("/categories", s.adminCreateCategory)
					r.Put("/categories/order", s.adminOrderCategories)
					r.Put("/categories/{id}", s.adminUpdateCategory)
					r.Delete("/categories/{id}", s.adminDeleteCategory)
					r.Get("/product-submissions", s.adminSubmissions)
					r.Get("/product-submissions/{id}", s.adminSubmission)
					r.Post("/product-submissions/{id}/approve", s.adminApproveSubmission)
					r.Post("/product-submissions/{id}/reject", s.adminRejectSubmission)
				})
				// Dapur mitra & pengajuan
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermKitchens))
					r.Get("/kitchens", s.adminKitchens)
					r.Post("/kitchens", s.adminCreateKitchen)
					r.Get("/kitchens/{id}", s.adminKitchen)
					r.Put("/kitchens/{id}", s.adminUpdateKitchen)
					r.Put("/kitchens/{id}/cover", s.adminKitchenCover)
					r.Get("/kitchens/{id}/members", s.adminKitchenMembers)
					r.With(rateLimit("kitchen-member", 20, 5)).Post("/kitchens/{id}/members", s.adminCreateKitchenMember)
					r.With(rateLimit("kitchen-member", 20, 5)).Post("/kitchens/{id}/members/{mid}/invite", s.adminReinviteKitchenMember)
					r.Post("/kitchens/{id}/profile/approve", s.adminApproveKitchenProfile)
					r.Post("/kitchens/{id}/profile/reject", s.adminRejectKitchenProfile)
					r.Patch("/kitchens/{id}/members/{mid}", s.adminPatchKitchenMember)
					r.Get("/kitchen-applications/{id}", s.adminApplication)
					r.Patch("/kitchen-applications/{id}", s.adminUpdateApplication)
					r.Post("/kitchen-applications/{id}/reject", s.adminRejectApplication)
				})
				// Rekening & aturan pembayaran (Pemilik)
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermBankSettings))
					r.Get("/auto-notify", s.adminAutoNotify)
					r.Put("/auto-notify", s.adminSaveAutoNotify)
					r.With(rateLimit("wa-cmd", 10, 5)).Post("/auto-notify/wa/pair", s.adminWAPair)
					r.With(rateLimit("wa-cmd", 10, 5)).Post("/auto-notify/wa/logout", s.adminWALogout)
					r.With(rateLimit("notify-test", 5, 3)).Post("/auto-notify/test", s.adminAutoNotifyTest)
					r.Get("/payment-settings", s.adminPaymentSettings)
					r.Put("/payment-settings", s.adminSavePaymentSettings)
					r.Post("/bank-accounts", s.adminSaveBank)
					r.Put("/bank-accounts/{id}", s.adminSaveBank)
				})
				// Ongkir, area, jadwal, permintaan produk (Pemilik)
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermShippingConfig))
					r.Get("/shipping", s.adminShipping)
					r.Put("/shipping/rates", s.adminSaveRate)
					r.Put("/shipping/rules", s.adminSaveShippingRules)
					r.Post("/cities", s.adminSaveCity)
					r.Patch("/cities/{id}", s.adminSaveCity)
					r.Put("/pickup-schedules", s.adminSaveSchedule)
					r.Post("/holidays", s.adminCreateHoliday)
					r.Delete("/holidays/{id}", s.adminDeleteHoliday)
					r.Post("/product-requests/status", s.adminProductRequestStatus)
				})

				// Laporan (semua peran), CSV (Pemilik & operasional)
				r.With(requirePerm(domain.PermDashboard)).Get("/reports", s.adminReports)
				r.With(requirePerm(domain.PermExportCSV)).Get("/reports/export.csv", s.adminReportsCSV)
				// Pencairan dapur (Pemilik)
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermPayouts))
					r.Get("/payouts", s.adminPayouts)
					r.Get("/payouts/orders", s.adminPayoutOrders)
					r.Get("/payouts/export.csv", s.adminPayoutsCSV)
					// Pencairan lewat pengajuan dapur (docs/flow.md §7). Periode mingguan lama hanya riwayat.
					r.Get("/payout-requests", s.adminPayoutRequests)
					r.Post("/payout-requests/{id}/pay", s.adminPayPayoutRequest)
					r.Post("/payout-requests/{id}/reject", s.adminRejectPayoutRequest)
					r.Get("/payout-requests/{id}/proof", s.adminPayoutRequestProof)
				})
				// Akun admin (Pemilik)
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermAdminAccounts))
					r.Get("/admins", s.adminAccounts)
					r.With(rateLimit("admin-invite", 10, 5)).Post("/admins/invite", s.adminInvite)
					r.Patch("/admins/{id}", s.adminPatchAccount)
				})

				// Pembeli & ulasan
				r.Group(func(r chi.Router) {
					r.Use(requirePerm(domain.PermBuyersReviews))
					r.Get("/buyers", s.adminBuyers)
					r.Get("/buyers/{id}", s.adminBuyerDetail)
					r.Put("/buyers/{id}/note", s.adminBuyerNote)
					r.Post("/buyers/{id}/block", s.adminBlockBuyer)
					r.Get("/reviews", s.adminReviews)
					r.Post("/reviews/{id}/publish", s.adminPublishReview)
					r.Post("/reviews/{id}/hide", s.adminHideReview)
					r.Post("/reviews/{id}/reply", s.adminReplyReview)
				})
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
