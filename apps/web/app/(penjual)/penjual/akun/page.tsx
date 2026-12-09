import { redirect } from "next/navigation";

// Halaman Akun lama digabung ke Profil dapur (Penjual-Profil.jpg).
export default function SellerAccountRedirect() {
  redirect("/penjual/profil");
}
