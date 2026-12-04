import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthAside } from "@/components/AuthAside";
import { LoginForm } from "@/components/LoginForm";

export const metadata: Metadata = { title: "Masuk" };

export default function LoginPage() {
  return (
    <div className="grid grid-cols-1 min-h-dvh bg-bg lg:grid-cols-[750fr_690fr]">
      <AuthAside />
      <div className="flex items-center justify-center px-5 py-10">
        <Suspense><LoginForm /></Suspense>
      </div>
    </div>
  );
}
