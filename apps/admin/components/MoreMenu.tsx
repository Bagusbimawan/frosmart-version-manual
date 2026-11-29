"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { MobileTop, NAV, initials, useBadges, useLogout, useMe } from "./Shell";

/** "Lainnya" di bottom nav mobile: semua menu yang diizinkan untuk peran ini. */
export function MoreMenu() {
  const me = useMe();
  const badges = useBadges();
  const logout = useLogout();
  return (
    <>
      <MobileTop title="Lainnya" back="/" />
      <div className="space-y-4 px-4 py-4">
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4">
          <span className="grid size-11 place-items-center rounded-full bg-purple font-bold text-white">{initials(me.name)}</span>
          <div className="flex-1"><p className="font-bold">{me.name}</p><p className="text-sm text-muted">{me.role_label} · {me.email}</p></div>
        </div>
        {NAV.map((g, i) => {
          const items = g.items.filter((n) => me.permissions.includes(n.perm));
          if (!items.length) return null;
          return (
            <section key={i}>
              {g.group ? <h2 className="label-mono mb-1.5 px-1 text-muted">{g.group}</h2> : null}
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
                {items.map((n) => (
                  <li key={n.href}>
                    <Link href={n.href} className="flex h-[52px] items-center gap-3 px-4 font-semibold">
                      <span className="flex-1">{n.label}</span>
                      {n.badge && badges?.[n.badge] ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-yellow px-1.5 text-[11px] font-bold">{badges[n.badge]}</span> : null}
                      <ChevronRight size={18} aria-hidden className="text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        <button type="button" onClick={logout} className="h-12 w-full rounded-2xl border border-line bg-white font-bold text-danger">Keluar</button>
      </div>
    </>
  );
}
