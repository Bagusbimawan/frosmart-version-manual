/** Gabung className; nilai falsy diabaikan. */
export function cn(...xs: (string | false | null | undefined)[]): string {
  return xs.filter(Boolean).join(" ");
}
