import Link from "next/link";

export default function HomePage() {
  return (
    <main style={{ padding: "1.5rem 1rem", maxWidth: 820, margin: "0 auto" }}>
      <h1>Halı Saha Randevu Platformu</h1>
      <p>Çok işletmeli halı saha rezervasyon ve operasyon yönetim sistemi.</p>

      <nav aria-label="Hızlı erişim" style={{ display: "flex", flexWrap: "wrap", gap: "1rem", marginTop: "1.5rem" }}>
        <Link href="/sahalar">Sahalar & Takvim</Link>
        <Link href="/rezervasyonlarim">Rezervasyonlarım</Link>
        <Link href="/odemelerim">Ödemelerim & Makbuzlar</Link>
        <Link href="/yonetim/isletme">İşletme & Takvim Yönetimi</Link>
        <Link href="/destek">Destek & SSS</Link>
        <Link href="/giris">Giriş Yap</Link>
        <Link href="/kayit">Müşteri Kaydı</Link>
        <Link href="/hesabim/oturumlar">Güvenlik & Oturumlar</Link>
        <a href="/api/health">Sistem Durumu (/api/health)</a>
      </nav>
    </main>
  );
}
