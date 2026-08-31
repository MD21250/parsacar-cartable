import type { Metadata } from "next";

import "../operational-capture/operational-capture.css";

export const metadata: Metadata = {
  title: "مرکز اقدام خودرو | پارساکار",
  description: "فضای یکپارچه پذیرش خودرو، دستورکار و پیگیری عملیات",
};

export default function VehicleActionCenterLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="capture-scope">{children}</div>;
}
