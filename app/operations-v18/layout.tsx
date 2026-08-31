import type { Metadata } from "next";

import "../operational-capture/operational-capture.css";

export const metadata: Metadata = {
  title: "عملیات | پارساکار",
  description: "فضای یکپارچه پذیرش خودرو، دستورکار، قطعات و پیگیری عملیات",
};

export default function ScopedOperationsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="capture-scope">{children}</div>;
}
