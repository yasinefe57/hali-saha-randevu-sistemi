# ADR 0008: Android Mobil Uygulama ve APK Mimarisi

## Durum
Platformun Next.js 15 tabanlı tam yığın (UI + API Route Handlers + PostgreSQL/Prisma + Redis/BullMQ) modüler monolit mimarisini bozmadan Android cihazlarda kurulabilir ve kullanılabilir bir APK sunulması gerekmektedir.

## Karar
İlk Android sürümü için `apps/android` altında **yerel Kotlin WebView kabuğu (Android Wrapper)** yaklaşımı benimsenmiştir.

### Seçim Gerekçesi:
1. **Sunucu Tarafı Güvenlik ve Oturum Bütünlüğü:**
   - Mevcut kimlik doğrulama katmanı `HttpOnly` / `SameSite=Lax` / `__Host-halisaha_session` çerezleri ve `assertSameOrigin` (Origin/Host) CSRF kontrolü kullanır (`apps/web/src/lib/auth/cookies.ts`).
   - Statik export (`output: 'export'`) ile API rotaları ve Prisma/PostgreSQL sunucu işlemleri APK içine gömülemez. WebView kabuğu doğrudan sunucu URL'sine bağlandığında `Origin/Host` uyumu, çerez tabanlı oturum yönetimi, tenant izolasyonu ve ödeme yönlendirmeleri ek token/CORS zafiyeti üretmeden aynen çalışır.
2. **Yerel Ağ ve Canlı Ortam Esnekliği:**
   - Geliştirici ve test kullanıcıları için `BuildConfig.DEFAULT_APP_URL` varsayılanına ek olarak uygulama içinden değiştirilebilen ve `SharedPreferences`'ta saklanan **Sunucu Adresi Ayarı** sunulur.
   - `ServerUrlPolicy` ile `javascript:`, `file:` gibi güvensiz şemalar engellenir; release derlemelerde (`network_security_config.xml`) yalnızca `https://` (ve istisna olarak `localhost`/`10.0.2.2`) izinli tutulurken, debug derlemelerde yerel Wi-Fi (LAN) testi için cleartext HTTP desteklenir.
3. **Sıfır Çift İş Mantığı:**
   - Slot çakışma koruması, 12:00–05:00 kuralı, kuruş hassasiyeti, kapora süre aşımı ve bekleme listesi tek kaynak doğruluk olarak PostgreSQL + Next.js sunucusunda kalır.

## Sonuçlar
- **Artıları:** Tüm web ve API özellikleri anında Android APK içinde çalışır; bakım maliyeti düşüktür; ödeme sağlayıcısı hosted checkout ve harici bağlantılar (`tel:`, `mailto:`, `whatsapp:`) doğal Android Intent ile desteklenir.
- **Eksileri / Sonraki Adımlar:** Çevrimdışı çalışma kısıtlıdır ve cihaz yerel bildirimleri (FCM push) için Faz 8/Faz 19 kapsamında köprü ve token kaydı eklenmesi gerekir. Play Store dağıtımı için release imzalama (keystore/AAB) ayrı adımda tamamlanacaktır.
