"use client";

import { api, ApiError } from "./api-client";

const MAX = 5 * 1024 * 1024;
const IMAGES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

export interface Uploaded { upload_id: string; previewUrl: string; name: string }

/** Presign (API admin) → PUT langsung ke storage → konfirmasi. Tipe & ukuran dicek di sini dan di API. */
export async function uploadAdmin(file: File, purpose: string, opts: { pdf?: boolean } = {}): Promise<Uploaded> {
  const types = opts.pdf ? [...IMAGES, "application/pdf"] : IMAGES;
  if (!types.includes(file.type)) throw new ApiError(422, "file_type", `Tipe file tidak didukung. Gunakan JPG/PNG${opts.pdf ? "/PDF" : ""}.`);
  if (file.size > MAX) throw new ApiError(422, "file_size", `File ${(file.size / 1048576).toFixed(0)} MB melebihi batas 5 MB`);
  const p = await api<{ upload_id: string; key: string; url: string; headers: Record<string, string> }>("/uploads/presign", {
    method: "POST", body: { purpose, mime: file.type, size: file.size },
  });
  let res: Response;
  try {
    res = await fetch(p.url, { method: "PUT", headers: p.headers, body: file });
  } catch {
    throw new ApiError(0, "network", "Koneksi terputus saat mengunggah. Coba lagi.");
  }
  if (!res.ok) throw new ApiError(res.status, "upload_failed", "Unggahan gagal. Coba lagi.");
  await api("/uploads/confirm", { method: "POST", body: { key: p.key } });
  return { upload_id: p.upload_id, previewUrl: URL.createObjectURL(file), name: file.name };
}

/** "−19,2" / "-19.2" → -19.2; kosong → null; tidak valid → NaN. */
export function parseTemp(s: string): number | null {
  const t = s.trim().replace("−", "-").replace(",", ".").replace(/\s/g, "");
  if (!t || t === "-" || t === "—") return null;
  return /^-?\d{1,2}(\.\d)?$/.test(t) ? Number(t) : NaN;
}

export const tempInput = (n: number | undefined | null) => (n == null ? "" : n.toFixed(1).replace(".", ",").replace("-", "−"));
