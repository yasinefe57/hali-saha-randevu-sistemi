# Faz 0 — Proje Keşfi ve Ürün Kararları (Nihai Karar Belgesi)

## 1. Amaç ve Kapsam
Bu belge, halı saha randevu platformunun iş kurallarını, rol ve yetki tanımlarını, rezervasyon durum makinesini ve MVP sınırlarını netleştirmek üzere hazırlanmıştır. Proje boyunca tüm veri modelleri ve iş mantığı buradaki kararları referans alacaktır.

---

## 2. Kullanıcı Rolleri ve Yetki Matrisi (RBAC)

| Yetki / Rol | Platform Yöneticisi | İşletme Yöneticisi | İşletme Personeli | Müşteri / Takım Sorumlusu |
| :--- | :---: | :---: | :---: | :---: |
| Yeni İşletme (Tenant) Açma / Onaylama | ✅ | ❌ | ❌ | ❌ |
| Platform Genel Metrikleri İzleme | ✅ | ❌ | ❌ | ❌ |
| Kendi Şube / Saha / Fiyat Ayarları | ❌ | ✅ | ❌ | ❌ |
| Kendi Personelini Tanımlama | ❌ | ✅ | ❌ | ❌ |
| Saha Takvimini Görüntüleme & Bloklama | ❌ | ✅ | ✅ | ❌ (Yalnızca boş slotlar) |
| Manuel Rezervasyon Oluşturma / Düzenleme | ❌ | ✅ | ✅ (Gerekçe ile) | ❌ |
| Saha Arama, Slot Kilit (Hold) ve Kapora Ödeme | ❌ | ❌ | ❌ | ✅ |
| Bekleme Listesine Katılma | ❌ | ❌ | ❌ | ✅ |
| Kendi Rezervasyonunu Görüntüleme / İptal | ❌ | ❌ | ❌ | ✅ (Maçtan 24s önceye kadar) |
| Maç Check-in / No-Show İşaretleme | ❌ | ✅ | ✅ | ❌ |

---

## 3. İşletme ve Veri Mimarisi İlkeleri
1. **Çok İşletmeli (Multi-Tenant) Yapı:**
   - Hiyerarşi: `Platform -> İşletme (Tenant) -> Şube (Branch) -> Saha (Pitch) -> Slot / Seans`.
   - Tek şubeli işletmeler için varsayılan bir ana şube otomatik oluşturulur.
   - Her veritabanı sorgusunda tenant izolasyonu (`tenant_id`) sunucu tarafında zorunlu tutulur; bir işletme diğerinin verisine kesinlikle erişemez.
2. **Saat Dilimi ve Çalışma Saatleri:**
   - **Saat Dilimi:** `Europe/Istanbul` (Tüm DB kayıtları UTC saklanır, işleme ve gösterimde Türkiye yerel saati uygulanır).
   - **Çalışma Aralığı:** `12:00 – ertesi gün 05:00`.
   - **Gece Seansları:** 00:00 ile 05:00 arasındaki seanslar takvim günü olarak bir sonraki güne aittir ancak iş mantığında aynı futbol gecesi olarak ele alınır.
   - **Kapanış:** 05:00 itibarıyla tesis kapalıdır; en son oynanabilecek seans **04:00 – 05:00** seansıdır.
3. **Seans ve Maç Süresi:**
   - Standart maç süresi: **60 dakika**.
   - Seans başlangıçları saat başı (13:00, 14:00...) açılır.
   - Seans aralarında işletme ayarına göre 0–15 dakika temizlik/tampon süresi tanımlanabilir.

---

## 4. Rezervasyon Durum Makinesi (State Machine)

