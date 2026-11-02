# Project Rules — Halı Saha Rezervasyon Platformu

Bu kurallar Antigravity ajanının bu workspace içindeki tüm işlerinde geçerlidir.

## Genel çalışma
1. Önce ilgili faz dosyasını ve `TODO.md` maddelerini oku.
2. Kullanıcı istemeden kapsamı büyütme; yeni özellik önerilerini ayrı TODO maddesi olarak sun.
3. Bir seferde küçük, doğrulanabilir değişiklikler yap. Büyük ve ilgisiz refactor yapma.
4. Kod yazmadan önce mevcut yapıyı incele; var olan çalışan davranışı bozma.
5. Belirsiz iş kuralı varsa tahmin edip kodlama; tek ve net bir soru sor veya karar bekleyen not oluştur.
6. Her değişiklikte test ekle/güncelle. Test çalıştırmadan tamamlandı deme.
7. Bir fazın kabul kriterleri tamamlanmadan sonraki faza geçme.
8. Kullanıcıya kısa özet, değişen dosyalar, test sonucu ve kalan riskleri bildir.

## Token ve bağlam verimliliği
1. Önce yalnızca gerekli dosyaları oku; tüm repoyu tekrar tekrar dump etme.
2. Büyük dosyaları parça parça incele; arama ve hedefli okuma kullan.
3. Gereksiz uzun açıklama, tekrar eden kod ve geniş kapsamlı refactor'dan kaçın.
4. Kod tekrarını ortak fonksiyon/modüllerle azalt; ancak aşırı soyutlama yapma.
5. Her görev için hedef, kapsam dışı alanlar ve kabul kriterlerini net yaz.
6. Tamamlanan işi kısa özetle; değişiklikleri küçük commit'lere böl.

## Güvenlik zorunlulukları
1. Gizli anahtar, parola, token, ödeme bilgisi veya kişisel veriyi kaynak koda/loglara yazma.
2. Her API girişinde şema doğrulaması yap; istemci verisine güvenme.
3. Kimlik doğrulama ve yetkilendirmeyi her sunucu işleminde uygula.
4. Tenant/işletme izolasyonunu tüm sorgularda sunucu tarafında zorunlu kıl.
5. SQL parametreleme/ORM güvenli sorgularını kullan; string birleştirmeyle SQL üretme.
6. Parola ve oturum güvenliği için güncel, güvenilir kütüphaneler kullan; kendi kriptografini yazma.
7. Ödeme kartı verisini saklama. Ödeme sağlayıcısının resmi ve doğrulanabilir akışını kullan.
8. Webhook imzasını doğrula ve olayları idempotent işle.
9. Dosya yüklemelerinde tür, boyut, içerik ve erişim kontrolü yap.
10. Güvenlik kontrollerini yalnızca UI'da yapma; backend ve veritabanında uygula.
11. Kritik/yüksek güvenlik açığı veya başarısız test varken “hazır” deme.

## Rezervasyon doğruluğu
1. Aynı saha ve çakışan zaman aralığı için birden fazla aktif rezervasyon oluşmasına izin verme.
2. Uygunluk kontrolü + kayıt işlemini transaction ve DB constraint ile güvenceye al.
3. Para değerlerini en küçük para biriminde tamsayı tut.
4. UTC sakla; işletme saat diliminde göster.
5. 12:00–ertesi gün 05:00 kuralını sunucuda doğrula.
6. Kapora doğrulanmadan rezervasyonu kesinleştirme.
7. Ödeme dönüş URL'sini tek başına ödeme kanıtı sayma.
8. Hold, ödeme ve bekleme listesi işleri tekrar çalıştırılabilir/idempotent olmalı.
9. Maç günü iptal kuralını backend'de uygula.
10. Admin'in manuel müdahalesi gerekçe ve audit log gerektirir.

## Kod kalitesi
1. TypeScript strict mode ve açık tipler kullan.
2. Hata durumlarını açıkça ele al; sessizce yutma.
3. İş mantığını UI bileşenlerine gömme.
4. API sözleşmelerini ve kritik iş kurallarını belgele.
5. Lint, type-check, test ve build komutlarını çalıştır.
6. Gereksiz dependency ekleme; eklemeden önce gerekçeyi açıkla.

## Antigravity ajanının yapmaması gerekenler
- Kullanıcı onayı olmadan production verisine, ödeme hesabına veya gerçek müşterilere işlem yapma.
- Gerçek ödeme başlatma veya canlı sistemde rezervasyon oluşturma.
- `.env` ve gizli dosyaları çıktı olarak gösterme.
- Testi geçmeyen kodu tamamlandı olarak işaretleme.
- İş kurallarını sessizce değiştirme.
