import type { Metadata } from "next";
import "./globals.css";
import { PwaInstallPrompt } from "./pwa-install-prompt";

export const metadata: Metadata = {
  title: "کارتابل پارساکار",
  description:
    "سامانه یکپارچه عملیات، وظایف، خودروها، اسناد و کنترل مالی پارساکار",
  manifest: "/manifest-v18.webmanifest",
  appleWebApp: {
    capable: true,
    title: "کارتابل پارساکار",
    statusBarStyle: "default",
  },
  other: {
    "codex-preview": "development",
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
    apple: "/apple-touch-icon.png",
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
