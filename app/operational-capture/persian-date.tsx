"use client";

import { useMemo, useState } from "react";

const TEHRAN_TIME_ZONE = "Asia/Tehran";
const persianPartsFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-latn", {
  timeZone: TEHRAN_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
});
const displayFormatter = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  timeZone: TEHRAN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const faDigits = "۰۱۲۳۴۵۶۷۸۹";
export const toPersianDigits = (value: string | number) => String(value).replace(/\d/g, (digit) => faDigits[Number(digit)]);
export const toLatinDigits = (value: unknown) => String(value ?? "")
  .replace(/[۰-۹]/g, (digit) => String(faDigits.indexOf(digit)))
  .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));

function parts(date: Date) {
  const result = Object.fromEntries(persianPartsFormatter.formatToParts(date)
    .filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
  return { year: result.year, month: result.month, day: result.day };
}

function gregorianDateForJalali(year: number, month: number, day: number) {
  const start = Date.UTC(year + 621, 1, 20, 12);
  for (let offset = 0; offset < 400; offset += 1) {
    const candidate = new Date(start + offset * 86_400_000);
    const candidateParts = parts(candidate);
    if (candidateParts.year === year && candidateParts.month === month && candidateParts.day === day) return candidate;
  }
  return null;
}

export function jalaliDateTimeToIso(value: unknown, field = "تاریخ") {
  const normalized = toLatinDigits(value).trim().replace(/[-.]/g, "/").replace(/\s+/g, " ");
  const match = normalized.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (!match) throw new Error(`${field} را به شکل ۱۴۰۵/۰۶/۰۹ ۱۴:۳۰ وارد کنید`);
  const [, rawYear, rawMonth, rawDay, rawHour = "0", rawMinute = "0"] = match;
  const year = Number(rawYear); const month = Number(rawMonth); const day = Number(rawDay);
  const hour = Number(rawHour); const minute = Number(rawMinute);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`${field} معتبر نیست`);
  }
  const gregorian = gregorianDateForJalali(year, month, day);
  if (!gregorian) throw new Error(`${field} معتبر نیست`);
  return new Date(Date.UTC(gregorian.getUTCFullYear(), gregorian.getUTCMonth(), gregorian.getUTCDate(), hour, minute) - 12_600_000).toISOString();
}

export function jalaliDateToIsoDate(value: unknown, field = "تاریخ") {
  return jalaliDateTimeToIso(`${String(value ?? "").trim()} 12:00`, field).slice(0, 10);
}

export function formatJalaliDateTime(value: string | Date = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "تاریخ نامعتبر";
  return displayFormatter.format(date).replace("،", "");
}

function editableValue(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const dateParts = parts(date);
  const timeParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TEHRAN_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(date);
  const hour = timeParts.find((part) => part.type === "hour")?.value || "00";
  const minute = timeParts.find((part) => part.type === "minute")?.value || "00";
  return toPersianDigits(`${dateParts.year}/${String(dateParts.month).padStart(2, "0")}/${String(dateParts.day).padStart(2, "0")} ${hour}:${minute}`);
}

function tehranClock(value: Date) {
  const timeParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TEHRAN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(value);
  return {
    hour: timeParts.find((part) => part.type === "hour")?.value || "00",
    minute: timeParts.find((part) => part.type === "minute")?.value || "00",
  };
}

function timeInputValue(value: string, maximum: number) {
  const digits = toLatinDigits(value).replace(/\D/g, "").slice(0, 2);
  if (!digits) return "";
  return Number(digits) <= maximum ? digits : String(maximum);
}

