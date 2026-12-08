-- Portal penjual (dapur mitra): akun login dapur, pengajuan produk yang menunggu persetujuan admin,
-- dan tanda "siap dijemput" dari dapur per kiriman.

-- Akun penjual. Identitas login di auth_accounts (nomor WA/email + sandi), ditautkan ke satu dapur.
-- Dibuat admin dengan sandi sementara (dikirim lewat WA); wajib ganti sandi saat login pertama.
CREATE TABLE kitchen_members (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kitchen_id           uuid        NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
    auth_user_id         uuid        NOT NULL UNIQUE REFERENCES auth_accounts(id) ON DELETE CASCADE,
    name                 text        NOT NULL,
    phone                text        NOT NULL,
    email                citext,
    status               text        NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','nonaktif')),
    must_change_password boolean     NOT NULL DEFAULT true,
    failed_attempts      int         NOT NULL DEFAULT 0,
    locked_until         timestamptz,
    last_login_at        timestamptz,
    created_by           uuid        REFERENCES admins(id),
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kitchen_members_kitchen_idx ON kitchen_members (kitchen_id);

-- Pengajuan produk dari dapur. Produk tayang TIDAK berubah sampai admin menyetujui.
-- product_id NULL = produk baru. payload = isian form produk lengkap (termasuk upload foto).
CREATE TABLE product_submissions (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kitchen_id    uuid        NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
    product_id    uuid        REFERENCES products(id) ON DELETE CASCADE,
    base_version  int,
    payload       jsonb       NOT NULL,
    status        text        NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','disetujui','ditolak','dibatalkan')),
    reject_reason text,
    submitted_by  uuid        NOT NULL REFERENCES kitchen_members(id),
    reviewed_by   uuid        REFERENCES admins(id),
    reviewed_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_submissions_status_idx ON product_submissions (status, created_at);
CREATE INDEX product_submissions_kitchen_idx ON product_submissions (kitchen_id, created_at DESC);
-- Satu pengajuan menunggu per produk.
CREATE UNIQUE INDEX product_submissions_pending_uniq ON product_submissions (product_id) WHERE status = 'menunggu' AND product_id IS NOT NULL;

-- Dapur menandai pesanan sudah dikemas & siap dijemput kurir.
ALTER TABLE shipments ADD COLUMN kitchen_ready_at timestamptz;

-- Foto produk boleh diunggah akun penjual.
ALTER TABLE uploads DROP CONSTRAINT uploads_owner_type_check;
ALTER TABLE uploads ADD CONSTRAINT uploads_owner_type_check CHECK (owner_type IN ('user','admin','system','kitchen'));

ALTER TABLE kitchen_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_submissions ENABLE ROW LEVEL SECURITY;
