# Faz 7 — Revize slot için ek talep

## Akış
- Kapora bekleyen rezervasyonun slotuna başka takımlar talep bırakabilir.
- İlk müşteri süresinde ödeme yapmazsa rezervasyon sona erer.
- Sıradaki uygun takıma süreli teklif gönderilir.
- Teklif kabul edilip kapora doğrulanırsa rezervasyon o takıma geçer.
- Teklif süresi dolarsa sıradaki talebe geçilir.

## Görevler
- [x] Bekleme listesi kaydı ve sıra numarası.
- [x] Aynı kullanıcı/takımın aynı slot için mükerrer talebini engelle.
- [x] Teklif için atomik slot hold ve son tarih.
- [x] Teklif kabul/ret/süre aşımı iş akışları.
- [x] Bildirim ve kullanıcıya sıra/son tarih bilgisi.
- [x] İptal edilen ilk rezervasyonun sahibine ödeme/iptal durumu bildirimi.
- [x] Admin için bekleme listesi görünümü.

## Kabul kriterleri
- Aynı slot aynı anda iki takıma teklif edilmiyor.
- İlk talep süresi bitince sıradaki talep doğru şekilde işleniyor.
- Worker yeniden başlasa veya job tekrarlansa süreç bozulmuyor.
