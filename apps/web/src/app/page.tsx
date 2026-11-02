export default function HomePage() {
  return (
    <main style={{ padding: "2rem", fontFamily: "sans-serif" }}>
      <h1>Halı Saha Randevu Platformu</h1>
      <p>Faz 1 Mimari ve Proje İskeleti başarıyla kuruldu.</p>
      <p>
        Sistem durumu için <a href="/api/health">/api/health</a> kontrol edilebilir.
      </p>
    </main>
  );
}

