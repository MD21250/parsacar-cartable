import type { Metadata } from "next";

import "./operational-capture.css";

export const metadata: Metadata = {
  title: "عملیات | پارساکار",
  description: "فضای یکپارچه پذیرش خودرو، دستورکار، قطعات و پیگیری عملیات",
  manifest: "/manifest-v18.webmanifest?release=20.3",
};

export default function OperationalCaptureLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="capture-scope">{children}</div>;
}
