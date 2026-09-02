import type { Metadata } from "next";
import "./globals.css";
import { PwaInstallPrompt } from "./pwa-install-prompt";

export const metadata: Metadata = {
  title: "کارتابل پارساکار",
  description:
    "سامانه یکپارچه عملیات، وظایف، خودروها، اسناد و کنترل مالی پارساکار",
  manifest: "/manifest-v18.webmanifest?release=20.3",
  appleWebApp: {
    capable: true,
    title: "کارتابل پارساکار",
    statusBarStyle: "default",
  },
  other: {
    "codex-preview": "development",
  },
  icons: {
    icon: [
      { url: "/pwa/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/pwa/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: { url: "/pwa/favicon-64.png", sizes: "64x64", type: "image/png" },
    apple: { url: "/pwa/apple-touch-icon-180.png", sizes: "180x180", type: "image/png" },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl">
      <body>{children}<PwaInstallPrompt /></body>
    </html>
  );
}
