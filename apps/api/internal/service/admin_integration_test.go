package service

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type fakeSignIn struct {
	password string
	authID   uuid.UUID
	calls    int
}

func (f *fakeSignIn) SignInPassword(_ context.Context, _, _, pw string) (auth.Session, error) {
	f.calls++
	if pw != f.password {
		return auth.Session{}, auth.ErrInvalidCredentials
	}
	return auth.Session{AccessToken: "at", RefreshToken: "rt", ExpiresIn: 900, User: auth.User{ID: f.authID.String()}}, nil
}

func newAdmin(t *testing.T, pool *pgxpool.Pool, role string) (uuid.UUID, string, uuid.UUID) {
	t.Helper()
	authID := uuid.New()
	email := fmt.Sprintf("tes%d@frosmart.test", rand.IntN(1e9))
	var id uuid.UUID
	if err := pool.QueryRow(context.Background(), `INSERT INTO admins (name, email, role, auth_user_id) VALUES ('Tes', $1, $2, $3) RETURNING id`,
		email, role, authID).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id, email, authID
}

func TestAdminLoginLockout(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	_, email, authID := newAdmin(t, pool, "ops")
	fake := &fakeSignIn{password: "benar-sekali", authID: authID}
	now := time.Now()
	svc := &AdminAuth{Q: shop.Q, Auth: fake, MaxAttempts: 5, LockFor: 15 * time.Minute, Now: func() time.Time { return now }}

	for i := 1; i <= 4; i++ {
		_, err := svc.Login(ctx, email, "salah", nil, "tes")
		var le *AdminLoginError
		if !errors.As(err, &le) || le.Code != "invalid" || le.Remaining != 5-i {
			t.Fatalf("percobaan %d: %+v", i, err)
		}
	}
	_, err := svc.Login(ctx, email, "salah", nil, "tes")
	var le *AdminLoginError
	if !errors.As(err, &le) || le.Code != "locked" || !le.LockedUntil.Equal(now.Add(15*time.Minute)) {
		t.Fatalf("percobaan ke-5 harus mengunci: %+v", err)
	}
	// Sandi benar pun ditolak selama terkunci, dan pemeriksa sandi tidak dipanggil.
	calls := fake.calls
	if _, err := svc.Login(ctx, email, "benar-sekali", nil, "tes"); !errors.As(err, &le) || le.Code != "locked" || fake.calls != calls {
		t.Fatalf("saat terkunci: %+v (calls %d→%d)", err, calls, fake.calls)
	}
	// Setelah 15 menit: hitungan dari nol, login berhasil, sesi dibuat.
	now = now.Add(16 * time.Minute)
	if _, err := svc.Login(ctx, email, "salah", nil, "tes"); !errors.As(err, &le) || le.Remaining != 4 {
		t.Fatalf("hitungan harus mulai dari nol: %+v", err)
	}
	res, err := svc.Login(ctx, email, "benar-sekali", nil, "tes")
	if err != nil || res.SID == uuid.Nil {
		t.Fatalf("login: %v", err)
	}
	a, _ := shop.Q.GetAdmin(ctx, res.Admin.ID)
	if a.FailedAttempts != 0 || a.LockedUntil != nil || a.LastLoginAt == nil {
		t.Fatalf("status admin setelah login: %+v", a)
	}
	// Email tak dikenal: pesan umum, tanpa sisa percobaan.
	if _, err := svc.Login(ctx, "tidak.ada@frosmart.test", "x", nil, "tes"); !errors.As(err, &le) || le.Remaining != 0 || le.Code != "invalid" {
		t.Fatalf("email tak dikenal: %+v", err)
	}
}

