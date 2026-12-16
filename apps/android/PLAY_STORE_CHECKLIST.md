# Google Play Store Yayın ve Release İmzalama Kontrol Listesi

## 1. Keystore Oluşturma (Tek Seferlik)
```bash
keytool -genkeypair -v \
  -keystore release-keystore.jks \
  -alias halisaha-release \
  -keyalg RSA -keysize 2048 -validity 10000
```
- `release-keystore.jks` dosyasını **asla** Git'e eklemeyin.
- Yerel release derleme için `apps/android/keystore.properties` oluşturun:
  ```properties
  storeFile=release-keystore.jks
  storePassword=<KEYSTORE_SIFRESI>
  keyAlias=halisaha-release
  keyPassword=<KEY_SIFRESI>
  ```

## 2. CI/CD (GitHub Actions) Secret Yönetimi
Repository Settings > Secrets and variables > Actions altında aşağıdaki secret'ları tanımlayın:
- `ANDROID_KEYSTORE_BASE64`: `base64 -w0 release-keystore.jks` çıktısı
- `ANDROID_KEYSTORE_PASSWORD`: Keystore şifresi
- `ANDROID_KEY_ALIAS`: `halisaha-release`
- `ANDROID_KEY_PASSWORD`: Key şifresi

## 3. Release Derleme (.aab ve .apk)
```bash
cd apps/android
gradle bundleRelease assembleRelease --no-daemon -PappUrl="https://randevu.halisaha.com"
```
- Play Store yüklemesi için `app/build/outputs/bundle/release/app-release.aab` kullanılır.

## 4. App Links ve FCM Hazırlığı
- Canlı alan adı altında `https://randevu.halisaha.com/.well-known/assetlinks.json` dosyasını yayınlayın (Play Console App Signing SHA-256 parmak iziyle).
- Firebase Console'dan `com.halisaha.randevu` paketi için `google-services.json` indirip `apps/android/app/google-services.json` konumuna yerleştirin (git'e eklemeyin).

## 5. Play Console Ön Koşulları
- [ ] Gizlilik Politikası URL'si aktif ve erişilebilir.
- [ ] Veri Güvenliği (Data Safety) formu dolduruldu (oturum çerezleri, bildirim token'ı).
- [ ] İçerik derecelendirmesi (IARC) tamamlandı.
- [ ] Uygulama simgesi (512x512 PNG), özellik grafiği (1024x500) ve en az 2 telefon ekran görüntüsü yüklendi.
- [ ] Dahili test (Internal Testing) kanalında giriş, rezervasyon, ödeme ve push bildirimi doğrulandı.
