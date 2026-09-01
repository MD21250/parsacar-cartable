"use client";

import type { FormEvent } from "react";

export type IranianPlateParts = {
  serial: string;
  letter: string;
  middle: string;
  iranCode: string;
};

export const IRANIAN_PLATE_LETTERS = [
  "ب", "ج", "د", "س", "ش", "ص", "ط", "ع", "ق", "ل", "م", "ن", "و", "ه", "ی", "الف", "D",
] as const;

const latinDigits = (value: unknown) => String(value ?? "")
  .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
  .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));

const fieldName = (prefix: string, suffix: "Serial" | "Letter" | "Middle" | "IranCode") => `${prefix}${suffix}`;

export function iranianPlatePartsFromForm(form: FormData, prefix = "plate"): IranianPlateParts {
  return {
    serial: latinDigits(form.get(fieldName(prefix, "Serial"))).trim(),
    letter: String(form.get(fieldName(prefix, "Letter")) || "").trim(),
    middle: latinDigits(form.get(fieldName(prefix, "Middle"))).trim(),
    iranCode: latinDigits(form.get(fieldName(prefix, "IranCode"))).trim(),
  };
}

export function iranianPlateValue(parts: IranianPlateParts) {
  return `${parts.serial} ${parts.letter} ${parts.middle} ایران ${parts.iranCode}`.trim();
}

export function parseIranianPlateParts(value: unknown): IranianPlateParts | null {
  const normalized = latinDigits(value).replace(/\s+/g, " ").trim();
  const letter = "([\u0600-\u06FF]+|[A-Za-z])";
  const visual = normalized.match(new RegExp(`^(\\d{2})\\s*${letter}\\s*(\\d{3})\\s*ایران\\s*(\\d{2})$`, "u"));
  if (visual) return { serial: visual[1], letter: visual[2].toUpperCase(), middle: visual[3], iranCode: visual[4] };
  const stored = normalized.match(new RegExp(`^(\\d{2})\\s*ایران\\s*(\\d{3})\\s*${letter}\\s*(\\d{2})$`, "u"));
  if (stored) return { serial: stored[4], letter: stored[3].toUpperCase(), middle: stored[2], iranCode: stored[1] };
  return null;
}

function numericInput(event: FormEvent<HTMLInputElement>, maxLength: number) {
  event.currentTarget.value = latinDigits(event.currentTarget.value).replace(/\D/g, "").slice(0, maxLength);
}

export function IranianPlateField({ prefix = "plate", required = true, legend = "پلاک ایران", initial }: {
  prefix?: string;
  required?: boolean;
  legend?: string;
  initial?: Partial<IranianPlateParts>;
}) {
  const numericPattern = (length: number) => required ? `[0-9۰-۹٠-٩]{${length}}` : `[0-9۰-۹٠-٩]{0,${length}}`;
  return <fieldset className="iranian-plate-field wide">
    <legend>{legend}</legend>
    <div className="iranian-plate" dir="ltr">
      <span className="iran-mark" aria-hidden="true"><b>IR</b><small>ایران</small></span>
      <label><input name={fieldName(prefix, "Serial")} defaultValue={initial?.serial || ""} required={required} inputMode="numeric" maxLength={2} pattern={numericPattern(2)} placeholder="دو رقم" onInput={(event) => numericInput(event, 2)} aria-label="دو رقم پلاک"/></label>
      <label><select name={fieldName(prefix, "Letter")} required={required} defaultValue={initial?.letter || ""} aria-label="حرف پلاک"><option value="">حرف</option>{IRANIAN_PLATE_LETTERS.map((letter) => <option key={letter} value={letter}>{letter}</option>)}</select></label>
      <label><input name={fieldName(prefix, "Middle")} defaultValue={initial?.middle || ""} required={required} inputMode="numeric" maxLength={3} pattern={numericPattern(3)} placeholder="سه رقم" onInput={(event) => numericInput(event, 3)} aria-label="سه رقم پلاک"/></label>
      <label className="iran-code-field"><input name={fieldName(prefix, "IranCode")} defaultValue={initial?.iranCode || ""} required={required} inputMode="numeric" maxLength={2} pattern={numericPattern(2)} placeholder="ایران" onInput={(event) => numericInput(event, 2)} aria-label="کد ایران"/></label>
    </div>
  </fieldset>;
}

export function IranianPlateDisplay({ value }: { value: string | null | undefined }) {
  const parts = parseIranianPlateParts(value);
  if (!parts) return <b className="plate-fallback">{value || "ثبت نشده"}</b>;
  return <span className="iranian-plate is-display" dir="ltr" aria-label={`پلاک ${value}`}>
    <span className="iran-mark" aria-hidden="true"><b>IR</b><small>ایران</small></span>
    <b>{parts.serial}</b>
    <b>{parts.letter}</b>
    <b>{parts.middle}</b>
    <span className="iran-code-display"><small>ایران</small><b>{parts.iranCode}</b></span>
  </span>;
}
