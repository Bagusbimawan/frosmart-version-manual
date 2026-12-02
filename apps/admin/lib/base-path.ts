/**
 * Panel admin dilayani di <domain>/admin (satu domain dengan web pembeli).
 * Next menambahkan basePath otomatis ke <Link>, router, redirect, dan /_next. Untuk file di public/
 * (next/image dengan src string) dan window.location, tambahkan sendiri lewat helper ini.
 */
export const BASE_PATH = "/admin";
export const withBase = (path: string) => `${BASE_PATH}${path}`;