```
[Müşteri Slot Seçer]
        │
        ▼
     (HOLD) ──[5 dk içinde ödemeye geçilmezse]──► (EXPIRED / Serbest)
        │
   (Ödemeye Geç)
        │
        ▼
(DEPOSIT_PENDING) ──[15 dk kapora ödenmezse]──► (EXPIRED) ──► [Varsa Bekleme Listesine Teklif]
        │
   (Kapora Onayı)
        │
        ▼
   (CONFIRMED) ──[Maç günü öncesi iptal]──► (CANCELLED)
        │
   (Maç Zamanı)
   ┌────┴──────────────────────────┐
   ▼                               ▼
(COMPLETED)                     (NO_SHOW)
```

### Durum Açıklamaları:
- **`HOLD` (Geçici Kilit - 5 Dk):** Kullanıcı slotu seçtiğinde çakışmaları önlemek için slot 5 dakika geçici kilitlenir. Başka kullanıcı seçemez.
- **`DEPOSIT_PENDING` (Ödeme Bekleniyor - 15 Dk):** Yol haritasında geçen "revize" terimidir. Kullanıcı ödeme aşamasındadır. 15 dakika içinde kapora ödenmezse rezervasyon düşer.
- **`CONFIRMED` (Kesinleşti):** Kapora sanal POS webhook'u ile onaylandığı anda rezervasyon kesinleşir.
- **`EXPIRED` (Süre Aşımı):** Süresi içinde kapora ödenmeyen geçici kayıtlar. Slot anında serbest kalır veya bekleme listesine devredilir.
- **`CANCELLED` (İptal):** Müşteri veya yetkili tarafından iptal edilen rezervasyon.
- **`COMPLETED` (Tamamlandı):** Maçı başarıyla tamamlanan randevu.
- **`NO_SHOW` (Gelinmedi):** Sahaya gelinmediğinde işletme personeli tarafından işaretlenir.

---

## 5. Kapora, Ödeme ve İade Politikası
1. **Kapora Modeli:**
   - İşletme bazında konfigüre edilebilir: Seans tutarının belirli bir yüzdesi (varsayılan: **%30**) veya sabit tutar (örn: **500 TL**).
   - Kalan bakiye maç günü sahada nakit/kart ile tahsil edilir.
2. **Ödeme Altyapısı ve Güvenlik:**
   - Resmi sanal POS (Iyzico / PayTR / Mock Provider) iFrame/Hosted checkout yöntemiyle entegre edilir.
   - Kredi kartı bilgileri asla sunucuda tutulmaz (PCI-DSS uyumu).
   - Yalnızca doğrulanmış webhook imzası ile rezervasyon `CONFIRMED` yapılır; başarı dönüş URL'si tek başına ödeme kanıtı sayılmaz.
3. **İptal ve İade Kuralları:**
   - **Maç Günü İptal:** Kesinlikle kapatılmıştır (UI ve Backend API seviyesinde 403 Forbidden döner). Maç günü kaporası ödenmiş rezervasyonlar kesinleşmiş sayılır.
   - **Maçtan 24+ Saat Önce İptal:** Kullanıcı arayüz üzerinden tek tıkla iptal edebilir. Kapora iadesi işletme politikasına göre (otomatik iade veya kupon/bakiye tanımlama) gerçekleştirilir.

---

## 6. Bekleme Listesi (Yedek Takım) Sistemi
1. `DEPOSIT_PENDING` durumundaki bir slota diğer takımlar "Sıraya Gir" butonu ile talep bırakabilir (Slot başına maks. 3 talep).
2. Asıl rezervasyonun 15 dakikalık süresi dolarsa:
   - Rezervasyon atomik olarak iptal edilir.
   - Bekleme listesindeki ilk sıradaki takıma SMS/bildirim ile ödeme bağlantısı gönderilir.
   - Sıradaki takıma **10 dakika** süre verilir; bu süre zarfında slot sadece bu takıma özel kilitlenir.
   - Ödeme tamamlanmazsa hak bir sonraki yedek takıma geçer.

---

