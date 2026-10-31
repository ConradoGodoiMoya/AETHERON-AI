import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Michroma } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });
// Wide geometric face matching the AETHERON wordmark.
const brand = Michroma({ subsets: ["latin"], weight: "400", variable: "--font-brand", display: "swap" });

export const metadata: Metadata = {
  title: "AETHERON OS · Integrated Technologies & Robotics",
  description: "Construa SaaS, firmware e CAD 3D em um único ecossistema autônomo: o Aetheron OS.",
  icons: { icon: "/brand/aetheron-symbol.png" },
};

export const viewport: Viewport = {
  themeColor: "#08090C",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${jetbrains.variable} ${brand.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
