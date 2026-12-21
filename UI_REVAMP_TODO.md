# SahaSenin (Halısaha Randevu Sistemi) — UI/UX Revamp TODO

Bu dosya, mevcut çalışan backend/veritabanı/API yapısını **bozmadan** `apps/web` (Next.js 15 App Router) arayüzünü **Stadyum Gecesi (Stadium Night & Sports-Tech)** tasarım sistemine ve yeni nesil sosyal/operasyonel modüllere taşıyan fazlı uygulama planını takip eder.

> **Kural:** Her faz tamamlandığında ilgili maddeler işaretlenir, kısa bir özet sunulur ve sonraki faza geçmeden önce kullanıcı onayı alınır.

---

## Faz 0 — Analiz & Planlama ✅
- [x] Monorepo yapısını (`apps/web`, `apps/android`, `packages/database`, `packages/shared`) incele
- [x] Mevcut sayfaları, CSS/stil mimarisini, state yönetimini ve `/api/*` uç noktalarını haritala
- [x] Backend'de karşılığı olmayan yeni özellikler için Adaptör/Mock servis stratejisini belirle
- [x] `UI_REVAMP_TODO.md` planını oluştur ve onaya sun

---

## Faz 1 — Tasarım Sistemi & Uygulama Kabuğu (Stadium Night & Sports-Tech) ✅
- [x] **Renk & Tipografi Tokenları (`globals.css`):**
  - [x] Dark Mode (`#0B1120` – `#111827` arka plan, `#1E293B` glassmorphism yüzeyler, `#10B981`/`#22C55E` neon zümrüt vurgu, `#F59E0B` kehribar, `#EF4444` acil uyarı)
  - [x] Light Mode tema değişkenleri (`[data-theme="light"]`) ve FOUC önleyici başlangıç scripti
  - [x] Sportif tipografi, `tabular-nums` yardımcı sınıfı, Bento Grid ve mikro-etkileşim sınıfları
- [x] **Tema & Toast Context Sağlayıcıları (`apps/web/src/components/providers/`):**
  - [x] `ThemeProvider` (Dark varsayılan, Light geçişi, `localStorage` kalıcılığı)
  - [x] `ToastProvider` (başarı, uyarı, hata, bilgi bildirimleri + animasyon)
- [x] **Ortak UI Bileşen Seti (`apps/web/src/components/ui/`):**
  - [x] `Button`, `Card` (Glass / Bento), `Badge`, `Modal`, `Skeleton` (Card/Slot/Table), `EmptyState`, `Icons` (hafif inline SVG)
- [x] **Yeni Navigasyon & Kabuk (`apps/web/src/components/layout/`):**
  - [x] **SahaSenin** markalı cam efektli Navbar (aktif rota vurgusu, tema değiştirici, `/api/auth/me` oturum durumu, hızlı aksiyonlar)
  - [x] Mobil cihazlar için dokunmatik dostu **Alt Navigasyon Çubuğu (BottomNav)** (Keşfet, Maçlarım, Adam Lazım, Profil, Panel)
  - [x] Yenilenmiş Footer ve `apps/web/src/app/layout.tsx` entegrasyonu
- [x] **Adaptör / Servis Katmanı Temeli (`apps/web/src/lib/revamp/`):**
  - [x] Yeni özellikler için tip tanımları ve `localStorage` destekli, API'ye kolayca bağlanabilir adaptör servisi (`types.ts`, `service.ts`)

---

## Faz 2 — Keşfet & Akıllı Rezervasyon Akışı ✅
- [x] **Ana Sayfa (`apps/web/src/app/page.tsx`) Yenilemesi:**
  - [x] SahaSenin Stadium Night Hero bölümü, canlı doluluk önizlemesi ve hızlı arama
  - [x] **Son Dakika Fırsatları (Flash Deals)** canlı geri sayım şeridi
  - [x] Bento Grid platform vitrini ("Adam Lazım", Kadro Kurucu, Alman Usulü, Tesis Paneli öne çıkanları)
- [x] **Sahalar & Akıllı Zaman Çizelgesi (`apps/web/src/app/sahalar/page.tsx`):**
  - [x] Mevcut `/api/venues`, `/api/venues/[slug]/schedule`, `/api/bookings`, `/api/waitlist` akışlarını koruyarak dark/light temaya uyarla
  - [x] **Isı Haritası Slot Görünümü:** Müsait, Yoğun Saat, Dolu, İndirimli (Flash Deal) görsel ayrımı
  - [x] **Son Dakika Fırsatı Rozeti:** Başlamasına <3 saat kalan boş sahalar için canlı geri sayım sayacı ve tek tıkla hızlı rezervasyon
  - [x] **Hava Durumu & Zemin Uyarısı Bileşeni:** Seçilen gün/saat ve saha tipine (Açık/Kapalı) göre dinamik hava durumu & saha önerisi bandı
  - [x] **Skeleton Loader** ve **Empty State** ekranları, saha görsellerinde `loading="lazy"`