## 7. KVKK ve Veri Koruma Prensipleri
- Kullanıcıdan yalnızca rezervasyon ve iletişim için gerekli asgari veri (Ad, Soyad, Telefon, E-posta) toplanır.
- Kayıt ve rezervasyon formlarında açık rıza ve aydınlatma metni onay kutuları yer alır.
- Sistem loglarında şifre, kart bilgisi veya hassas kişisel veri maskelenir.
- Müşterinin hesap kapatma ve verilerinin silinmesini/anonimleştirilmesini talep etme hakkı korunur.

---

## 8. MVP ve Sonraki Sürümler Kapsamı

### Faz 0 — MVP Kapsamı (Öncelikli):
- Çoklu işletme (Multi-tenant) desteği.
- 12:00–05:00 seans motoru ve çakışma önleyici DB kilitleme (Database constraint + transaction).
- Slot tutma (5 dk hold) ve kapora ödeme akışı (15 dk timer).
- Maç günü iptal yasağı ve maçtan 24s önce iptal yönetimi.
- Bekleme listesi (Yedek sıra alma ve süre aşımında sıradakine teklif).
- İşletme yönetim paneli (Takvim, manuel bloklama, no-show/geldi takibi).
- Müşteri arayüzü (Arama, seans seçimi, rezervasyonlarım).
- E-posta / SMS bildirim motoru altyapısı.

### Sonraki Sürümler (Kapsam Dışı - Faz 14+):
- Rakip/takım bulma ve açık maç ilanları.
- Saha içi otomatik kamera/video kayıt izleme entegrasyonu.
- Dinamik/hava durumuna göre fiyatlandırma.
- Turnuva ve lig organizasyon modülü.

---

## 9. Faz Çıktısı Onayı
Bu belgedeki kararlar, Faz 1 (Mimari ve Proje İskeleti) ve Faz 2 (Veri Modeli) geliştirmelerine doğrudan temel teşkil eder. Bu kararlar doğrultusunda Faz 0 tamamlanmış sayılacaktır.
---

## 4. Rezervasyon Durum Makinesi (State Machine)

```
[Müşteri Slot Seçer]
        │
        ▼
     (HOLD) ──[5 dk içinde ödemeye geçilmezse]──► (EXPIRED / Serbest)
        │
   (Ödemeye Geç)
        │
        ▼
(DEPOSIT_PENDING) ──[15 dk kapora ödenmezse]──► (EXPIRED) ──► [Varsa Bekleme Listesine Teklif]
        │
   (Kapora Onayı)
        │
        ▼
   (CONFIRMED) ──[Maç günü öncesi iptal]──► (CANCELLED)
        │
   (Maç Zamanı)
   ┌────┴──────────────────────────┐
   ▼                               ▼
(COMPLETED)                     (NO_SHOW)
```

### Durum Açıklamaları:
- **`HOLD` (Geçici Kilit - 5 Dk):** Kullanıcı slotu seçtiğinde çakışmaları önlemek için slot 5 dakika geçici kilitlenir. Başka kullanıcı seçemez.
- **`DEPOSIT_PENDING` (Ödeme Bekleniyor - 15 Dk):** Yol haritasında geçen "revize" terimidir. Kullanıcı ödeme aşamasındadır. 15 dakika içinde kapora ödenmezse rezervasyon düşer.
- **`CONFIRMED` (Kesinleşti):** Kapora sanal POS webhook'u ile onaylandığı anda rezervasyon kesinleşir.
- **`EXPIRED` (Süre Aşımı):** Süresi içinde kapora ödenmeyen geçici kayıtlar. Slot anında serbest kalır veya bekleme listesine devredilir.
- **`CANCELLED` (İptal):** Müşteri veya yetkili tarafından iptal edilen rezervasyon.
- **`COMPLETED` (Tamamlandı):** Maçı başarıyla tamamlanan randevu.
- **`NO_SHOW` (Gelinmedi):** Sahaya gelinmediğinde işletme personeli tarafından işaretlenir.

---

## 5. Kapora, Ödeme ve İade Politikası
1. **Kapora Modeli:**
   - İşletme bazında konfigüre edilebilir: Seans tutarının belirli bir yüzdesi (varsayılan: **%30**) veya sabit tutar (örn: **500 TL**).
   - Kalan bakiye maç günü sahada nakit/kart ile tahsil edilir.
