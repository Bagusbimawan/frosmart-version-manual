import { fireEvent, render, screen } from "@testing-library/react";
import { dateTimeWIB, deadlineShortWIB, deadlineWIB, timeWIB, fillTemplate, phoneDisplay, rupiah, splitUniqueDigits, temp, waLink } from "./format";
import { PlaceholderChip, ValueOr } from "./components/base";
import { StatusStepper, TempLogSlip, WaButton } from "./components/frosmart";

describe("format", () => {
  it("batas transfer (WIB)", () => {
    const d = "2026-11-25T07:12:00Z"; // 14.12 WIB
    expect(deadlineWIB(d)).toBe("Rabu, 25 Nov 2026 · 14.12 WIB");
    expect(deadlineShortWIB(d)).toBe("25 Nov · 14.12 WIB");
    expect(timeWIB(d)).toBe("14.12");
  });
  it("rupiah", () => {
    expect(rupiah(255137)).toBe("Rp255.137");
    expect(rupiah(0)).toBe("Rp0");
    expect(splitUniqueDigits(255137)).toEqual(["Rp255.", "137"]);
  });
  it("suhu memakai minus Unicode dan koma", () => {
    expect(temp(-19.2)).toBe("−19,2 °C");
    expect(temp(4)).toBe("4,0 °C");
  });
  it("tanggal WIB", () => {
    expect(dateTimeWIB("2026-11-24T07:12:00Z")).toBe("24 Nov 2026, 14.12 WIB");
  });
  it("nomor & wa.me", () => {
    expect(phoneDisplay("6283879357540")).toBe("0838-7935-7540");
    expect(waLink("0838-7935-7540", "Halo & tes")).toBe("https://wa.me/6283879357540?text=Halo%20%26%20tes");
  });
  it("template WA", () => {
    expect(fillTemplate("Halo {nama}, {no_pesanan} {x}", { nama: "Rina", no_pesanan: "ORD-241124-0007" }))
      .toBe("Halo Rina, ORD-241124-0007 {x}");
  });
});

describe("komponen", () => {
  it("ValueOr menampilkan placeholder kalau kosong", () => {
    render(<p>Halal <ValueOr value={null} placeholder="[NO. HALAL]" /></p>);
    expect(screen.getByText("[NO. HALAL]")).toHaveAttribute("title", "Belum diisi admin");
  });

  it("PlaceholderChip", () => {
    render(<PlaceholderChip>[BANK 1]</PlaceholderChip>);
    expect(screen.getByText("[BANK 1]")).toBeInTheDocument();
  });

  it("TempLogSlip menandai suhu di atas −15 °C dan baris menunggu", () => {
    render(<TempLogSlip rows={[
      { time: "10.46", label: "Pickup di dapur", value: -19.2 },
      { time: "11.05", label: "Di perjalanan", value: -12.4 },
      { label: "Diterima", value: null },
    ]} />);
    expect(screen.getByText("−19,2 °C")).not.toHaveClass("text-danger");
    expect(screen.getByText("−12,4 °C").className).toContain("text-danger");
    expect(screen.getByText("menunggu")).toBeInTheDocument();
  });

  it("StatusStepper menandai tahap sekarang", () => {
    render(<StatusStepper current={3} />);
    const current = screen.getByText("Dikemas dapur").closest("li");
    expect(current).toHaveAttribute("aria-current", "step");
  });

  it("WaButton admin: dialog bisa diedit lalu dicatat 'WA dibuka'", () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const onOpened = vi.fn();
    render(<WaButton phone="6281200001234" text="Halo Rina" editable onOpened={onOpened}>Kabari pembeli</WaButton>);
    fireEvent.click(screen.getByRole("button", { name: /Kabari pembeli/ }));
    fireEvent.change(screen.getByLabelText("Teks pesan"), { target: { value: "Halo Rina, sudah diterima" } });
    fireEvent.click(screen.getByRole("button", { name: "Buka WhatsApp" }));
    expect(open).toHaveBeenCalledWith(expect.stringContaining("https://wa.me/6281200001234?text=Halo%20Rina%2C%20sudah%20diterima"), "_blank", "noopener,noreferrer");
    expect(onOpened).toHaveBeenCalledWith("Halo Rina, sudah diterima");
  });
});
