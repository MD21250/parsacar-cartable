"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type FormEvent } from "react";

const subscribeHydration = () => () => {};

export default function PasswordChangePage() {
  const router = useRouter();
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get("currentPassword") || "");
    const nextPassword = String(form.get("nextPassword") || "");
    const repeatPassword = String(form.get("repeatPassword") || "");
    if (nextPassword !== repeatPassword) { setError("تکرار رمز جدید یکسان نیست"); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ currentPassword, nextPassword }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string; landingPath?: string };
      if (!response.ok) throw new Error(payload?.error || "تغییر رمز کامل نشد");
      router.replace(payload.landingPath || "/operations-v18");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تغییر رمز کامل نشد");
      setBusy(false);
    }
  };
  return <main className="password-change-page"><section><Image src="/parsacar-logo.jpg" alt="نشان پارساکار" width={58} height={58} unoptimized/><p>سامانه داخلی پارساکار</p><h1>تغییر رمز موقت</h1><span>برای ورود به فضای عملیات، یک رمز شخصی و دست‌کم ۱۲ نویسه‌ای انتخاب کنید.</span><form onSubmit={submit}><label><b>رمز موقت</b><input name="currentPassword" type="password" autoComplete="current-password" disabled={!hydrated} required/></label><label><b>رمز جدید</b><input name="nextPassword" type="password" autoComplete="new-password" minLength={12} disabled={!hydrated} required/></label><label><b>تکرار رمز جدید</b><input name="repeatPassword" type="password" autoComplete="new-password" minLength={12} disabled={!hydrated} required/></label>{error ? <div role="alert">{error}</div> : null}<button disabled={!hydrated || busy}>{!hydrated ? "در حال آماده‌سازی…" : busy ? "در حال ثبت امن…" : "ثبت رمز و ورود به عملیات"}</button></form></section></main>;
}
