import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "旅遊行程排程與公休查核",
  description: "輸入機票、租車、住宿和想去的地方，自動排出順路的行程，並檢查每間店當天有沒有開。",
};
export const viewport: Viewport = {
  themeColor: "#0b3b45",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body className="antialiased">{children}</body>
    </html>
  );
}