// orderWithProof: pesanan baru + bukti menunggu verifikasi.
func orderWithProof(t *testing.T, shop *Shop, pool *pgxpool.Pool) (string, uuid.UUID, uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	uid, aid := newBuyer(t, pool)
	if _, err := shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pDimsum, Qty: 1}, {ProductID: pSiomay, Qty: 1}}); err != nil {
		t.Fatal(err)
	}
	q, err := shop.Quote(ctx, uid, aid)
	if err != nil {
		t.Fatal(err)
	}
	res, err := shop.CreateOrder(ctx, uid, aid, q.Total, "")
	if err != nil {
		t.Fatal(err)
	}
	rec, _ := shop.Q.CreateUpload(ctx, store.CreateUploadParams{Bucket: "b", ObjectKey: uuid.NewString() + ".jpg", Purpose: "payment_proof", Mime: "image/jpeg", SizeBytes: 10, OwnerType: "user", OwnerID: &uid, IsPrivate: true})
	_, _ = shop.Q.ConfirmUpload(ctx, store.ConfirmUploadParams{ID: rec.ID, SizeBytes: 10})
	pay, _ := shop.Payment(ctx, uid, res.OrderNo)
	if err := shop.SubmitProof(ctx, uid, res.OrderNo, ProofIn{UploadID: rec.ID, SenderBank: "BCA", SenderName: "Tes", Amount: pay.TotalTransfer}); err != nil {
		t.Fatal(err)
	}
	pid, err := shop.Q.LatestProofIDForOrder(ctx, res.OrderNo)
	if err != nil {
		t.Fatal(err)
	}
	return res.OrderNo, pid, uid
}

func TestVerifyAcceptUndoReject(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	adminID, _, _ := newAdmin(t, pool, "ops")
	other, _, _ := newAdmin(t, pool, "ops")
	v := &Verify{Shop: shop, WebOrigin: "https://frosmart.test"}

	no, pid, uid := orderWithProof(t, shop, pool)
	if _, err := v.Accept(ctx, adminID, pid, false, nil); code(err) != "mutation_unchecked" {
		t.Fatalf("tanpa centang mutasi: %v", err)
	}
	res, err := v.Accept(ctx, adminID, pid, true, nil)
	if err != nil {
		t.Fatal(err)
	}
	if res.KitchenCount != 2 || res.Wa.TemplateKey != "pembayaran_diterima" || res.Wa.Text == "" {
		t.Fatalf("hasil terima: %+v", res)
	}
	pay, _ := shop.Payment(ctx, uid, no)
	if pay.Display.Key != "diterima" {
		t.Fatalf("status setelah terima: %s", pay.Display.Key)
	}
	// Admin lain menerima/menolak bersamaan → 409.
	if _, err := v.Reject(ctx, other, pid, "Lainnya", "x", nil); code(err) != "already_processed" {
		t.Fatalf("sudah diproses: %v", err)
	}
	// Batalkan hanya oleh admin yang sama.
	if err := v.UndoAccept(ctx, other, pid, nil); code(err) != "undo_expired" {
		t.Fatalf("undo admin lain: %v", err)
	}
	var notif int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE user_id = $1 AND title = 'Pembayaran diterima'`, uid).Scan(&notif)
	if notif != 1 {
		t.Fatalf("notifikasi diterima: %d", notif)
	}
	if err := v.UndoAccept(ctx, adminID, pid, nil); err != nil {
		t.Fatal(err)
	}
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE user_id = $1 AND title = 'Pembayaran diterima'`, uid).Scan(&notif)
	if pay, _ = shop.Payment(ctx, uid, no); pay.Display.Key != "verifikasi" || notif != 0 {
		t.Fatalf("setelah batal: %s, notif %d", pay.Display.Key, notif)
	}

	// Tolak: alasan wajib, status jadi bukti_ditolak, batas waktu tetap.
	if _, err := v.Reject(ctx, adminID, pid, "", "", nil); code(err) != "reason_required" {
		t.Fatalf("alasan wajib: %v", err)
	}
	before := pay.PayDeadline
	rj, err := v.Reject(ctx, adminID, pid, "Nominal kurang dari tagihan", "Kurang Rp137.", nil)
	if err != nil {
		t.Fatal(err)
	}
	pay, _ = shop.Payment(ctx, uid, no)
	if pay.Display.Key != "ditolak" || !pay.PayDeadline.Equal(before) || pay.Proof == nil || pay.Proof.RejectNote != "Kurang Rp137." {
		t.Fatalf("setelah tolak: %+v", pay)
	}
	if rj.Wa.TemplateKey != "bukti_ditolak" {
		t.Fatalf("wa tolak: %+v", rj.Wa)
	}
	var logs int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM admin_activity_log WHERE entity_id = $1 AND action LIKE 'payment.%'`, no).Scan(&logs)
	if logs != 3 {
		t.Fatalf("log aktivitas: %d", logs)
	}
}
