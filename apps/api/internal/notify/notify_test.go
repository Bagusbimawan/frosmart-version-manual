package notify

import (
	"context"
	"fmt"
	"math/rand/v2"
	"net/mail"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/db"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestMessages(t *testing.T) {
	m := Message{Kind: "pengiriman", Title: "Kiriman 1 sedang diantar", Body: "FRS-1 · Kurir Budi menuju alamatmu.", Link: "/pesanan/FRS-1", OrderNo: "FRS-1", BuyerName: "Rina Wulandari"}
	wa := m.WAText("https://frosmart.test/", "6283879357540", false)
	for _, want := range []string{"Halo Rina,", "*Kiriman 1 sedang diantar*", "https://frosmart.test/pesanan/FRS-1", "0838-7935-7540"} {
		if !strings.Contains(wa, want) {
			t.Errorf("WA tanpa %q:\n%s", want, wa)
		}
	}
	if own := m.WAText("https://frosmart.test", "6283879357540", true); strings.Contains(own, "0838") || !strings.Contains(own, "Balas pesan ini") {
		t.Errorf("pengirim = nomor resmi: %s", own)
	}
	if got := m.EmailSubject(); got != "Kiriman 1 sedang diantar · FRS-1" {
		t.Errorf("subjek %q", got)
	}
	h := Message{Title: "A <b>", Body: "x & y"}.EmailHTML("https://f.test", "6283879357540")
	if strings.Contains(h, "<b>") || !strings.Contains(h, "x &amp; y") {
		t.Error("HTML email tidak di-escape")
	}
}

func TestPrefs(t *testing.T) {
	off := ParsePrefs([]byte(`{"whatsapp":false,"email":false}`))
	if !off.WantsWA("pembayaran") || !off.WantsWA("pengiriman") || off.WantsWA("pesanan") || off.WantsEmail() {
		t.Errorf("prefs mati: %+v", off)
	}
	def := ParsePrefs([]byte(`{}`))
	if !def.WantsWA("pesanan") || !def.WantsEmail() {
		t.Error("bawaan seharusnya aktif")
	}
}

func TestBuildMIME(t *testing.T) {
	from, _ := mail.ParseAddress("Frosmart <noreply@frosmart.test>")
	to, _ := mail.ParseAddress("rina@frosmart.test")
	b, err := buildMIME(from, to, "Pembayaran diterima · FRS-1", "teks", "<p>html</p>")
	if err != nil {
		t.Fatal(err)
	}
	msg, err := mail.ReadMessage(strings.NewReader(string(b)))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(msg.Header.Get("Content-Type"), "multipart/alternative") || msg.Header.Get("Auto-Submitted") != "auto-generated" {
		t.Errorf("header: %v", msg.Header)
	}
	if _, err := buildMIME(from, to, "a\r\nBcc: x@y", "t", "h"); err == nil {
		t.Error("subjek dengan baris baru harus ditolak (header injection)")
	}
}

/* ---------- Integrasi: trigger antrean → dispatcher ---------- */

type fakeMail struct{ sent []string }

func (f *fakeMail) Configured() bool { return true }
func (f *fakeMail) Send(_ context.Context, to, subject, _, _ string) error {
	f.sent = append(f.sent, to+"|"+subject)
	return nil
}

type fakeWA struct {
	ready bool
	sent  []string
	err   error
}

func (f *fakeWA) Ready() bool      { return f.ready }
func (f *fakeWA) OwnPhone() string { return "6281111111111" }
func (f *fakeWA) Send(_ context.Context, p, text string) error {
	if f.err != nil {
		return f.err
	}
	f.sent = append(f.sent, p+"|"+text)
	return nil
}

func setup(t *testing.T) (*pgxpool.Pool, *store.Queries) {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL belum diatur")
	}
	if err := db.Migrate(url); err != nil {
		t.Fatal(err)
	}
	pool, err := db.Connect(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	// Antrean lain (dari tes paket lain) jangan ikut diproses.
	if _, err := pool.Exec(context.Background(), `UPDATE notification_deliveries SET status = 'dilewati' WHERE status = 'antre'`); err != nil {
		t.Fatal(err)
	}
	return pool, store.New(pool)
}

func newUser(t *testing.T, pool *pgxpool.Pool, email *string, prefs string) (uuid.UUID, string) {
	t.Helper()
	var id uuid.UUID
	phone := fmt.Sprintf("62877%08d", rand.IntN(1e8))
	if err := pool.QueryRow(context.Background(), `INSERT INTO users (name, phone, email, notif_prefs) VALUES ('Rina Tes', $1, $2, $3) RETURNING id`, phone, email, prefs).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id, phone
}

// mine: hanya kiriman ke pengguna tes ini (paket tes lain bisa berjalan paralel di DB yang sama).
func mine(sent []string, ids ...string) (n int, first string) {
	for _, x := range sent {
		for _, id := range ids {
			if strings.HasPrefix(x, id+"|") {
				if n == 0 {
					first = x
				}
				n++
			}
		}
	}
	return
}

func notifyUser(t *testing.T, q *store.Queries, uid uuid.UUID, kind, title string) {
	t.Helper()
	link := "/pesanan/FRS-TES"
	if err := q.AddNotification(context.Background(), store.AddNotificationParams{UserID: uid, Kind: kind, Title: title, Body: "FRS-TES · isi", Link: &link}); err != nil {
		t.Fatal(err)
	}
}

