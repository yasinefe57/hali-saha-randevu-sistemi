import Link from "next/link";
import { HomeQuickSearch } from "@/components/discover/HomeQuickSearch";
import { FlashDealsStrip } from "@/components/discover/FlashDealsStrip";
import {
  ArrowRightIcon,
  Badge,
  BoltIcon,
  CalendarIcon,
  CheckIcon,
  DashboardIcon,
  PitchIcon,
  RadarIcon,
  ShieldCheckIcon,
  TicketIcon,
  TrophyIcon,
  UsersIcon,
  WalletIcon,
} from "@/components/ui";

const PREVIEW_SLOTS = [
  { time: "20:00 – 21:00", status: "Yoğun · Müsait", open: true, price: "1.650 ₺", peak: true },
  { time: "21:00 – 22:00", status: "Dolu · Yedek", open: false, price: "1.800 ₺", peak: false },
  { time: "22:00 – 23:00", status: "Fırsat · %25", open: true, price: "1.350 ₺", peak: false },
  { time: "00:00 – 01:00", status: "Gece Seansı", open: true, price: "1.250 ₺", peak: false },
];

export default function HomePage() {
  return (
    <main className="page-shell">
      {/* HERO SECTION */}
      <section className="hero-section" aria-labelledby="hero-heading">
        <div className="hero-content">
          <div className="hero-badge">
            <span className="pulse-dot" aria-hidden="true" />
            SahaSenin · Yeni Nesil Sports-Tech Saha Platformu
          </div>

          <h1 id="hero-heading" className="hero-title">
            Maçını Saniyeler İçinde{" "}
            <span className="hero-title-accent">Sahaya Kilitle.</span>
          </h1>

          <p className="hero-subtitle">
            Şehrindeki halı sahaların canlı ısı haritasını incele, 12:00’den ertesi gün
            05:00’e kadar gece seanslarını ve son dakika fırsatlarını yakala; QR biletinle
            sahaya çık.
          </p>

          {/* QUICK SEARCH BAR */}
          <HomeQuickSearch />

          <div className="hero-cta-row">
            <Link href="/sahalar" className="btn btn-primary btn-lg">
              <CalendarIcon size={18} />
              Canlı Takvimi İncele
            </Link>
            <Link href="/adam-lazim" className="btn btn-secondary btn-lg">
              <RadarIcon size={18} />
              Adam Lazım Radarı
            </Link>
          </div>

          <div className="hero-trust-row">
            <span className="hero-trust-item">
              <CheckIcon size={16} style={{ color: "var(--primary-bright)" }} />
              <strong>Çakışma Korumalı</strong> atomik slot kilidi
            </span>
            <span className="hero-trust-item">
              <CheckIcon size={16} style={{ color: "var(--primary-bright)" }} />
              <strong>QR Check-in</strong> dijital maç bileti
            </span>
            <span className="hero-trust-item">
              <CheckIcon size={16} style={{ color: "var(--primary-bright)" }} />
              <strong>Otomatik Bekleme Listesi</strong> teklifi
            </span>
          </div>
        </div>

        {/* RIGHT VISUAL: STADIUM PITCH & LIVE SLOTS CARD */}
        <aside className="pitch-preview-card" aria-label="Örnek saha doluluk önizlemesi">
          <div className="pitch-card-header">
            <div>
              <h2 className="pitch-card-title">Kadıköy Arena · Kapalı Saha 1</h2>
              <div className="pitch-card-meta">7v7 FIFA Pro Çim · LED Projektör · Kuru Zemin</div>
            </div>
            <span className="live-pill">
              <span className="pulse-dot" style={{ width: 6, height: 6 }} aria-hidden="true" />
              Canlı Doluluk
            </span>
          </div>

          <div className="pitch-graphic" aria-hidden="true">
            <div className="pitch-center-line" />
            <div className="pitch-center-circle" />
            <div className="pitch-box-left" />
            <div className="pitch-box-right" />
            <span className="pitch-overlay-tag">12:00 – 05:00 Kesintisiz Seans</span>
          </div>

          <div className="slot-preview-grid">
            {PREVIEW_SLOTS.map((slot) => (
              <Link
                key={slot.time}
                href="/sahalar"
                className={`slot-chip ${slot.open ? "slot-chip-open" : "slot-chip-busy"}`}
              >
                <div>
                  <div className="slot-time">{slot.time}</div>
                  <div className="tabular-nums" style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                    {slot.price}
                  </div>
                </div>
                <span
                  className={`slot-status ${
                    slot.open ? "slot-status-open" : "slot-status-busy"
                  }`}
                >
                  {slot.status}
                </span>
              </Link>
            ))}
          </div>

          <Link href="/sahalar" className="btn btn-primary" style={{ width: "100%" }}>
            Tüm Sahaları ve Isı Haritasını Gör
            <ArrowRightIcon size={16} />
          </Link>
        </aside>
      </section>

      {/* STATS STRIP */}
      <section className="stats-grid" aria-label="Platform öne çıkanları">
        <div className="stat-card">
          <div className="stat-value">12:00 – 05:00</div>
          <div className="stat-label">Gece yarısı sonrası kesintisiz futbol günü desteği</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">%25’e Varan</div>
          <div className="stat-label">Maça &lt;3 saat kalan boş sahalarda son dakika indirimi</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">%100 İzole</div>
          <div className="stat-label">Çift rezervasyona karşı atomik hold &amp; kapora kilidi</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">QR Pass</div>
          <div className="stat-label">Onaylanan her maça özel dijital giriş bileti &amp; makbuz</div>
        </div>
      </section>

      {/* FLASH DEALS LIVE COUNTDOWN STRIP */}
      <FlashDealsStrip />

      {/* BENTO GRID PLATFORM SHOWCASE */}
      <section className="section-block" aria-labelledby="bento-showcase-heading">
        <div className="section-header">
          <div>
            <div className="section-eyebrow">SahaSenin Ekosistemi</div>
            <h2 id="bento-showcase-heading" className="section-title">
              Sadece Rezervasyon Değil, Maçın Tamamı
            </h2>
            <p className="section-desc">
              Eksik oyuncunu bul, taktiğini sahaya diz, ücreti Alman usulü bölüştür ve
              tesis operasyonunu tek panelden yönet.
            </p>
          </div>
          <a href="/api/health" className="btn btn-ghost btn-sm">
            Sistem Durumu (/api/health)
          </a>
        </div>

        <div className="bento-grid">
          {/* Card 1: Adam Lazım (Span 6) */}
          <Link href="/adam-lazim" className="ui-card ui-card-bento ui-card-highlight hover-lift bento-span-6 bento-feature-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
              <span className="module-icon" aria-hidden="true" style={{ background: "var(--danger-bg)", borderColor: "rgba(239, 68, 68, 0.34)", color: "var(--danger-bright)" }}>
                <RadarIcon size={22} />
              </span>
              <Badge variant="danger" dot>Canlı Radar</Badge>
            </div>
            <div>
              <h3 style={{ margin: "0 0 0.4rem", fontSize: "1.22rem" }}>
                &ldquo;Adam Lazım&rdquo; — Acil Oyuncu Radarı
              </h3>
              <p style={{ margin: 0, fontSize: "0.92rem" }}>
                Kalecin son dakika mı iptal etti? Mevki, ilçe ve ücret tipine (Ücretsiz / Yarı / Tam) göre
                acil ilan aç veya tek tıkla &ldquo;Ben Gelirim&rdquo; diyerek maça katıl.
              </p>
            </div>
            <div className="bento-metric-row">
              <Badge variant="neutral">Kaleci · Defans · Orta Saha · Forvet</Badge>
              <Badge variant="emerald">Anlık Kontenjan</Badge>
            </div>
            <span className="module-arrow">
              Acil İlanları Keşfet <ArrowRightIcon size={15} />
            </span>
          </Link>

          {/* Card 2: Kadro Kurucu (Span 6) */}
          <Link href="/kadro" className="ui-card ui-card-bento hover-lift bento-span-6 bento-feature-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
              <span className="module-icon" aria-hidden="true">
                <PitchIcon size={22} />
              </span>
              <Badge variant="emerald">7v7 &amp; 8v8 Taktik</Badge>
            </div>
            <div>
              <h3 style={{ margin: "0 0 0.4rem", fontSize: "1.22rem" }}>
                İnteraktif Kadro Kurucu &amp; Taktik Tahtası
              </h3>
              <p style={{ margin: 0, fontSize: "0.92rem" }}>
                1-2-3-1, 1-3-2-1 veya 1-3-3-1 dizilişini seç, arkadaşlarını mevkilere yerleştir ve
                maç öncesi kadronu tek tıkla takım grubuna gönder.
              </p>
            </div>
            <div className="bento-metric-row">
              <Badge variant="sky">Görsel Saha Krokisi</Badge>
              <Badge variant="neutral">Tek Tıkla Paylaş</Badge>
            </div>
            <span className="module-arrow">
              Taktik Tahtasını Aç <ArrowRightIcon size={15} />
            </span>
          </Link>

          {/* Card 3: Alman Usulü (Span 4) */}
          <Link href="/kadro" className="ui-card ui-card-bento hover-lift bento-span-4 bento-feature-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <span className="module-icon amber" aria-hidden="true">
                <WalletIcon size={22} />
              </span>
              <Badge variant="amber">Split Pay</Badge>
            </div>
            <div>
              <h3 style={{ margin: "0 0 0.35rem", fontSize: "1.1rem" }}>Alman Usulü Ücret Takibi</h3>
              <p style={{ margin: 0, fontSize: "0.88rem" }}>
                Saha ücretini oyuncu sayısına otomatik böl, IBAN’ı ekle, kimin ödediğini işaretle ve
                WhatsApp özetini tek tıkla kopyala.
              </p>
            </div>
            <span className="module-arrow">
              Ücret Bölüşümü <ArrowRightIcon size={15} />
            </span>
          </Link>

          {/* Card 4: Oyuncu Kartı & MVP (Span 4) */}
          <Link href="/profil" className="ui-card ui-card-bento hover-lift bento-span-4 bento-feature-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <span className="module-icon sky" aria-hidden="true">
                <TrophyIcon size={22} />
              </span>
              <Badge variant="sky">Güvenilirlik %98</Badge>
            </div>
            <div>
              <h3 style={{ margin: "0 0 0.35rem", fontSize: "1.1rem" }}>Oyuncu Kartı &amp; MVP Oylaması</h3>
              <p style={{ margin: 0, fontSize: "0.88rem" }}>
                FIFA/FC tarzı reyting kartınla istatistiklerini sergile, maç sonrası MVP ve Fair-Play
                oylamasına katıl.
              </p>
            </div>
            <span className="module-arrow">
              Oyuncu Profilim <ArrowRightIcon size={15} />
            </span>
          </Link>

          {/* Card 5: Tesis Sahibi Paneli (Span 4) */}
          <Link href="/yonetim/isletme" className="ui-card ui-card-bento hover-lift bento-span-4 bento-feature-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <span className="module-icon" aria-hidden="true">
                <DashboardIcon size={22} />
              </span>
              <Badge variant="emerald">Venue Admin</Badge>
            </div>
            <div>
              <h3 style={{ margin: "0 0 0.35rem", fontSize: "1.1rem" }}>Gelişmiş Tesis Paneli</h3>
              <p style={{ margin: 0, fontSize: "0.88rem" }}>
                Gelir KPI’ları, saat bazlı doluluk ısı haritası, bekleyen onaylar, müdavim takımlar ve
                dinamik fiyat kuralları.
              </p>
            </div>
            <span className="module-arrow">
              İşletme Paneli <ArrowRightIcon size={15} />
            </span>
          </Link>
        </div>
      </section>

      {/* CORE OPERATIONS MODULES */}
      <section className="section-block" aria-labelledby="modules-heading">
        <div className="section-header">
          <div>
            <div className="section-eyebrow">Hızlı Erişim</div>
            <h2 id="modules-heading" className="section-title">
              Rezervasyon &amp; Hesap Merkezi
            </h2>
          </div>
        </div>

        <div className="modules-grid">
          <Link href="/rezervasyonlarim" className="module-card">
            <span className="module-icon" aria-hidden="true">
              <TicketIcon size={21} />
            </span>
            <h3>Maçlarım &amp; QR Biletler</h3>
            <p>
              Onaylı rezervasyonlarınızın dijital QR giriş biletlerini görüntüleyin, kapora ve
              bekleme listesi tekliflerini yönetin.
            </p>
            <span className="module-arrow">Maçlarıma Git →</span>
          </Link>

          <Link href="/odemelerim" className="module-card">
            <span className="module-icon amber" aria-hidden="true">
              <BoltIcon size={21} />
            </span>
            <h3>Ödemelerim &amp; Makbuzlar</h3>
            <p>
              Kapora ödemelerinizi tamamlayın, dijital makbuz geçmişinizi inceleyin ve iade
              durumlarını şeffaf biçimde takip edin.
            </p>
            <span className="module-arrow">Ödeme Geçmişi →</span>
          </Link>

          <Link href="/hesabim/oturumlar" className="module-card">
            <span className="module-icon sky" aria-hidden="true">
              <ShieldCheckIcon size={21} />
            </span>
            <h3>Güvenlik &amp; Oturumlar</h3>
            <p>
              İki aşamalı doğrulama (MFA), aktif cihaz oturumları ve hesap güvenlik ayarlarınızı
              tek ekrandan kontrol edin.
            </p>
            <span className="module-arrow">Güvenlik Merkezi →</span>
          </Link>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="section-block" aria-labelledby="how-heading">
        <div className="section-header">
          <div>
            <div className="section-eyebrow">3 Adımda Maç Hazır</div>
            <h2 id="how-heading" className="section-title">
              Nasıl Çalışır?
            </h2>
          </div>
        </div>

        <div className="steps-grid">
          <div className="step-card">
            <span className="step-num">01</span>
            <h3>Saha &amp; Isı Haritasını Seç</h3>
            <p>
              Hava durumu ve zemin raporunu kontrol et, 12:00–05:00 arasındaki uygun veya son
              dakika indirimli seansı seç.
            </p>
          </div>
          <div className="step-card">
            <span className="step-num">02</span>
            <h3>Kapora ile Kesinleştir</h3>
            <p>
              Geçici kilit süresinde rezervasyonunu onayla ve kapora ödemeni tamamla. Saha anında
              senin adına kilitlenir.
            </p>
          </div>
          <div className="step-card">
            <span className="step-num">03</span>
            <h3>QR Biletinle Sahaya Çık</h3>
            <p>
              Dijital maç biletini takım grubunda paylaş, kadronu kur ve tesise QR kodunla
              hızlıca giriş yap.
            </p>
          </div>
        </div>
      </section>

      {/* VENUE OWNER CTA BANNER */}
      <section className="cta-banner" aria-labelledby="owner-banner-heading">
        <div>
          <div className="section-eyebrow">İşletme Sahipleri İçin</div>
          <h2 id="owner-banner-heading">Halı Sahanızı Dijitalden Yönetin</h2>
          <p>
            Çoklu şube, dinamik gece/gündüz fiyatlandırma, kapora politikaları, personel rolleri
            ve gelir analitiği ile tüm saha operasyonunuz kontrol altında.
          </p>
        </div>
        <div className="cta-banner-actions">
          <Link href="/yonetim/isletme" className="btn btn-primary">
            <UsersIcon size={16} />
            İşletme Paneline Git
          </Link>
          <Link href="/yonetim/platform" className="btn btn-secondary">
            Platform Yönetimi
          </Link>
        </div>
      </section>
    </main>
  );
}
