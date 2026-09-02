"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type PromptMode = "hidden" | "android" | "ios";

const DISMISSED_AT_KEY = "parsacar-pwa-install-dismissed-at";
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

function isStandalone() {
  const mobileNavigator = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || mobileNavigator.standalone === true;
}

function isIos() {
  return /iPad|iPhone|iPod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isMobileDevice() {
  const mobileNavigator = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  return mobileNavigator.userAgentData?.mobile === true
    || isIos()
    || /Android|Mobile/i.test(navigator.userAgent);
}

function recentlyDismissed() {
  try {
    const dismissedAt = Number(window.localStorage.getItem(DISMISSED_AT_KEY) || 0);
    return Number.isFinite(dismissedAt) && Date.now() - dismissedAt < DISMISS_FOR_MS;
  } catch {
    return false;
  }
}

function rememberDismissal() {
  try {
    window.localStorage.setItem(DISMISSED_AT_KEY, String(Date.now()));
  } catch {
    // A blocked storage API must not block dismissal.
  }
}

export function PwaInstallPrompt() {
  const [mode, setMode] = useState<PromptMode>("hidden");
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (isStandalone() || !isMobileDevice() || recentlyDismissed()) return;

    const onInstallable = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
      setMode("android");
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setMode("hidden");
    };

    window.addEventListener("beforeinstallprompt", onInstallable);
    window.addEventListener("appinstalled", onInstalled);
    const iosTimer = isIos() ? window.setTimeout(() => setMode("ios"), 0) : null;

    if ("serviceWorker" in navigator && window.location.protocol === "https:") {
      void navigator.serviceWorker.register("/sw-v18.js?release=20.3", {
        scope: "/",
        updateViaCache: "none",
      }).catch(() => undefined);
    }

    return () => {
      if (iosTimer != null) window.clearTimeout(iosTimer);
      window.removeEventListener("beforeinstallprompt", onInstallable);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = () => {
    rememberDismissal();
    setMode("hidden");
  };

  const install = async () => {
    if (!installPrompt || installing) return;
    setInstalling(true);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (choice.outcome === "accepted") setMode("hidden");
      else dismiss();
    } finally {
      setInstalling(false);
    }
  };

  if (mode === "hidden") return null;

  return (
    <aside className="pwa-install-notice" role="dialog" aria-modal="false" aria-labelledby="pwa-install-title">
      <button className="pwa-install-close" type="button" onClick={dismiss} aria-label="بستن پیشنهاد نصب">×</button>
      <Image src="/pwa/icon-192.png" width="52" height="52" alt="" aria-hidden="true" unoptimized />
      <div className="pwa-install-copy">
        <strong id="pwa-install-title">نصب کارتابل پارساکار</strong>
        {mode === "android" ? (
          <p>برای دسترسی سریع‌تر، کارتابل پارساکار را روی گوشی نصب کنید.</p>
        ) : (
          <p>در Safari دکمه اشتراک‌گذاری را بزنید، سپس «افزودن به صفحه اصلی» و «افزودن» را انتخاب کنید.</p>
        )}
      </div>
      <div className="pwa-install-actions">
        {mode === "android" ? (
          <button type="button" className="pwa-install-primary" disabled={installing} onClick={() => void install()}>
            {installing ? "در حال بازکردن…" : "نصب برنامه"}
          </button>
        ) : (
          <button type="button" className="pwa-install-primary" onClick={dismiss}>متوجه شدم</button>
        )}
        <button type="button" className="pwa-install-secondary" onClick={dismiss}>فعلاً نه</button>
      </div>
    </aside>
  );
}
