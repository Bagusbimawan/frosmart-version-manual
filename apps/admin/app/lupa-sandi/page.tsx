import type { Metadata } from "next";
import { AuthAside } from "@/components/AuthAside";
import { ForgotForm } from "@/components/ForgotForm";

export const metadata: Metadata = { title: "Lupa kata sandi" };

export default function LupaSandi() {
  return (
    <div className="grid grid-cols-1 min-h-dvh bg-bg lg:grid-cols-[750fr_690fr]">
      <AuthAside />
      <div className="flex items-center justify-center px-5 py-10"><ForgotForm /></div>
    </div>
  );
}
