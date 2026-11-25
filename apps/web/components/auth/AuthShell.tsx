import { MobileBackHeader } from "@/components/layout/Chrome";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <>
      <MobileBackHeader title="Akun" backHref="/" />
      <div className="flex flex-1 items-start justify-center px-[18px] py-6 sm:items-center sm:px-10 sm:py-12">
        <div className="w-full max-w-[420px]">
          <h1 className="font-heading text-[30px] leading-tight sm:text-[34px]">{title}</h1>
          <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </>
  );
}

export function InfoBox({ children, tone = "yellow" }: { children: React.ReactNode; tone?: "yellow" | "success" | "danger" }) {
  const cls = tone === "yellow" ? "border-[#f0c94d] bg-yellow-soft text-ink" : tone === "success" ? "border-transparent bg-success-soft text-success" : "border-danger/30 bg-danger-soft text-danger";
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`flex gap-3 rounded-xl border px-3.5 py-3 text-sm ${cls}`}>
      {tone === "yellow" ? <span className="label-mono shrink-0 pt-0.5 text-[10px] text-yellow-ink">Info</span> : null}
      <div>{children}</div>
    </div>
  );
}
