import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Halı Saha Randevu Platformu",
  description: "Çok işletmeli halı saha rezervasyon ve yönetim platformu",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}

