package service

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"strings"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

// PasswordSignIn: Supabase Auth (atau tiruan di tes).
type PasswordSignIn interface {
	SignInPassword(ctx context.Context, email, phone, password string) (auth.Session, error)
}

// AdminAuth: login admin dengan kunci akun (5× salah → terkunci 15 menit).
type AdminAuth struct {
	Q           *store.Queries
	Auth        PasswordSignIn
	MaxAttempts int
	LockFor     time.Duration
	Now         func() time.Time
}

// AdminLoginError membawa info untuk layar Admin-Login--salah / --terkunci.
type AdminLoginError struct {
	Code        string // invalid | locked | inactive
	Remaining   int
	LockedUntil time.Time
}

func (e *AdminLoginError) Error() string {
	switch e.Code {
	case "locked":
		return fmt.Sprintf("Akun dikunci sementara. Coba lagi pukul %s.", e.LockedUntil.In(domain.WIB).Format("15.04"))
	case "inactive":
		return "Akun admin ini tidak aktif. Hubungi pemilik."
	}
	if e.Remaining > 0 {
		return fmt.Sprintf("Email atau kata sandi salah. Sisa %d kali percobaan sebelum akun dikunci %d menit.", e.Remaining, 15)
	}
	return "Email atau kata sandi salah."
}

type AdminLoginResult struct {
	Admin   store.Admin
	Session auth.Session
	SID     uuid.UUID
}

func (a *AdminAuth) now() time.Time {
	if a.Now != nil {
		return a.Now()
	}
	return time.Now()
}

func (a *AdminAuth) Login(ctx context.Context, email, password string, ip *netip.Addr, userAgent string) (AdminLoginResult, error) {
	e, okEmail := domain.NormalizeEmail(email)
	if !okEmail || password == "" {
		return AdminLoginResult{}, &AdminLoginError{Code: "invalid"}
	}
	adm, err := a.Q.GetAdminByEmail(ctx, e)
	if isNoRows(err) {
		// Jangan bocorkan apakah email terdaftar.
		return AdminLoginResult{}, &AdminLoginError{Code: "invalid"}
	} else if err != nil {
		return AdminLoginResult{}, err
	}
	now := a.now()
	if adm.LockedUntil != nil && adm.LockedUntil.After(now) {
		return AdminLoginResult{}, &AdminLoginError{Code: "locked", LockedUntil: *adm.LockedUntil}
	}
	if adm.Status != "aktif" && adm.Status != "diundang" {
		return AdminLoginResult{}, &AdminLoginError{Code: "inactive"}
	}
	attempts := int(adm.FailedAttempts)
	if adm.LockedUntil != nil { // kunci lama sudah lewat → hitung dari nol
		attempts = 0
	}

	sess, err := a.Auth.SignInPassword(ctx, string(adm.Email), "", password)
	wrongUser := err == nil && adm.AuthUserID != nil && sess.User.ID != adm.AuthUserID.String()
	if errors.Is(err, auth.ErrInvalidCredentials) || wrongUser {
		attempts++
		var lock *time.Time
		if attempts >= a.MaxAttempts {
			t := now.Add(a.LockFor)
			lock = &t
		}
		if err := a.Q.SetAdminLoginState(ctx, store.SetAdminLoginStateParams{ID: adm.ID, FailedAttempts: int32(attempts), LockedUntil: lock}); err != nil {
			return AdminLoginResult{}, err
		}
		_ = RecordActivity(ctx, a.Q, ActivityEntry{AdminID: adm.ID, Action: "auth.login_failed", Entity: "admin", EntityID: adm.ID.String(), IP: ip})
		if lock != nil {
			return AdminLoginResult{}, &AdminLoginError{Code: "locked", LockedUntil: *lock}
		}
		return AdminLoginResult{}, &AdminLoginError{Code: "invalid", Remaining: a.MaxAttempts - attempts}
	} else if err != nil {
		return AdminLoginResult{}, err
	}

	authID, err := uuid.Parse(sess.User.ID)
	if err != nil {
		return AdminLoginResult{}, err
	}
	if err := a.Q.MarkAdminLogin(ctx, store.MarkAdminLoginParams{ID: adm.ID, AuthUserID: &authID}); err != nil {
		return AdminLoginResult{}, err
	}
	// Admin undangan menjadi aktif saat pertama kali masuk.
	if err := a.Q.ActivateInvitedAdmin(ctx, adm.ID); err != nil {
		return AdminLoginResult{}, err
	}
	ua := strings.TrimSpace(userAgent)
	if len(ua) > 300 {
		ua = ua[:300]
	}
	sessRow, err := a.Q.CreateAdminSession(ctx, store.CreateAdminSessionParams{AdminID: adm.ID, Ip: ip, UserAgent: &ua})
	if err != nil {
		return AdminLoginResult{}, err
	}
	_ = RecordActivity(ctx, a.Q, ActivityEntry{AdminID: adm.ID, Action: "auth.login", Entity: "admin", EntityID: adm.ID.String(), IP: ip})
	return AdminLoginResult{Admin: adm, Session: sess, SID: sessRow.ID}, nil
}
