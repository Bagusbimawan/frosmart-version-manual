-- Portal penjual v2 (reference/screens/Penjual-*.jpg, keputusan pemilik 9 Des 2026):
-- terima pesanan & tutup sementara, pre-order, checklist kemas, kendala, pencairan lewat pengajuan dapur,
-- tanggapan komplain dari dapur, aktivasi akun lewat tautan undangan, notifikasi & riwayat aktivitas dapur.
-- Lihat docs/flow.md §7 dan §8a.

/* ---------- Dapur ---------- */
ALTER TABLE kitchens
    ADD COLUMN accepting_orders        boolean NOT NULL DEFAULT true,
    ADD COLUMN closed_from             date,
    ADD COLUMN closed_until            date,
    ADD COLUMN closed_reason           text    NOT NULL DEFAULT '',
    ADD COLUMN low_stock_threshold     int     NOT NULL DEFAULT 5 CHECK (low_stock_threshold BETWEEN 0 AND 1000),
    -- Notifikasi WhatsApp ke PIC dapur (ikut saklar WA otomatis di Pengaturan).
    ADD COLUMN notify_prefs            jsonb   NOT NULL DEFAULT '{"new_order":true,"low_stock":true,"payout_paid":true,"review":false}',
    -- Cerita & foto sampul yang diajukan dapur, tayang setelah dicek admin.
    ADD COLUMN pending_story           text,
    ADD COLUMN pending_cover_upload_id uuid REFERENCES uploads(id),
    ADD COLUMN profile_submitted_at    timestamptz,
    ADD COLUMN profile_reject_reason   text,
    -- Nomor PIRT/halal dapur (data kemitraan). Tidak di-hardcode: NULL = placeholder [NO. PIRT] / [NO. HALAL].
    ADD COLUMN pirt_no                 text,
    ADD COLUMN halal_no                text,
    ADD CONSTRAINT kitchens_closed_range CHECK (closed_from IS NULL OR closed_until IS NULL OR closed_until >= closed_from);

/* ---------- Produk: minimal pesan & pre-order ---------- */
ALTER TABLE products
    ADD COLUMN min_order              int      NOT NULL DEFAULT 1 CHECK (min_order >= 1),
    ADD COLUMN preorder_enabled       boolean  NOT NULL DEFAULT false,
    ADD COLUMN preorder_days          smallint NOT NULL DEFAULT 2 CHECK (preorder_days BETWEEN 1 AND 14),
    ADD COLUMN preorder_weekly_quota  int      CHECK (preorder_weekly_quota > 0), -- NULL = tanpa kuota
    ADD COLUMN preorder_max_per_order int      NOT NULL DEFAULT 10 CHECK (preorder_max_per_order > 0);

-- NULL = stok siap kirim; terisi = item pre-order dengan lama produksi (hari) saat checkout. Tidak mengurangi stok.
ALTER TABLE order_items ADD COLUMN preorder_days smallint CHECK (preorder_days BETWEEN 1 AND 14);

/* ---------- Kiriman: produksi pre-order, checklist kemas, kendala ---------- */
ALTER TABLE shipments
    ADD COLUMN production_status         text CHECK (production_status IN ('menunggu','diproduksi','selesai')), -- NULL = tanpa pre-order
    ADD COLUMN produce_by                date,          -- tanggal bayar + lama produksi terlama (diisi saat pembayaran diterima)
    ADD COLUMN pack_checklist            jsonb NOT NULL DEFAULT '{}',
    ADD COLUMN sealed_photo_upload_id    uuid REFERENCES uploads(id),
    ADD COLUMN pack_temp_c               numeric(4,1),
    ADD COLUMN kitchen_issue             text,
    ADD COLUMN kitchen_issue_at          timestamptz,
    ADD COLUMN kitchen_issue_resolved_at timestamptz,
    ADD COLUMN kitchen_note              text NOT NULL DEFAULT ''; -- catatan admin untuk dapur (tampil di Pesanan masuk)

