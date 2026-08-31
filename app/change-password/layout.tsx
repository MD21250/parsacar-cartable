import type { Metadata } from "next";

import "./password-change.css";

export const metadata: Metadata = {
  title: "تغییر رمز ورود | پارساکار",
  description: "تغییر امن رمز موقت حساب عملیات",
};

export default function PasswordChangeLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="password-change-scope">{children}</div>;
}

