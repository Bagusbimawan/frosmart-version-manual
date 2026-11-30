package notify

import "time"

// Kunci Redis bersama antara API (panel admin) dan worker (pemegang sesi WhatsApp).
const (
	RedisWAState = "frosmart:wa:state" // JSON WAState, TTL pendek = detak worker
	RedisWACmd   = "frosmart:wa:cmd"   // antrean perintah: pair | logout | test:<628…>
)

// Status sesi WhatsApp.
const (
	WANotLinked    = "belum_terhubung"
	WAWaitingScan  = "menunggu_scan"
	WAConnected    = "terhubung"
	WADisconnected = "terputus" // sesi ada, sedang menyambung ulang
	WAWorkerDown   = "worker_mati"
)

type WAState struct {
	Status    string     `json:"status"`
	Phone     string     `json:"phone,omitempty"` // 628… nomor yang tertaut
	QR        string     `json:"qr,omitempty"`    // isi kode QR (bukan gambar)
	QRExpires *time.Time `json:"qr_expires,omitempty"`
	Error     string     `json:"error,omitempty"`
	UpdatedAt time.Time  `json:"updated_at"`
}

// Settings: settings.auto_notify.
type Settings struct {
	Email bool `json:"email"`
	WA    bool `json:"wa"`
}
