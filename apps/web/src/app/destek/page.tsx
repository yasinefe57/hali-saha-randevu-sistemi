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
    <main className="page-shell" style={{ maxWidth: 880 }}>
      <div className="section-eyebrow">Yardım Merkezi</div>
      <h1 style={{ margin: "0 0 0.5rem", fontSize: "2rem" }}>
        Destek, İletişim ve Sıkça Sorulan Sorular
      </h1>
      <p style={{ color: "var(--text-muted)", maxWidth: 680 }}>
        Rezervasyon, kapora, iptal koşulları veya platform deneyimi hakkında sorularınız için aşağıdan
        yanıtlara ulaşabilir ya da bize geri bildirim gönderebilirsiniz.
      </p>

      <section aria-labelledby="sss-heading" style={{ marginTop: "2rem" }}>
        <h2 id="sss-heading" style={{ fontSize: "1.35rem", marginBottom: "1rem" }}>
          Sıkça Sorulan Sorular
        </h2>
        <div style={{ display: "grid", gap: "0.75rem" }}>
          {FAQ_ITEMS.map((item) => (
            <details key={item.question} className="faq-item">
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="iletisim-heading" style={{ marginTop: "2.5rem" }}>
        <h2 id="iletisim-heading" style={{ fontSize: "1.35rem", marginBottom: "1rem" }}>
          İletişim ve Kullanılabilirlik Geri Bildirimi
        </h2>
        <form onSubmit={handleSubmit} noValidate className="glass-card form-stack">
          {error && (
            <div role="alert" className="alert-error" style={{ marginBottom: 0 }}>
              {error}
            </div>
          )}

          {submitted && (
            <div role="status" aria-live="polite" className="alert-success" style={{ marginBottom: 0 }}>
              Talebiniz ve geri bildiriminiz alındı. En kısa sürede dönüş yapılacaktır.
            </div>
          )}

          <div className="form-field">
            <label htmlFor="support-name" className="form-label">
              Ad Soyad
            </label>
            <input
              id="support-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ width: "100%" }}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="support-email" className="form-label">
              E-posta
            </label>
            <input
              id="support-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ width: "100%" }}
              required
            />
          </div>

          <div className="form-field">
            <label htmlFor="support-topic" className="form-label">
              Konu
            </label>
            <select
              id="support-topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              style={{ width: "100%" }}
            >
              <option value="genel">Genel Destek</option>
              <option value="rezervasyon">Rezervasyon / İptal</option>
              <option value="odeme">Kapora / Ödeme</option>
              <option value="geri-bildirim">Kullanılabilirlik Geri Bildirimi</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="support-rating" className="form-label">
              Deneyim Puanı (1-5)
            </label>
            <select
              id="support-rating"
              value={rating}
              onChange={(e) => setRating(e.target.value)}
              style={{ width: "100%" }}
            >
              <option value="5">5 - Çok İyi</option>
              <option value="4">4 - İyi</option>
              <option value="3">3 - Orta</option>
              <option value="2">2 - Geliştirilmeli</option>
              <option value="1">1 - Kötü</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="support-message" className="form-label">
              Mesajınız
            </label>
            <textarea
              id="support-message"
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              style={{ width: "100%" }}
              required
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn btn-primary"
            style={{ justifySelf: "start", cursor: submitting ? "wait" : "pointer" }}
          >
            {submitting ? "Gönderiliyor..." : "Gönder"}
          </button>
        </form>
      </section>
    </main>
  );
}
