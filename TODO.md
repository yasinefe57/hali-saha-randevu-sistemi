# Ana TODO — Halı Saha Randevu Platformu

> Kullanım: Her maddeyi gerçekten tamamlayıp test ettikten sonra `[x]` yap. Bir fazın kabul kriterleri tamamlanmadan sonraki faza geçme.

## Faz 0 — Ürün keşfi ve kararlar
- [x] Hedef kullanıcıları ve rolleri tanımla: platform sahibi, işletme yöneticisi, işletme personeli, müşteri/takım sorumlusu.
- [x] Çok işletmeli yapı (multi-tenant) ve işletmeler arası veri izolasyonunu onayla.
- [x] İşletme, şube, saha ve saha türü kavramlarını netleştir.
- [x] 12:00–ertesi gün 05:00 çalışma aralığını ve saat dilimini (`Europe/Istanbul`) onayla.
- [x] Maç süresi, mola/temizlik tamponu ve rezervasyon başlangıç aralıklarını belirle.
- [x] Kapora oranı/tutarı, ödeme süresi, ödeme sağlayıcısı ve iade kurallarını belirle.
- [x] Revize/geçici rezervasyonun kullanıcıya gösterilecek adını ve teklif süresini belirle.
- [x] Maç günü kesinleşme ve kapora ödenmemiş rezervasyonun sona erme davranışını onayla.
- [x] KVKK metinleri, aydınlatma, açık rıza gerektiren alanlar ve saklama sürelerini hukuk/uzman görüşüyle belirle.
- [x] MVP kapsamını ve sonraki sürüm özelliklerini ayır.

## Faz 1 — Mimari ve proje iskeleti
- [x] Teknoloji yığınını ve mimari karar kayıtlarını oluştur.
- [x] Geliştirme, test, staging ve production ortamlarını ayır.
- [x] Git deposu, branch/PR düzeni ve kod kalite araçlarını kur.
- [x] Ortam değişkenleri ve gizli anahtar yönetimini yapılandır.
- [x] Frontend, backend/API, veritabanı ve arka plan işlerinin temel iskeletini kur.
- [x] Merkezi loglama, hata izleme ve health-check uçlarını ekle.
- [x] CI pipeline: lint, type-check, test, build ve güvenlik taraması.

## Faz 2 — Veri modeli ve veritabanı güvenliği
- [x] İşletme/tenant, kullanıcı, rol, izin, şube, saha ve çalışma takvimi tablolarını tasarla.
- [x] Rezervasyon, rezervasyon geçmişi, kapora, ödeme denemesi ve bekleme listesi tablolarını tasarla.
- [x] Fiyatlandırma, kampanya/indirim, kapalı gün ve özel saat tablolarını tasarla.
- [x] Tüm tenant verilerinde tenant kapsamını zorunlu kıl.
- [x] Aynı saha/zaman çakışmasını veritabanı seviyesinde engelle.
- [x] Para değerlerini kayan nokta değil kuruş gibi en küçük para birimiyle tamsayı sakla.
- [x] Tarihleri UTC sakla, işletme saat diliminde göster; gece yarısını aşan seansları doğru modelle.
- [x] Foreign key, unique, check constraint ve gerekli indeksleri ekle.
- [x] Migration, seed ve yedekleme/geri yükleme süreçlerini oluştur.

## Faz 3 — Kimlik doğrulama, üyelik ve yetkilendirme
- [x] E-posta/telefon doğrulamalı dış kullanıcı kaydını oluştur.
- [x] Admin tarafından kullanıcı/işletme personeli daveti veya kaydı ekle.
- [x] Güvenli giriş, çıkış, parola sıfırlama ve oturum yönetimini ekle.
- [x] Rol tabanlı ve kaynak bazlı yetkilendirme uygula.
- [x] Platform yöneticisi ile işletme yöneticisi yetkilerini ayır.
- [x] İşletme personelinin yalnızca yetkili olduğu işletme verisini görmesini sağla.
- [x] Brute-force koruması, rate limit ve şüpheli giriş kayıtlarını ekle.
- [x] MFA'yı en azından yönetici hesapları için planla/uygula.

## Faz 4 — İşletme, saha ve takvim yönetimi
- [x] İşletme profili, iletişim ve adres yönetimini ekle.
- [x] Şube ve birden fazla saha tanımlamayı ekle.
- [x] Saha kapasitesi, özellikleri, fotoğrafları ve açıklamalarını ekle.
- [x] Haftalık çalışma saatleri ve özel kapalı zamanları yönet.
- [x] 12:00–ertesi gün 05:00 kuralını sunucu tarafında doğrula.
- [x] Maç süresi, başlangıç aralığı ve tampon süre ayarlarını ekle.
- [x] Fiyatları gün/saat/saha bazında tanımla.
- [x] Admin takviminde günlük/haftalık görünüm ve manuel bloklama ekle.

