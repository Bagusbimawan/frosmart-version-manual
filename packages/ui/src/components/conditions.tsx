"use client";

import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Button, Empty } from "./base";
import { Dialog } from "./interactive";

/** Pola 10 · Tidak punya akses (API mengembalikan 403). */
export function NoAccess({ roleLabel, what, back, title = "Halaman ini khusus Pemilik" }: {
  roleLabel: string; what: string; back?: ReactNode; title?: string;
}) {
  return (
    <Empty
      title={title}
      description={`Peranmu (${roleLabel}) tidak bisa ${what}. Minta akses ke Pemilik.`}
      action={back}
    />
  );
}

/** Pola 11 · Sesi berakhir (8 jam tidak aktif). */
export function SessionExpired({ open, onLogin }: { open: boolean; onLogin: () => void }) {
  return (
    <Dialog open={open} onClose={() => {}} dismissable={false} title="Sesi berakhir" footer={<Button onClick={onLogin}>Masuk lagi</Button>}>
      Kamu keluar otomatis setelah 8 jam tidak aktif. Isian yang belum disimpan tetap ada setelah masuk lagi.
    </Dialog>
  );
}

/** Pola 09 · Diubah admin lain (konflik edit). */
export function EditConflict({ who, since, onReload, onKeep }: { who: string; since: string; onReload: () => void; onKeep: () => void }) {
  return (
    <div className="space-y-3">
      <div role="alert" className="flex gap-3 rounded-xl bg-warn-soft p-4 text-sm text-warn">
        <span className="label-mono shrink-0 pt-0.5">Perhatian</span>
        <p><strong>Data ini sedang dibuka {who}</strong> (sejak {since}). Perubahanmu bisa menimpa isian {who}. Muat ulang untuk melihat versi terbaru.</p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={onReload}>Muat ulang</Button>
        <Button variant="outline" onClick={onKeep}>Tetap edit</Button>
      </div>
    </div>
  );
}

/** Pola 06 · Unggah foto gagal. */
export function UploadError({ fileName, reason, hint, onPickAgain }: { fileName: string; reason: string; hint?: string; onPickAgain: () => void }) {
  return (
    <div className="space-y-3">
      <div role="alert" className="flex gap-3 rounded-xl border border-danger/40 bg-white p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-danger-soft text-danger" aria-hidden><CircleAlert size={18} /></span>
        <div className="min-w-0 text-sm">
          <p className="truncate font-bold">{fileName}</p>
          <p className="text-danger">{reason}</p>
          {hint ? <p className="text-muted">{hint}</p> : null}
        </div>
      </div>
      <Button variant="outline" block onClick={onPickAgain}>Pilih foto lain</Button>
    </div>
  );
}