- [x] **Dijital Maç Bileti — QR Check-in (`apps/web/src/components/match/MatchTicketModal.tsx`):**
  - [x] Onaylanan her rezervasyon için cüzdan/Pass tarzı dijital giriş kartı (saha adı, tarih, saat, rezervasyon kodu, deterministik SVG QR kod, paylaş/kopyala)
  - [x] `apps/web/src/app/rezervasyonlarim/page.tsx` sayfasının yenilenmesi ve onaylı maçlara QR Bilet + Kadro/Ödeme kısayollarının eklenmesi

---

## Faz 3 — Maç İçi & Sosyal Modüller ✅
- [x] **İnteraktif Kadro Kurucu / Taktik Tahtası (`apps/web/src/components/match/LineupBuilder.tsx` & `/kadro`):**
  - [x] 7v7 ve 8v8 görsel halısaha krokisi (formasyon seçimi: 1-2-3-1, 1-3-2-1, 1-3-3-1 vb.)
  - [x] Mevkilere (Kaleci, Defans, Orta Saha, Forvet) oyuncu/arkadaş ekleme, yer değiştirme ve kadro özetini kopyalama/paylaşma
- [x] **Alman Usulü Ücret Bölüşümü — Split Pay Tracker (`apps/web/src/components/match/SplitPayTracker.tsx`):**
  - [x] Toplam saha ücretini seçilen oyuncu sayısına (`tabular-nums`) otomatik bölme
  - [x] Oyuncu bazlı Ödendi / Bekliyor durum takibi, IBAN & alıcı bilgisi
  - [x] **"WhatsApp İçin Özeti Kopyala"** butonu (maç saati, saha adı, kişi başı tutar, IBAN ve ödeme listesi) + Toast bildirimi
- [x] **"Adam Lazım" — Acil Oyuncu Radarı (`apps/web/src/app/adam-lazim/page.tsx`):**
  - [x] Eksik oyuncu ilanlarını filtreleme (mevki, ilçe, ücret durumu: Ücretsiz / Yarı Ücret / Tam Ücret, saat)
  - [x] Hızlı "Acil İlan Aç" modalı
  - [x] Tek tıkla **"Ben Gelirim"** başvuru akışı, anlık kontenjan güncellemesi ve Toast bildirimi
- [x] **FIFA/FC Tarzı Oyuncu Kartı, Güvenilirlik Puanı & MVP Oylaması (`apps/web/src/app/profil/page.tsx`):**
  - [x] FIFA/FC tarzı dinamik oyuncu kartı (Genel Reyting, Mevki, Toplam Maç, MVP Sayısı, **Güvenilirlik Puanı %98 Katılım**, 6'lı sportif özellik barı)
  - [x] Maç sonrası **"Maçın Adamı (MVP) & Fair-Play Oylaması"** modalı ve oylama geçmişi

---

## Faz 4 — Gelişmiş Tesis Sahibi Paneli (Venue Admin UI) ✅
- [x] **İşletme Paneli (`apps/web/src/app/yonetim/isletme/page.tsx`) Yenilemesi:**
  - [x] Mevcut tüm API çağrılarını (şube, saha, çalışma saatleri, fiyat kuralları, blokajlar, takvim, raporlar, personel, promosyonlar) **hiç bozmadan** koru
  - [x] **Bento Grid Özet Dashboard:** Günlük/haftalık gelir özetleri, doluluk oranı, bekleyen onay sayısı, aktif kapora tutarı (`tabular-nums`)
  - [x] **Saat Bazlı Doluluk Isı Haritası:** 12:00–05:00 arası haftalık/günlük yoğunluk matrisi
  - [x] **Bekleyen Onaylar & Hızlı Aksiyon Merkezi:** Tek tıkla onayla / reddet / detay gör
  - [x] **Müdavim (Düzenli Gelen) Takım Listesi:** Sık rezervasyon yapan takımlar, toplam maç/harcama ve sadakat rozeti

---

## Faz 5 — Final Polish & Kalite Kontrol ✅
- [x] Diğer yardımcı sayfaların (`/giris`, `/kayit`, `/odemelerim`, `/odeme/checkout`, `/destek`, `/hesabim/oturumlar`) yeni tema değişkenleriyle tam görsel uyumu
- [x] Mobil & masaüstü responsive kontrolü (BottomNav boşlukları, dokunmatik hedefler, yatay taşma temizliği)
- [x] `npm run type-check`, `npm run lint` ve `npm run build` doğrulaması; konsol ve TypeScript hata temizliği
- [x] Mevcut testlerin (`npm run test`) kırılmadığını doğrula