## Faz 5 — Rezervasyon ve müsaitlik motoru
- [x] Müsaitlik sorgusunu saha, tarih, süre ve fiyatla birlikte sun.
- [x] Kullanıcıya yalnızca gerçekten uygun slotları göster.
- [x] Slot seçimi sırasında kısa süreli geçici kilit/hold mekanizması kur.
- [x] Hold süresini ve süresi dolan kilitlerin temizlenmesini yönet.
- [x] Aynı slot için eşzamanlı isteklerde atomik işlem ve DB çakışma koruması uygula.
- [x] Rezervasyon durum makinesini uygula: `hold`, `revize/deposit_pending`, `confirmed`, `cancelled`, `expired`, `completed`, `no_show`.
- [x] Müşteri rezervasyon oluşturma, görüntüleme ve geçmiş ekranlarını yap.
- [x] Müşterinin maçtan en geç bir gün öncesine kadar iptal talebi/iptali yapabilmesini sağla.
- [x] Maç günü iptal butonunu gizlemekle yetinme; API tarafında da reddet.
- [x] Tüm durum değişikliklerini değiştirilemez denetim geçmişine yaz.

## Faz 6 — Kapora, ödeme ve otomatik süre yönetimi
- [x] İşletme bazlı kapora oranı veya sabit tutar belirle.
- [x] Ödeme sağlayıcısı entegrasyonunu resmi API ve hosted checkout/tokenizasyon ile yap.
- [x] Kart verisini kendi sunucunda saklama.
- [x] Ödeme başlatma, başarılı, başarısız, iptal ve iade akışlarını ekle.
- [x] Webhook imzasını doğrula; webhook tekrarlarına karşı idempotent ol.
- [x] Ödeme başarılı olmadan rezervasyonu kesinleştirme.
- [x] Kapora için son ödeme süresi ve otomatik sona erme işini kuyruğa ekle.
- [x] Süresi dolan rezervasyonu atomik biçimde iptal edip slotu serbest bırak.
- [x] Ödeme ile rezervasyon durumunun tutarlılığı için reconciliation/uzlaştırma işi kur.
- [x] Makbuz/bilgilendirme ve ödeme geçmişi ekranlarını ekle.

## Faz 7 — Revize slot için ek talep / bekleme listesi
- [x] Kapora bekleyen slotlara diğer takımların talep bırakmasını sağla.
- [x] Bekleme listesini adil ve izlenebilir sırayla yönet.
- [x] İlk rezervasyonun ödeme süresi dolunca sıradaki takıma süreli teklif gönder.
- [x] Teklif süresince slotu atomik olarak yalnızca ilgili takıma ayır.
- [x] Teklif kabul edilmez/ödenmezse sıradaki takıma geç.
- [x] Bir slot için aynı takımın yinelenen taleplerini engelle.
- [x] Teklif, ret, süre aşımı ve sıra değişikliklerini kaydet.
- [x] Kullanıcıya sıradaki durumunu ve teklif son tarihini göster.

## Faz 8 — Bildirimler ve iletişim
- [ ] E-posta ve SMS/WhatsApp sağlayıcısı seçimini yap.
- [ ] Kayıt, doğrulama, rezervasyon, ödeme, iptal ve teklif bildirimlerini ekle.
- [ ] Hatırlatma bildirimlerini (ör. 24 saat ve 2 saat önce) yapılandır.
- [ ] Bildirim şablonlarını işletme adı ve rezervasyon bilgileriyle kişiselleştir.
- [ ] Tekrarlanan bildirimleri önle ve teslimat hatalarını izle.
- [ ] Kullanıcı bildirim tercihleri ve iletişim izinlerini yönet.

## Faz 9 — Admin paneli ve işletme operasyonları
- [ ] Platform admin paneli oluştur.
- [ ] İşletme yöneticisi panelini ayrı yetkilerle oluştur.
- [ ] Kullanıcı/işletme/personel yönetimi ekle.
- [ ] Takvim, rezervasyon, iptal, kapora ve bekleme listesi ekranlarını ekle.
- [ ] Yetkili admin için kontrollü manuel müdahale ve gerekçe zorunluluğu ekle.
- [ ] Doluluk, ciro, iptal, ödeme ve saha performansı raporlarını ekle.
- [ ] CSV/Excel dışa aktarma ve tarih filtreleri ekle.
- [ ] Kritik admin işlemlerini audit log'a yaz.

## Faz 10 — Kullanıcı deneyimi ve erişilebilirlik
- [ ] Mobil öncelikli, responsive arayüz oluştur.
- [ ] Hızlı tarih/saha/saat seçimi ve açık müsaitlik göstergesi ekle.
- [ ] Rezervasyon adımlarını sadeleştir; fiyat ve kaporayı işlem öncesi açık göster.
- [ ] Yükleniyor, boş durum, hata ve başarı ekranlarını tasarla.
- [ ] Form doğrulamalarını anlaşılır Türkçe mesajlarla sun.
- [ ] Klavye erişimi, kontrast, ekran okuyucu etiketleri ve erişilebilirlik testleri yap.
- [ ] Kullanıcı rezervasyonunu kolayca bulabilsin; destek/iletişim kanalı ekle.

