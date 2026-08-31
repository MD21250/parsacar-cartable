import type { Metadata } from "next";

import "./ui-next.css";

export const metadata: Metadata = {
  title: "پارساکار | مرور رابط آینده",
  description: "نمونهٔ تعاملی مستقل برای مرور نسل بعدی رابط پارساکار",
};

export default function UiNextLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="ui-next-scope">{children}</div>;
}