function confirmedTimePart(value: string, maximum: number) {
  const normalized = toLatinDigits(value).trim();
  if (!/^\d{1,2}$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return parsed >= 0 && parsed <= maximum ? String(parsed).padStart(2, "0") : null;
}

function monthLength(year: number, month: number) {
  for (let day = 31; day >= 29; day -= 1) if (gregorianDateForJalali(year, month, day)) return day;
  return month <= 6 ? 31 : 30;
}

const monthNames = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
const weekDays = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

export function PersianDateTimeField({ name, label, initial, required = true, optionalTime = false, dateOnly = false, startEmpty = false, initialValue, initialTimeIncluded, onValueChange, onConfirmed }: {
  name: string; label: string; initial: Date | string; required?: boolean; optionalTime?: boolean; dateOnly?: boolean;
  startEmpty?: boolean; initialValue?: string; initialTimeIncluded?: boolean;
  onValueChange?: (value: string) => void; onConfirmed?: (value: string) => void;
}) {
  const requestedInitial = initial instanceof Date ? initial : new Date(initial);
  const initialDate = Number.isNaN(requestedInitial.getTime()) ? new Date() : requestedInitial;
  const fallbackParts = parts(initialDate);
  const fallbackClock = tehranClock(initialDate);
  const normalizedExplicit = toLatinDigits(initialValue).trim().replace(/[-.]/g, "/").replace(/\s+/g, " ");
  const explicitMatch = normalizedExplicit.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/);
  const initialParts = explicitMatch
    ? { year: Number(explicitMatch[1]), month: Number(explicitMatch[2]), day: Number(explicitMatch[3]) }
    : fallbackParts;
  const initialClock = explicitMatch?.[4]
    ? { hour: explicitMatch[4].padStart(2, "0"), minute: explicitMatch[5] }
    : fallbackClock;
  const includeInitialTime = !dateOnly && (optionalTime ? Boolean(initialTimeIncluded ?? explicitMatch?.[4]) : true);
  const explicitDisplay = explicitMatch
    ? toPersianDigits(`${explicitMatch[1]}/${explicitMatch[2].padStart(2, "0")}/${explicitMatch[3].padStart(2, "0")}${includeInitialTime && explicitMatch[4] ? ` ${initialClock.hour}:${initialClock.minute}` : ""}`)
    : "";
  const [value, setValue] = useState(() => startEmpty ? "" : explicitDisplay
    || (includeInitialTime ? editableValue(initialDate) : editableValue(initialDate).split(" ")[0]));
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(initialParts.year);
  const [month, setMonth] = useState(initialParts.month);
  const [selectedDay, setSelectedDay] = useState(initialParts.day);
  const [hour, setHour] = useState(() => toLatinDigits(value).match(/\s(\d{1,2}):/)?.[1] || initialClock.hour);
  const [minute, setMinute] = useState(() => toLatinDigits(value).match(/:(\d{2})$/)?.[1] || initialClock.minute);
  const [includeTime, setIncludeTime] = useState(includeInitialTime);
  const firstDate = useMemo(() => gregorianDateForJalali(year, month, 1), [year, month]);
  const offset = firstDate ? (firstDate.getUTCDay() + 1) % 7 : 0;
  const days = useMemo(() => Array.from({ length: monthLength(year, month) }, (_, index) => index + 1), [year, month]);
  const confirmedHour = confirmedTimePart(hour, 23);
  const confirmedMinute = confirmedTimePart(minute, 59);
  const timeIsValid = !includeTime || Boolean(confirmedHour && confirmedMinute);
  const moveMonth = (delta: number) => {
    const next = month + delta;
    if (next < 1) { setYear((current) => current - 1); setMonth(12); }
    else if (next > 12) { setYear((current) => current + 1); setMonth(1); }
    else setMonth(next);
    setSelectedDay(1);
  };
  const confirm = () => {
    if (!timeIsValid) return;
    const next = `${year}/${String(month).padStart(2, "0")}/${String(selectedDay).padStart(2, "0")}${includeTime ? ` ${confirmedHour}:${confirmedMinute}` : ""}`;
    const confirmed = toPersianDigits(next);
    setValue(confirmed);
    onValueChange?.(confirmed);
    onConfirmed?.(confirmed);
    setOpen(false);
  };
  return <label className="persian-date-field"><span>{label}</span><span className="persian-date-control"><input name={name} value={value} onChange={(event) => { setValue(event.target.value); onValueChange?.(event.target.value); }} inputMode="numeric" dir="ltr" required={required} aria-describedby={`${name}-hint`}/><button type="button" onClick={() => setOpen(true)} aria-label={`باز کردن تقویم ${label}`}>تقویم</button></span><small id={`${name}-hint`}>{dateOnly ? "تاریخ شمسی" : optionalTime ? "تاریخ شمسی؛ ساعت اختیاری و به وقت تهران" : "تاریخ شمسی و ساعت تهران"}</small>{open ? <div className="persian-calendar-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}><section className="persian-calendar" role="dialog" aria-modal="true" aria-label={label} onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}><header><button type="button" onClick={() => moveMonth(-1)}>ماه قبل</button><b>{monthNames[month - 1]} {toPersianDigits(year)}</b><button type="button" onClick={() => moveMonth(1)}>ماه بعد</button></header><div className="persian-weekdays">{weekDays.map((dayName) => <span key={dayName}>{dayName}</span>)}</div><div className="persian-days">{Array.from({ length: offset }, (_, index) => <span key={`blank-${index}`}/>) }{days.map((day) => <button type="button" className={day === selectedDay ? "is-selected" : ""} key={day} onClick={() => setSelectedDay(day)}>{toPersianDigits(day)}</button>)}</div>{optionalTime && !dateOnly ? <label className="optional-time-toggle"><input type="checkbox" checked={includeTime} onChange={(event) => setIncludeTime(event.target.checked)}/><span>ثبت ساعت ورود</span></label> : null}{includeTime ? <div className="persian-time" role="group" aria-label="ساعت ورود به وقت تهران"><label><span>ساعت</span><input type="text" inputMode="numeric" autoComplete="off" maxLength={2} value={toPersianDigits(hour)} onChange={(event) => setHour(timeInputValue(event.target.value, 23))} onBlur={() => { const next = confirmedTimePart(hour, 23); if (next) setHour(next); }} aria-label="ساعت از صفر تا بیست‌وسه" aria-invalid={!confirmedHour}/></label><span aria-hidden="true">:</span><label><span>دقیقه</span><input type="text" inputMode="numeric" autoComplete="off" maxLength={2} value={toPersianDigits(minute)} onChange={(event) => setMinute(timeInputValue(event.target.value, 59))} onBlur={() => { const next = confirmedTimePart(minute, 59); if (next) setMinute(next); }} aria-label="دقیقه از صفر تا پنجاه‌ونه" aria-invalid={!confirmedMinute}/></label><div className="persian-time-shortcuts" aria-label="میانبر دقیقه">{[0, 15, 30, 45].map((item) => { const option = String(item).padStart(2, "0"); return <button type="button" key={item} className="secondary" aria-pressed={confirmedMinute === option} onClick={() => setMinute(option)}>{toPersianDigits(option)}</button>; })}</div>{!timeIsValid ? <small role="alert">ساعت باید ۰۰ تا ۲۳ و دقیقه باید ۰۰ تا ۵۹ باشد.</small> : <small>به وقت تهران؛ دقیقه با گام یک‌دقیقه قابل واردکردن است.</small>}</div> : null}<footer><button type="button" className="secondary" onClick={() => setOpen(false)}>انصراف</button><button type="button" className="primary" onClick={confirm} disabled={!timeIsValid}>انتخاب تاریخ</button></footer></section></div> : null}</label>;
}