## Faz 11 — Güvenlik, gizlilik ve kötüye kullanım önlemleri
- [ ] OWASP ASVS/Top 10 temelli güvenlik kontrol listesi uygula.
- [ ] TLS, güvenli cookie, CSRF, XSS, SQL injection ve SSRF önlemlerini doğrula.
- [ ] Parolaları güçlü, güncel bir hash algoritmasıyla (Argon2id/bcrypt uygun yapılandırma) sakla.
- [ ] Girdi doğrulama ve çıktı kaçışını her API/ekranda uygula.
- [ ] Rate limit, bot koruması ve rezervasyon spam önlemleri ekle.
- [ ] Gizli anahtarları repoya koyma; secret manager kullan.
- [ ] KVKK kapsamında veri minimizasyonu, erişim/silme talepleri ve saklama-imha politikası tasarla.
- [ ] Loglarda parola, token, kart verisi ve gereksiz kişisel veri tutma.
- [ ] Bağımlılık, container ve statik kod güvenlik taramaları yap.
- [ ] Bağımsız sızma testi ve kritik açıkların kapatılmasını planla.

## Faz 12 — Performans ve ölçeklenebilirlik
- [ ] Gerçekçi eşzamanlı kullanıcı ve rezervasyon yük hedeflerini belirle.
- [ ] Müsaitlik sorguları ve takvim ekranları için sorgu/indeks optimizasyonu yap.
- [ ] Redis veya eşdeğer cache'i yalnızca doğruluk garantilerini bozmadan kullan.
- [ ] Ağır işleri kuyruk/worker sistemine taşı.
- [ ] API pagination, filtreleme ve makul response boyutları uygula.
- [ ] CDN, görsel optimizasyonu ve statik varlık cache'i ekle.
- [ ] Yük, stres, spike ve dayanıklılık testleri yap.
- [ ] p95/p99 gecikme, hata oranı, DB bağlantı havuzu ve kuyruk gecikmesini izle.
- [ ] Cache/queue/DB arızalarında güvenli geri dönüş davranışını test et.

## Faz 13 — Test, yayın ve operasyon
- [ ] Unit, integration, API, E2E ve görsel regresyon testleri yaz.
- [ ] Eşzamanlı aynı slot rezervasyonu için yarış koşulu testi yap.
- [ ] Gece yarısını aşan seans, yaz/kış saat uygulaması ve sınır saat testleri yap.
- [ ] Ödeme webhook tekrarları ve geç gelen bildirim senaryolarını test et.
- [ ] Yedekten geri dönme ve felaket kurtarma tatbikatı yap.
- [ ] Staging ortamında kabul testi tamamla.
- [ ] İzleme, alarm, hata takibi ve nöbet/olay müdahale planı hazırla.
- [ ] Kademeli yayın/feature flag ve rollback planı oluştur.
- [ ] Kullanım şartları, gizlilik, çerez ve KVKK metinlerini yayına hazırla.
- [ ] Canlıya çıkış kontrol listesini tamamla.

## Faz 14 — Sonraki sürüm geliştirmeleri
- [ ] Takım profili, oyuncu daveti ve takım kaptanı yönetimi.
- [ ] Paket/üyelik, puan ve sadakat sistemi.
- [ ] Kupon, kampanya ve dinamik fiyatlandırma.
- [ ] Hakem, ekipman ve ek hizmet rezervasyonu.
- [ ] Tekrarlayan haftalık rezervasyon.
- [ ] Harita, yol tarifi ve işletme keşif/yorum sistemi.
- [ ] Çoklu dil ve farklı para birimi (gerekiyorsa).
- [ ] Mobil uygulama/PWA ve push bildirimleri. *(Android APK altyapısı için bkz. Faz 19)*
- [ ] Muhasebe/ERP entegrasyonları.

## Faz 19 — Android mobil uygulama ve APK dağıtımı
- [x] `apps/android` Kotlin WebView kabuk uygulamasını, `CookieManager` oturum desteğini ve mobil `viewport` ayarını oluştur.
- [x] Uygulama içi sunucu adresi ayarı, URL şema güvenliği (`ServerUrlPolicy`) ve Türkçe bağlantı hata ekranını ekle.
- [x] Yerel APK derleme scriptini (`scripts/build-apk.ps1`, `npm run android:apk`) ve CI APK workflow'unu ekle.
- [ ] Android `ServerUrlPolicy` unit testlerini ve fiziksel cihaz/emülatör E2E doğrulamasını ekle.
- [ ] Release keystore imzalama, Play Store (`.aab`) ve FCM push bildirimi/App Links entegrasyonunu tamamla.
