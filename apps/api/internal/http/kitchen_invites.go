package httpapi

// Akun penjual lewat tautan undangan (docs/flow.md §8a, keputusan pemilik 9 Des 2026):
// admin membuat akun → tautan sekali pakai (/penjual/aktivasi/<token>) dikirim lewat WA →
// dapur membuat kata sandi + menyetujui perjanjian → langsung masuk. Lupa sandi: tautan atur ulang.

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	inviteTTLActivation = 7 * 24 * time.Hour
	inviteTTLReset      = 24 * time.Hour
)

func newInviteToken() (raw, hash string) {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	raw = base64.RawURLEncoding.EncodeToString(b)
	return raw, hashInviteToken(raw)
}

func hashInviteToken(raw string) string {
	h := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(h[:])
}

type inviteOut struct {
	URL       string    `json:"invite_url"`
	ExpiresAt time.Time `json:"expires_at"`
	Purpose   string    `json:"purpose"`
	WAText    string    `json:"wa_text"`
	Phone     string    `json:"phone"`
}

// issueInvite mencabut tautan lama anggota ini lalu membuat tautan baru.
func (s *Server) issueInvite(ctx context.Context, q *store.Queries, m store.KitchenMember, kitchenName, purpose string, adminID *uuid.UUID) (inviteOut, error) {
	if err := q.RevokeMemberInvites(ctx, m.ID); err != nil {
		return inviteOut{}, err
	}
	ttl := inviteTTLActivation
	if purpose == "reset" {
		ttl = inviteTTLReset
	}
	raw, hash := newInviteToken()
	row, err := q.CreateKitchenInvite(ctx, store.CreateKitchenInviteParams{MemberID: m.ID, TokenHash: hash, Purpose: purpose, ExpiresAt: time.Now().Add(ttl), CreatedBy: adminID})
	if err != nil {
		return inviteOut{}, err
	}
	url := strings.TrimRight(s.cfg.WebOrigin, "/") + "/penjual/aktivasi/" + raw
	first := strings.Fields(m.Name)
	name := m.Name
	if len(first) > 0 {
		name = first[0]
	}
	text := "Halo " + name + ", akun portal penjual untuk " + kitchenName + " sudah disiapkan. Aktifkan dan buat kata sandi lewat tautan ini (berlaku sampai " +
		domain.DateTimeWIB(row.ExpiresAt) + "):\n" + url + "\n\nMasuk berikutnya di " + strings.TrimRight(s.cfg.WebOrigin, "/") + "/penjual/masuk dengan nomor WhatsApp ini. — Admin Frosmart"
	if purpose == "reset" {
		text = "Halo " + name + ", ini tautan untuk mengatur ulang kata sandi portal penjual " + kitchenName + " (berlaku sampai " +
			domain.DateTimeWIB(row.ExpiresAt) + "):\n" + url + "\n\nAbaikan kalau kamu tidak meminta. — Admin Frosmart"
	}
	return inviteOut{URL: url, ExpiresAt: row.ExpiresAt, Purpose: purpose, WAText: text, Phone: m.Phone}, nil
}

/* ---------- Admin ---------- */

