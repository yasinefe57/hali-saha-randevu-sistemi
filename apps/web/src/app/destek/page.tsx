"use client";

import { useState } from "react";

const FAQ_ITEMS = [
  {
    question: "Rezervasyon için ne kadar kapora ödemem gerekiyor?",
    answer:
      "Kapora tutarı işletmeye göre değişir; ödeme adımından önce toplam tutar, kapora miktarı ve iptal koşulları açıkça gösterilir.",
  },
  {
    question: "Rezervasyonumu nasıl iptal edebilirim?",
    answer:
      "Rezervasyonlarım sayfasından ilgili randevuyu seçip iptal talebi oluşturabilirsiniz. İptal kuralları işletme politikasına göre uygulanır.",
  },
  {
    question: "İstediğim saat doluysa ne yapabilirim?",
    answer:
      "Saha takviminde dolu saatler için bekleme listesine katılabilirsiniz. Yer açıldığında size otomatik bildirim gönderilir.",
  },
  {
    question: "Mobil cihazdan ödeme yapabilir miyim?",
    answer:
      "Evet. Tüm rezervasyon ve kapora ödeme akışı mobil cihazlarla tam uyumlu çalışır.",
  },
];

export default function DestekPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState("genel");
  const [message, setMessage] = useState("");
  const [rating, setRating] = useState("5");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitted(false);

    if (!name.trim()) {
      setError("Lütfen adınızı ve soyadınızı girin.");
      return;
    }
    if (!email.trim() || !email.includes("@")) {
      setError("Lütfen geçerli bir e-posta adresi girin.");
      return;
    }
    if (message.trim().length < 10) {
      setError("Mesajınız en az 10 karakter olmalıdır.");
      return;
    }

    setSubmitting(true);
    setTimeout(() => {
      setSubmitting(false);
      setSubmitted(true);
      setMessage("");
    }, 250);
  }

  return (
    <main style={{ padding: "1.5rem 1rem", maxWidth: 820, margin: "0 auto" }}>
      <h1>Destek, İletişim ve Sıkça Sorulan Sorular</h1>
      <p style={{ color: "#475569" }}>
        Rezervasyon, kapora, iptal koşulları veya platform deneyimi hakkında sorularınız için aşağıdan
        yanıtlara ulaşabilir ya da bize geri bildirim gönderebilirsiniz.
      </p>

      <section aria-labelledby="sss-heading" style={{ marginTop: "2rem" }}>
        <h2 id="sss-heading">Sıkça Sorulan Sorular</h2>
        <div style={{ display: "grid", gap: "0.75rem", marginTop: "1rem" }}>
          {FAQ_ITEMS.map((item) => (
            <details
              key={item.question}
              style={{
                background: "#ffffff",
                border: "1px solid #cbd5e1",
                borderRadius: "0.5rem",
                padding: "0.875rem 1rem",
              }}
            >
              <summary style={{ fontWeight: 600, cursor: "pointer" }}>{item.question}</summary>
              <p style={{ marginTop: "0.5rem", marginBottom: 0, color: "#334155" }}>{item.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="iletisim-heading" style={{ marginTop: "2.5rem" }}>
        <h2 id="iletisim-heading">İletişim ve Kullanılabilirlik Geri Bildirimi</h2>
        <form
          onSubmit={handleSubmit}
          noValidate
          style={{
            display: "grid",
            gap: "1rem",
            marginTop: "1rem",
            background: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: "0.5rem",
            padding: "1.25rem",
          }}
        >
          {error && (
            <div
              role="alert"
              style={{
                background: "#fef2f2",
                color: "#b91c1c",
                border: "1px solid #fecaca",
                padding: "0.75rem",
                borderRadius: "0.375rem",
              }}
            >
              {error}
            </div>
          )}

          {submitted && (
            <div
              role="status"
              aria-live="polite"
              style={{
                background: "#f0fdf4",
                color: "#166534",
                border: "1px solid #bbf7d0",
                padding: "0.75rem",
                borderRadius: "0.375rem",
              }}
            >
              Talebiniz ve geri bildiriminiz alındı. En kısa sürede dönüş yapılacaktır.
            </div>
          )}

          <div>
            <label htmlFor="support-name" style={{ display: "block", fontWeight: 600, marginBottom: "0.25rem" }}>
              Ad Soyad
            </label>
            <input
              id="support-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ width: "100%", padding: "0.5rem", borderRadius: "0.375rem", border: "1px solid #cbd5e1" }}
              required
            />
          </div>

          <div>
            <label htmlFor="support-email" style={{ display: "block", fontWeight: 600, marginBottom: "0.25rem" }}>
              E-posta
            </label>
            <input
              id="support-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ width: "100%", padding: "0.5rem", borderRadius: "0.375rem", border: "1px solid #cbd5e1" }}
              required
            />
          </div>

          <div>
            <label htmlFor="support-topic" style={{ display: "block", fontWeight: 600, marginBottom: "0.25rem" }}>
              Konu
            </label>
            <select
              id="support-topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              style={{ width: "100%", padding: "0.5rem", borderRadius: "0.375rem", border: "1px solid #cbd5e1" }}
            >
              <option value="genel">Genel Destek</option>
              <option value="rezervasyon">Rezervasyon / İptal</option>
              <option value="odeme">Kapora / Ödeme</option>
              <option value="geri-bildirim">Kullanılabilirlik Geri Bildirimi</option>
            </select>
          </div>

          <div>
            <label htmlFor="support-rating" style={{ display: "block", fontWeight: 600, marginBottom: "0.25rem" }}>
              Deneyim Puanı (1-5)
            </label>
            <select
              id="support-rating"
              value={rating}
              onChange={(e) => setRating(e.target.value)}
              style={{ width: "100%", padding: "0.5rem", borderRadius: "0.375rem", border: "1px solid #cbd5e1" }}
            >
              <option value="5">5 - Çok İyi</option>
              <option value="4">4 - İyi</option>
              <option value="3">3 - Orta</option>
              <option value="2">2 - Geliştirilmeli</option>
              <option value="1">1 - Kötü</option>
            </select>
          </div>

          <div>
            <label htmlFor="support-message" style={{ display: "block", fontWeight: 600, marginBottom: "0.25rem" }}>
              Mesajınız
            </label>
            <textarea
              id="support-message"
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              style={{ width: "100%", padding: "0.5rem", borderRadius: "0.375rem", border: "1px solid #cbd5e1" }}
              required
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            style={{
              background: "#15803d",
              color: "#ffffff",
              border: "none",
              padding: "0.65rem 1.25rem",
              borderRadius: "0.375rem",
              fontWeight: 600,
              cursor: submitting ? "wait" : "pointer",
              justifySelf: "start",
            }}
          >
            {submitting ? "Gönderiliyor..." : "Gönder"}
          </button>
        </form>
      </section>
    </main>
  );
}
