import type { Metadata } from "next";
import { AuthAside } from "@/components/AuthAside";
import { ResetForm } from "@/components/ResetForm";

export const metadata: Metadata = { title: "Atur ulang kata sandi" };

export default function ResetSandi() {
  return (
    <div className="grid grid-cols-1 min-h-dvh bg-bg lg:grid-cols-[750fr_690fr]">
      <AuthAside />
      <div className="flex items-center justify-center px-5 py-10"><ResetForm /></div>
    </div>
  );
}