// POST /admin/kitchens/{id}/members {name, phone, email} — buat akun penjual (status diundang) + tautan aktivasi.
// Kalau nomor/email sudah punya akun pembeli, akun itu ditautkan: aktivasi meminta sandi akun tersebut.
func (s *Server) adminCreateKitchenMember(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	kid, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	k, err := s.q.KitchenPortalInfo(ctx, kid)
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	var in struct {
		Name  string `json:"name"`
		Phone string `json:"phone"`
		Email string `json:"email"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fe := map[string]string{}
	name := strings.TrimSpace(in.Name)
	if n := utf8.RuneCountInString(name); n < 2 || n > 80 {
		fe["name"] = "Isi nama pemegang akun (2–80 huruf)."
	}
	phone, okP := domain.NormalizePhone(in.Phone)
	if !okP {
		fe["phone"] = "Nomor WhatsApp tidak valid."
	}
	var email *string
	if strings.TrimSpace(in.Email) != "" {
		if e, okE := domain.NormalizeEmail(in.Email); okE {
			email = &e
		} else {
			fe["email"] = "Format email tidak valid."
		}
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	a := adminOf(r)
	m, linked, inv, err := s.createMemberInvite(ctx, kid, k.Name, name, phone, email, &a.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "kitchen_member.invite", "kitchen", kid.String(), map[string]any{"member_id": m.ID, "name": name, "phone": phone, "linked_existing": linked})
	writeJSON(w, http.StatusCreated, map[string]any{"member": viewMember(m), "linked_existing": linked, "invite": inv})
}

// POST /admin/kitchens/{id}/members/{mid}/invite — buat ulang tautan: aktivasi (belum aktif) atau atur ulang sandi (sudah aktif).
func (s *Server) adminReinviteKitchenMember(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m, err := s.kitchenMemberParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if m.Status == "nonaktif" {
		writeErr(w, r, NewError(http.StatusConflict, "inactive", "Akun ini nonaktif. Aktifkan dulu sebelum mengirim tautan."))
		return
	}
	k, err := s.q.KitchenPortalInfo(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	purpose := "reset"
	if m.Status == "diundang" {
		purpose = "aktivasi"
	}
	if purpose == "reset" && m.LinkedAccount {
		writeErr(w, r, NewError(http.StatusConflict, "linked", "Akun ini memakai akun pembeli Frosmart. Atur ulang sandi lewat \"Lupa kata sandi\" di halaman masuk pembeli."))
		return
	}
	a := adminOf(r)
	var inv inviteOut
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		var err error
		inv, err = s.issueInvite(ctx, q, m, k.Name, purpose, &a.ID)
		return err
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "kitchen_member."+purpose, "kitchen", m.KitchenID.String(), map[string]any{"member_id": m.ID})
	ok(w, map[string]any{"invite": inv})
}

/* ---------- Publik: halaman aktivasi ---------- */

func (s *Server) inviteFromPath(r *http.Request) (store.GetKitchenInviteRow, error) {
	raw := chi.URLParam(r, "token")
	if len(raw) < 20 || len(raw) > 100 {
		return store.GetKitchenInviteRow{}, errInviteInvalid
	}
	inv, err := s.q.GetKitchenInvite(r.Context(), hashInviteToken(raw))
	if errors.Is(err, pgx.ErrNoRows) {
		return inv, errInviteInvalid
	} else if err != nil {
		return inv, err
	}
	switch {
	case inv.UsedAt != nil:
		return inv, NewError(http.StatusGone, "invite_used", "Tautan ini sudah dipakai. Masuk dengan nomor WhatsApp dan kata sandimu, atau minta tautan baru ke admin.")
	case time.Now().After(inv.ExpiresAt):
		return inv, NewError(http.StatusGone, "invite_expired", "Tautan ini sudah kedaluwarsa. Minta tautan baru ke admin Frosmart.")
	case inv.MemberStatus == "nonaktif":
		return inv, NewError(http.StatusForbidden, "inactive", "Akun penjual ini dinonaktifkan. Hubungi admin Frosmart.")
	}
	return inv, nil
}

var errInviteInvalid = NewError(http.StatusNotFound, "invite_invalid", "Tautan tidak dikenal. Pastikan tautan dari admin disalin lengkap.")

// GET /kitchen/invites/{token}
func (s *Server) kitchenInvite(w http.ResponseWriter, r *http.Request) {
	inv, err := s.inviteFromPath(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"purpose": inv.Purpose, "name": inv.Name, "kitchen_name": inv.KitchenName, "phone": domain.MaskPhone(inv.Phone),
		"expires_at": inv.ExpiresAt, "linked_account": inv.LinkedAccount && inv.Purpose == "aktivasi"})
}

// POST /kitchen/invites/{token}/accept {password, agree} — buat/atur ulang sandi, aktifkan akun, langsung masuk.
func (s *Server) kitchenAcceptInvite(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	inv, err := s.inviteFromPath(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in struct {
		Password string `json:"password"`
		Agree    bool   `json:"agree"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	activation := inv.Purpose == "aktivasi"
	if activation && !in.Agree {
		writeErr(w, r, Validation(map[string]string{"agree": "Centang dulu bahwa kamu sudah membaca perjanjian kerja sama."}))
		return
	}
	email, phone := "", inv.Phone
	if inv.LinkedAccount && activation {
		// Akun pembeli yang sudah ada: cukup buktikan sandinya (login nomor WA atau email), sandi tidak diganti.
		if _, err := s.idp.SignInPassword(ctx, "", inv.Phone, in.Password); err != nil {
			if inv.Email == nil {
				writeErr(w, r, Validation(map[string]string{"password": "Kata sandi akun Frosmart-mu salah."}))
				return
			}
			if _, err := s.idp.SignInPassword(ctx, *inv.Email, "", in.Password); err != nil {
				writeErr(w, r, Validation(map[string]string{"password": "Kata sandi akun Frosmart-mu salah."}))
				return
			}
			email, phone = *inv.Email, ""
		}
	} else {
		if n := utf8.RuneCountInString(in.Password); n < 8 || n > 72 {
			writeErr(w, r, Validation(map[string]string{"password": "Kata sandi 8–72 karakter."}))
			return
		}
		if err := s.idp.UpdatePassword(ctx, inv.AuthUserID.String(), in.Password); err != nil {
			writeErr(w, r, err)
			return
		}
		_ = s.idp.RevokeAll(ctx, inv.AuthUserID.String())
	}
	n, err := s.q.UseKitchenInvite(ctx, inv.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n == 0 {
		writeErr(w, r, NewError(http.StatusGone, "invite_used", "Tautan ini sudah dipakai. Masuk dengan nomor WhatsApp dan kata sandimu."))
		return
	}
	if err := s.q.ActivateKitchenMember(ctx, store.ActivateKitchenMemberParams{ID: inv.MemberID, Agreed: activation}); err != nil {
		writeErr(w, r, err)
		return
	}
	sess, err := s.idp.SignInPassword(ctx, email, phone, in.Password)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.q.SetKitchenMemberLogin(ctx, store.SetKitchenMemberLoginParams{ID: inv.MemberID, FailedAttempts: 0, LockedUntil: nil, Success: true})
	_ = s.q.SetKitchenMemberUA(ctx, store.SetKitchenMemberUAParams{ID: inv.MemberID, LastLoginUa: uaLabel(r.UserAgent())})
	s.setKitchenCookies(w, sess)
	ok(w, map[string]any{"ok": true})
}

// createMemberInvite: buat akun penjual berstatus "diundang" + tautan aktivasi. Kalau nomor/email sudah
// punya akun pembeli, akun itu ditautkan (aktivasi meminta sandi akun tersebut). Dipakai admin & CLI demo-seller.
func (s *Server) createMemberInvite(ctx context.Context, kid uuid.UUID, kitchenName, name, phone string, email *string, adminID *uuid.UUID) (store.KitchenMember, bool, inviteOut, error) {
	// Sandi acak yang tidak diketahui siapa pun: akun baru bisa dipakai setelah dapur membuat sandi lewat tautan.
	placeholder, _ := newInviteToken()
	linked := false
	au, err := s.idp.CreateUser(ctx, deref(email), phone, placeholder, map[string]any{"name": name, "kind": "kitchen_members"})
	if errors.Is(err, auth.ErrAlreadyRegistered) && au.ID != "" {
		authID := uuid.MustParse(au.ID)
		if _, aerr := s.q.GetAdminByAuthID(ctx, &authID); aerr == nil {
			return store.KitchenMember{}, false, inviteOut{}, Validation(map[string]string{"phone": "Nomor/email ini dipakai akun admin. Pakai nomor lain untuk akun penjual."})
		}
		if _, merr := s.q.GetKitchenMemberByAuthID(ctx, authID); merr == nil {
			return store.KitchenMember{}, false, inviteOut{}, Validation(map[string]string{"phone": "Nomor/email ini sudah terdaftar sebagai akun penjual."})
		}
		linked = true
	} else if err != nil {
		return store.KitchenMember{}, false, inviteOut{}, err
	}
	authID := uuid.MustParse(au.ID)
	var m store.KitchenMember
	var inv inviteOut
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		var err error
		m, err = q.CreateKitchenMember(ctx, store.CreateKitchenMemberParams{KitchenID: kid, AuthUserID: authID, Name: name, Phone: phone, Email: email,
			MustChangePassword: false, CreatedBy: adminID, Status: "diundang", LinkedAccount: linked})
		if err != nil {
			return err
		}
		inv, err = s.issueInvite(ctx, q, m, kitchenName, "aktivasi", adminID)
		return err
	})
	if err != nil && !linked {
		_ = s.idp.DeleteUser(context.WithoutCancel(ctx), au.ID)
	}
	return m, linked, inv, err
}

