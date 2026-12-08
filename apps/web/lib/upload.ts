"use client";

import { api, ApiError } from "./api-client";

const MAX = 5 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

export interface Uploaded { upload_id: string; key: string; previewUrl: string; name: string }

/** Presign → PUT langsung ke storage → konfirmasi. Ukuran & tipe dicek di sini dan di API. */
/** base: "" untuk akun pembeli, "/kitchen" untuk portal penjual. */
export async function uploadFile(file: File, purpose: string, opts: { pdf?: boolean; base?: string } = {}): Promise<Uploaded> {
  const base = opts.base ?? "";
  const types = opts.pdf ? [...TYPES, "application/pdf"] : TYPES;
  if (!types.includes(file.type)) throw new ApiError(422, "file_type", `${file.name}: tipe tidak didukung. Gunakan JPG/PNG${opts.pdf ? "/PDF" : ""}.`);
  if (file.size > MAX) throw new ApiError(422, "file_size", `${file.name}: file ${(file.size / 1048576).toFixed(0)} MB melebihi batas 5 MB.`);
  const p = await api<{ upload_id: string; key: string; url: string; headers: Record<string, string> }>(`${base}/uploads/presign`, {
    method: "POST", body: { purpose, mime: file.type, size: file.size },
  });
  let res: Response;
  try {
    res = await fetch(p.url, { method: "PUT", headers: p.headers, body: file });
  } catch {
    throw new ApiError(0, "network", "Koneksi terputus saat mengunggah. Coba lagi.");
  }
  if (!res.ok) throw new ApiError(res.status, "upload_failed", "Unggahan gagal. Coba lagi.");
  await api(`${base}/uploads/confirm`, { method: "POST", body: { key: p.key } });
  return { upload_id: p.upload_id, key: p.key, previewUrl: URL.createObjectURL(file), name: file.name };
}
