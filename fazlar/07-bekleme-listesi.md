# Faz 7 — Revize slot için ek talep

## Akış
- Kapora bekleyen rezervasyonun slotuna başka takımlar talep bırakabilir.
- İlk müşteri süresinde ödeme yapmazsa rezervasyon sona erer.
- Sıradaki uygun takıma süreli teklif gönderilir.
- Teklif kabul edilip kapora doğrulanırsa rezervasyon o takıma geçer.
- Teklif süresi dolarsa sıradaki talebe geçilir.

## Görevler
- [ ] Bekleme listesi kaydı ve sıra numarası.
- [ ] Aynı kullanıcı/takımın aynı slot için mükerrer talebini engelle.
- [ ] Teklif için atomik slot hold ve son tarih.
- [ ] Teklif kabul/ret/süre aşımı iş akışları.
- [ ] Bildirim ve kullanıcıya sıra/son tarih bilgisi.
- [ ] İptal edilen ilk rezervasyonun sahibine ödeme/iptal durumu bildirimi.
- [ ] Admin için bekleme listesi görünümü.

## Kabul kriterleri
- Aynı slot aynı anda iki takıma teklif edilmiyor.
- İlk talep süresi bitince sıradaki talep doğru şekilde işleniyor.
- Worker yeniden başlasa veya job tekrarlansa süreç bozulmuyor.