2. **Ödeme Altyapısı ve Güvenlik:**
   - Resmi sanal POS (Iyzico / PayTR / Mock Provider) iFrame/Hosted checkout yöntemiyle entegre edilir.
   - Kredi kartı bilgileri asla sunucuda tutulmaz (PCI-DSS uyumu).
   - Yalnızca doğrulanmış webhook imzası ile rezervasyon `CONFIRMED` yapılır; başarı dönüş URL'si tek başına ödeme kanıtı sayılmaz.
3. **İptal ve İade Kuralları:**
   - **Maç Günü İptal:** Kesinlikle kapatılmıştır (UI ve Backend API seviyesinde 403 Forbidden döner). Maç günü kaporası ödenmiş rezervasyonlar kesinleşmiş sayılır.
   - **Maçtan 24+ Saat Önce İptal:** Kullanıcı arayüz üzerinden tek tıkla iptal edebilir. Kapora iadesi işletme politikasına göre (otomatik iade veya kupon/bakiye tanımlama) gerçekleştirilir.

---

## 6. Bekleme Listesi (Yedek Takım) Sistemi
1. `DEPOSIT_PENDING` durumundaki bir slota diğer takımlar "Sıraya Gir" butonu ile talep bırakabilir (Slot başına maks. 3 talep).
2. Asıl rezervasyonun 15 dakikalık süresi dolarsa:
   - Rezervasyon atomik olarak iptal edilir.
   - Bekleme listesindeki ilk sıradaki takıma SMS/bildirim ile ödeme bağlantısı gönderilir.
   - Sıradaki takıma **10 dakika** süre verilir; bu süre zarfında slot sadece bu takıma özel kilitlenir.
   - Ödeme tamamlanmazsa hak bir sonraki yedek takıma geçer.

---

## 7. KVKK ve Veri Koruma Prensipleri
- Kullanıcıdan yalnızca rezervasyon ve iletişim için gerekli asgari veri (Ad, Soyad, Telefon, E-posta) toplanır.
- Kayıt ve rezervasyon formlarında açık rıza ve aydınlatma metni onay kutuları yer alır.
- Sistem loglarında şifre, kart bilgisi veya hassas kişisel veri maskelenir.
- Müşterinin hesap kapatma ve verilerinin silinmesini/anonimleştirilmesini talep etme hakkı korunur.

---

## 8. MVP ve Sonraki Sürümler Kapsamı

### Faz 0 — MVP Kapsamı (Öncelikli):
- Çoklu işletme (Multi-tenant) desteği.
- 12:00–05:00 seans motoru ve çakışma önleyici DB kilitleme (Database constraint + transaction).
- Slot tutma (5 dk hold) ve kapora ödeme akışı (15 dk timer).
- Maç günü iptal yasağı ve maçtan 24s önce iptal yönetimi.
- Bekleme listesi (Yedek sıra alma ve süre aşımında sıradakine teklif).
- İşletme yönetim paneli (Takvim, manuel bloklama, no-show/geldi takibi).
- Müşteri arayüzü (Arama, seans seçimi, rezervasyonlarım).
- E-posta / SMS bildirim motoru altyapısı.

### Sonraki Sürümler (Kapsam Dışı - Faz 14+):
- Rakip/takım bulma ve açık maç ilanları.
- Saha içi otomatik kamera/video kayıt izleme entegrasyonu.
- Dinamik/hava durumuna göre fiyatlandırma.
- Turnuva ve lig organizasyon modülü.

---

## 9. Faz Çıktısı Onayı
Bu belgedeki kararlar, Faz 1 (Mimari ve Proje İskeleti) ve Faz 2 (Veri Modeli) geliştirmelerine doğrudan temel teşkil eder. Bu kararlar doğrultusunda Faz 0 tamamlanmış sayılacaktır.