/* ---------- Riwayat aktivitas dapur (stok, pre-order, persetujuan) ---------- */
CREATE TABLE kitchen_activity (
    id         bigserial PRIMARY KEY,
    kitchen_id uuid        NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
    product_id uuid        REFERENCES products(id) ON DELETE SET NULL,
    actor_type text        NOT NULL CHECK (actor_type IN ('dapur','admin','sistem')),
    actor_name text        NOT NULL DEFAULT '',
    message    text        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kitchen_activity_kitchen_idx ON kitchen_activity (kitchen_id, created_at DESC);

/* ---------- Kabar untuk dapur (in-app) + antrean WA ke PIC ---------- */
CREATE TABLE kitchen_notifications (
    id           bigserial PRIMARY KEY,
    kitchen_id   uuid        NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
    kind         text        NOT NULL CHECK (kind IN ('pesanan_baru','stok_menipis','pencairan','produk','komplain','ulasan','info')),
    title        text        NOT NULL,
    body         text        NOT NULL DEFAULT '',
    link         text,
    wa_status    text        NOT NULL DEFAULT 'dilewati' CHECK (wa_status IN ('antre','terkirim','gagal','dilewati')),
    wa_recipient text,
    wa_attempts  int         NOT NULL DEFAULT 0,
    wa_next_at   timestamptz NOT NULL DEFAULT now(),
    wa_error     text,
    wa_sent_at   timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kitchen_notifications_kitchen_idx ON kitchen_notifications (kitchen_id, created_at DESC);
CREATE INDEX kitchen_notifications_wa_idx ON kitchen_notifications (wa_next_at) WHERE wa_status = 'antre';

/* ---------- Pencairan lewat pengajuan dapur ---------- */
CREATE SEQUENCE payout_request_seq;
CREATE TABLE payout_requests (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    request_no      text        NOT NULL UNIQUE,
    kitchen_id      uuid        NOT NULL REFERENCES kitchens(id),
    amount          bigint      NOT NULL CHECK (amount > 0),
    status          text        NOT NULL DEFAULT 'diajukan' CHECK (status IN ('diajukan','dibayar','ditolak')),
    bank_snapshot   jsonb       NOT NULL DEFAULT '{}',
    requested_by    uuid        REFERENCES kitchen_members(id),
    requested_at    timestamptz NOT NULL DEFAULT now(),
    proof_upload_id uuid        REFERENCES uploads(id),
    paid_by         uuid        REFERENCES admins(id),
    paid_at         timestamptz,
    reject_reason   text,
    rejected_by     uuid        REFERENCES admins(id),
    rejected_at     timestamptz
);
CREATE UNIQUE INDEX payout_requests_one_active ON payout_requests (kitchen_id) WHERE status = 'diajukan';
CREATE INDEX payout_requests_kitchen_idx ON payout_requests (kitchen_id, requested_at DESC);

/* ---------- Komplain: kronologi dari dapur ---------- */
ALTER TABLE complaints
    ADD COLUMN kitchen_request            text,
    ADD COLUMN kitchen_requested_at       timestamptz,
    ADD COLUMN kitchen_requested_by       uuid REFERENCES admins(id),
    ADD COLUMN kitchen_due_at             timestamptz,
    ADD COLUMN kitchen_response           text,
    ADD COLUMN kitchen_response_photo_ids uuid[] NOT NULL DEFAULT '{}',
    ADD COLUMN kitchen_responded_at       timestamptz,
    ADD COLUMN kitchen_responded_by       uuid REFERENCES kitchen_members(id);

/* ---------- Akun penjual lewat tautan undangan ---------- */
ALTER TABLE kitchen_members DROP CONSTRAINT kitchen_members_status_check;
ALTER TABLE kitchen_members ADD CONSTRAINT kitchen_members_status_check CHECK (status IN ('diundang','aktif','nonaktif'));
ALTER TABLE kitchen_members ADD COLUMN agreed_at timestamptz;
-- true = nomor/email sudah punya akun pembeli; aktivasi meminta sandi akun itu (sandi tidak diganti).
ALTER TABLE kitchen_members ADD COLUMN linked_account boolean NOT NULL DEFAULT false;
ALTER TABLE kitchen_members ADD COLUMN last_login_ua text NOT NULL DEFAULT ''; -- mis. "Chrome Android" (Keamanan akun)

CREATE TABLE kitchen_invites (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id  uuid        NOT NULL REFERENCES kitchen_members(id) ON DELETE CASCADE,
    token_hash text        NOT NULL UNIQUE,
    purpose    text        NOT NULL CHECK (purpose IN ('aktivasi','reset')),
    expires_at timestamptz NOT NULL,
    used_at    timestamptz,
    created_by uuid        REFERENCES admins(id),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kitchen_invites_member_idx ON kitchen_invites (member_id, created_at DESC);

ALTER TABLE kitchen_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE payout_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_invites ENABLE ROW LEVEL SECURITY;
