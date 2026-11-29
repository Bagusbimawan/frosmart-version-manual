import type { Metadata } from "next";
import { Notifications } from "@/components/notif/Notifications";
import { apiGet } from "@/lib/api-server";
import type { Notifs } from "@/lib/types";

export const metadata: Metadata = { title: "Notifikasi" };

export default async function NotifikasiPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "semua" } = await searchParams;
  const data = await apiGet<Notifs>(`/notifications${tab !== "semua" ? `?tab=${encodeURIComponent(tab)}` : ""}`);
  return <Notifications data={data} tab={tab} />;
}