func statuses(t *testing.T, pool *pgxpool.Pool, uid uuid.UUID) map[string]string {
	t.Helper()
	rows, err := pool.Query(context.Background(), `SELECT n.title || '/' || d.channel, d.status || ':' || coalesce(d.error, '')
		FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.user_id = $1`, uid)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var k, v string
		_ = rows.Scan(&k, &v)
		out[k] = v
	}
	return out
}

// drain: proses sampai antrean kosong (batch bisa terisi antrean dari tes paralel).
func drain(t *testing.T, d *Dispatcher) {
	t.Helper()
	for range 50 {
		n, err := d.RunOnce(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		if n == 0 {
			return
		}
	}
}

func setSettings(t *testing.T, pool *pgxpool.Pool, email, wa bool) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), `UPDATE settings SET value = jsonb_build_object('email', $1::bool, 'wa', $2::bool) WHERE key = 'auto_notify'`, email, wa); err != nil {
		t.Fatal(err)
	}
}

func TestDispatcher(t *testing.T) {
	pool, q := setup(t)
	ctx := context.Background()
	t.Cleanup(func() { setSettings(t, pool, false, false) })

	em := fmt.Sprintf("rina%d@frosmart.test", rand.IntN(1e9))
	uid, phone1 := newUser(t, pool, &em, `{"in_app":true,"whatsapp":false,"email":true}`)
	noMail, phone2 := newUser(t, pool, nil, `{}`)

	// Saklar mati → semua dilewati.
	setSettings(t, pool, false, false)
	notifyUser(t, q, uid, "pembayaran", "Mati")
	mail, wa := &fakeMail{}, &fakeWA{ready: true}
	d := &Dispatcher{Q: q, Mailer: mail, WA: wa, WebOrigin: "https://frosmart.test", OfficialWA: "6283879357540"}
	drain(t, d)
	if s := statuses(t, pool, uid); !strings.HasPrefix(s["Mati/email"], "dilewati") || !strings.HasPrefix(s["Mati/wa"], "dilewati") {
		t.Fatalf("saklar mati: %v", s)
	}

	// Nyala: pembayaran → email + WA (WA tetap dikirim walau saklar WA pembeli mati);
	// "pesanan" → WA dilewati karena preferensi; pembeli tanpa email → email dilewati.
	setSettings(t, pool, true, true)
	notifyUser(t, q, uid, "pembayaran", "Pembayaran diterima")
	notifyUser(t, q, uid, "pesanan", "Pesanan selesai")
	notifyUser(t, q, noMail, "pengiriman", "Kiriman 1 sedang diantar")
	notifyUser(t, q, uid, "promo", "Promo") // promo tidak masuk antrean
	drain(t, d)
	s := statuses(t, pool, uid)
	if !strings.HasPrefix(s["Pembayaran diterima/email"], "terkirim") || !strings.HasPrefix(s["Pembayaran diterima/wa"], "terkirim") {
		t.Errorf("pembayaran: %v", s)
	}
	if !strings.HasPrefix(s["Pesanan selesai/email"], "terkirim") || s["Pesanan selesai/wa"] != "dilewati:Pembeli mematikan WhatsApp" {
		t.Errorf("pesanan: %v", s)
	}
	if _, ok := s["Promo/email"]; ok {
		t.Error("promo tidak boleh masuk antrean")
	}
	s2 := statuses(t, pool, noMail)
	if s2["Kiriman 1 sedang diantar/email"] != "dilewati:Pembeli tidak punya email" || !strings.HasPrefix(s2["Kiriman 1 sedang diantar/wa"], "terkirim") {
		t.Errorf("tanpa email: %v", s2)
	}
	nm, _ := mine(mail.sent, em)
	nw, _ := mine(wa.sent, phone1, phone2)
	_, firstWA := mine(wa.sent, phone1)
	if nm != 2 || nw != 2 || !strings.Contains(firstWA, "*Pembayaran diterima*") {
		t.Errorf("terkirim: mail=%v wa=%v", mail.sent, wa.sent)
	}

	// WA belum tersambung → tetap antre (dicoba lagi), tidak gagal.
	wa.ready = false
	notifyUser(t, q, noMail, "pengiriman", "Kiriman 2 sudah sampai")
	drain(t, d)
	if v := statuses(t, pool, noMail)["Kiriman 2 sudah sampai/wa"]; v != "antre:Menunggu WhatsApp terhubung" {
		t.Errorf("WA belum siap: %q", v)
	}
	// Antrean basi (> 6 jam) → gagal, supaya pembeli tidak menerima kabar lama.
	d.Now = func() time.Time { return time.Now().Add(7 * time.Hour) }
	if _, err := pool.Exec(ctx, `UPDATE notification_deliveries SET next_at = now() WHERE status = 'antre'`); err != nil {
		t.Fatal(err)
	}
	drain(t, d)
	if v := statuses(t, pool, noMail)["Kiriman 2 sudah sampai/wa"]; !strings.HasPrefix(v, "gagal") {
		t.Errorf("basi: %q", v)
	}

	// Nomor tidak terdaftar di WhatsApp → gagal permanen.
	d.Now = nil
	wa.ready, wa.err = true, ErrNotOnWhatsApp
	notifyUser(t, q, noMail, "pembayaran", "Bukti transfer perlu diganti")
	drain(t, d)
	if v := statuses(t, pool, noMail)["Bukti transfer perlu diganti/wa"]; v != "gagal:Nomor pembeli tidak terdaftar di WhatsApp" {
		t.Errorf("bukan WA: %q", v)
	}
}