// DemoSellerResult: hasil perintah `frosmart demo-seller`.
type DemoSellerResult struct {
	KitchenName string
	InviteURL   string
	ExpiresAt   time.Time
	Linked      bool
	Existing    bool
}

// CreateDemoSeller membuat dapur uji "Dapur Demo Portal" berstatus NONAKTIF (tidak tampil ke pembeli) beserta akun
// penjual berstatus diundang, lalu mengembalikan tautan aktivasi. Kalau akun dengan nomor itu sudah ada di dapur demo
// dan belum aktif, dibuat tautan aktivasi baru. Tercatat di admin_activity_log (aktor: sistem/CLI).
func CreateDemoSeller(ctx context.Context, d Deps, name, rawPhone string) (DemoSellerResult, error) {
	s := New(d)
	phone, okP := domain.NormalizePhone(rawPhone)
	if !okP {
		return DemoSellerResult{}, errors.New("nomor WhatsApp tidak valid")
	}
	name = strings.TrimSpace(name)
	if n := utf8.RuneCountInString(name); n < 2 || n > 80 {
		return DemoSellerResult{}, errors.New("nama 2–80 huruf")
	}
	const slug, kname = "dapur-demo-portal", "Dapur Demo Portal"
	var kid uuid.UUID
	err := s.pool.QueryRow(ctx, `SELECT id FROM kitchens WHERE slug = $1`, slug).Scan(&kid)
	if errors.Is(err, pgx.ErrNoRows) {
		var cityID int64
		if err := s.pool.QueryRow(ctx, `SELECT id FROM cities WHERE active AND in_service_area ORDER BY id LIMIT 1`).Scan(&cityID); err != nil {
			return DemoSellerResult{}, fmt.Errorf("belum ada kota area layanan: %w", err)
		}
		if err := s.pool.QueryRow(ctx, `INSERT INTO kitchens (name, slug, pic_name, pic_phone, city_id, pickup_address, status, area, short_story, story)
			VALUES ($1, $2, $3, $4, $5, '[ALAMAT DAPUR DEMO, hanya untuk uji portal penjual]', 'nonaktif', '[AREA DEMO]', '', '') RETURNING id`,
			kname, slug, name, phone, cityID).Scan(&kid); err != nil {
			return DemoSellerResult{}, err
		}
	} else if err != nil {
		return DemoSellerResult{}, err
	} else if _, err := s.pool.Exec(ctx, `UPDATE kitchens SET status = 'nonaktif' WHERE id = $1`, kid); err != nil {
		return DemoSellerResult{}, err
	}
	res := DemoSellerResult{KitchenName: kname}
	var existing store.KitchenMember
	err = s.pool.QueryRow(ctx, `SELECT id FROM kitchen_members WHERE kitchen_id = $1 AND phone = $2`, kid, phone).Scan(&existing.ID)
	switch {
	case err == nil:
		m, err := s.q.GetKitchenMember(ctx, existing.ID)
		if err != nil {
			return res, err
		}
		if m.Status != "diundang" {
			return res, errors.New("akun penjual demo dengan nomor ini sudah aktif; masuk di /penjual/masuk (lupa sandi: buat tautan atur ulang dari admin)")
		}
		inv, err := s.issueInvite(ctx, s.q, m, kname, "aktivasi", nil)
		if err != nil {
			return res, err
		}
		res.InviteURL, res.ExpiresAt, res.Linked, res.Existing = inv.URL, inv.ExpiresAt, m.LinkedAccount, true
	case errors.Is(err, pgx.ErrNoRows):
		_, linked, inv, err := s.createMemberInvite(ctx, kid, kname, name, phone, nil, nil)
		if err != nil {
			return res, err
		}
		res.InviteURL, res.ExpiresAt, res.Linked = inv.URL, inv.ExpiresAt, linked
	default:
		return res, err
	}
	_, _ = s.pool.Exec(ctx, `INSERT INTO admin_activity_log (admin_id, action, entity, entity_id, after) VALUES (NULL, 'kitchen_member.demo_invite', 'kitchen', $1, jsonb_build_object('source', 'cli', 'phone', $2::text))`,
		kid.String(), phone)
	return res, nil
}
