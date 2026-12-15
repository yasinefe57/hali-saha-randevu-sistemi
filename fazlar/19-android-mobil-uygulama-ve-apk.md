# Faz 19 — Android mobil uygulama ve APK dağıtımı

## Amaç
Halı Saha Randevu Platformu'nun mevcut çok işletmeli web uygulamasını, rezervasyon güvenliğini (`assertSameOrigin`, `HttpOnly` oturum çerezleri, sunucu tarafı doğrulama) bozmadan Android cihazlarda kurulabilir ve kullanılabilir bir `.apk` uygulamasına dönüştürmek, yerel testten canlı HTTPS yayına kadar derleme ve dağıtım hattını tanımlamak.

## Mimari not
- İlgili mimari karar: `docs/architecture/decisions/0008-android-mobil-uygulama-ve-apk-mimarisi.md`.
- Mobil istemci `apps/android` dizininde Kotlin + AndroidX (`AppCompat`, `Core KTX`, `WebKit`) tabanlı modül olarak konumlanır.
- Uygulama doğrudan Next.js sunucu adresine bağlanır; böylece PostgreSQL çakışma koruması, 12:00–05:00 saat kuralı, kapora ödeme/webhook akışı ve tenant izolasyonu tek kaynak doğrulukta korunur.
- Debug derlemelerde emülatör (`http://10.0.2.2:3000`) ve aynı Wi-Fi ağındaki fiziksel cihazlar (`http://<LAN-IP>:3000`) için cleartext HTTP testi desteklenir; release derlemelerde `network_security_config.xml` ve `ServerUrlPolicy` ile HTTPS zorunluluğu uygulanır.

## Görevler
- [x] `apps/android` altında Kotlin + Gradle (AGP 8.7.3, SDK 35, minSdk 24) Android uygulama iskeletini ve adaptive ikonu oluştur.
- [x] `WebView` + `CookieManager` (üçüncü taraf ödeme yönlendirmeleri dahil), dosya yükleme (`onShowFileChooser`), geri tuşu (`OnBackPressedDispatcher`) ve harici uygulama (`tel:`, `mailto:`, `whatsapp:`, `geo:`) yönlendirmelerini uygula.
- [x] `ServerUrlPolicy` ve uygulama içi **Sunucu Adresi Ayarı** penceresi ile kullanıcı dostu Türkçe bağlantı hatası ekranını ekle.
- [x] `apps/web/src/app/layout.tsx` içine mobil `viewport` yapılandırmasını ekle ve kök `package.json` + `scripts/build-apk.ps1` üzerinden tek komutla debug APK derlemesini kur (`npm run android:apk`).
- [x] `.github/workflows/android-apk.yml` ile otomatik debug APK derleme ve artifact yükleme akışını ekle.
- [ ] `ServerUrlPolicy` ve bağlantı/navigasyon senaryoları için JVM unit testleri ile Android cihaz/emülatör uçtan uca akış testlerini ekle.
- [ ] Canlı ortam için release imzalama (`keystore`, CI secret yönetimi, `.aab` / imzalı `.apk`) ve Play Store yayın kontrol listesini tamamla.
- [ ] Faz 8 bildirim altyapısıyla entegre FCM (Firebase Cloud Messaging) push bildirimi ve deep-link (`halisaha://` / App Links) desteğini ekle.

## Kabul kriterleri
- `npm run android:apk` veya Gradle `assembleDebug` komutuyla imzalı debug `.apk` çıktısı (`apps/android/app/build/outputs/apk/debug/app-debug.apk`) hatasız üretilebiliyor.
- Android cihazda/emülatörde giriş, oturum çerezleri (`halisaha_session` / `__Host-halisaha_session`), saha takvimi, rezervasyon ve ödeme akışı CSRF (`assertSameOrigin`) hatası almadan çalışıyor.
- Release derlemelerde public alan adları için HTTPS zorunlu tutuluyor; `javascript:` veya `file:` gibi güvensiz URI şemaları WebView içinde engelleniyor.
- Sunucuya erişilemediğinde ham tarayıcı hatası yerine Türkçe yönlendirme ekranı ve sunucu adresi değiştirme seçeneği sunuluyor.
