"use client";

const KEY = "frosmart-recent-search";
const MAX = 6;

export function getRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function pushRecent(q: string) {
  const t = q.trim().toLowerCase();
  if (!t) return;
  localStorage.setItem(KEY, JSON.stringify([t, ...getRecent().filter((x) => x !== t)].slice(0, MAX)));
}

export function removeRecent(q: string) {
  localStorage.setItem(KEY, JSON.stringify(getRecent().filter((x) => x !== q)));
}

export function clearRecent() {
  localStorage.removeItem(KEY);
}
