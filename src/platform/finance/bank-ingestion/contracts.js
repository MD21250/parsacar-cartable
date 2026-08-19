const OFFSET_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const IDENTIFIER_TYPE = /^[a-z][a-z0-9_]{2,63}$/;

export const BANK_INGESTION_CONTRACT_VERSION = "bank-ingestion.v2.slice-1";

export class BankIngestionError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = "BankIngestionError";
    this.code = code;
    this.disposition = "reject_import";
    this.details = details;
  }
}

export function rejectImport(code, message, details = undefined) {
  throw new BankIngestionError(code, message, details);
}

export function requireNonEmptyString(value, code, field, maxLength = 512) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized || normalized.length > maxLength) {
    rejectImport(code, `${field} must be a non-empty string`, { field });
  }
  return normalized;
}

export function isOffsetInstant(value) {
  return OFFSET_INSTANT.test(String(value || "")) && Number.isFinite(Date.parse(value));
}

export function requireOffsetInstant(value, code, field) {
  if (!isOffsetInstant(value)) rejectImport(code, `${field} must be an offset-aware instant`, { field });
  return value;
}

export function isDateOnly(value) {
  if (!DATE_ONLY.test(String(value || ""))) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function requireDateOnly(value, code, field) {
  if (!isDateOnly(value)) rejectImport(code, `${field} must be a valid ISO date`, { field });
  return value;
}

function normalizeDigits(value) {
  return value
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 1632));
}

export function normalizeAccountIdentifier(reference) {
  if (!reference || typeof reference !== "object" || Array.isArray(reference)) {
    rejectImport("ACCOUNT_REFERENCE_REQUIRED", "account reference is required");
  }
  const type = requireNonEmptyString(
    reference.type,
    "ACCOUNT_REFERENCE_TYPE_REQUIRED",
    "accountReference.type",
    64,
  ).toLowerCase();
  if (!IDENTIFIER_TYPE.test(type)) {
    rejectImport("ACCOUNT_REFERENCE_TYPE_INVALID", "account reference type is invalid", { type });
  }
  const value = normalizeDigits(requireNonEmptyString(
    reference.value,
    "ACCOUNT_REFERENCE_VALUE_REQUIRED",
    "accountReference.value",
    256,
  ))
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[\s\-–—_]+/g, "");
  if (!value) rejectImport("ACCOUNT_REFERENCE_VALUE_INVALID", "account reference value is invalid");
  return Object.freeze({ type, value });
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]),
    );
  }
  return value;
}

export function stableStringify(value) {
  return JSON.stringify(canonicalize(value));
}

function asBytes(value) {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  rejectImport("RAW_SOURCE_TYPE_UNSUPPORTED", "raw source must be text or bytes");
}

export async function sha256(value) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", asBytes(value));
  const hex = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `sha256:${hex}`;
}

export async function fingerprintAccountIdentifier(reference) {
  const normalized = normalizeAccountIdentifier(reference);
  return sha256(`${normalized.type}:${normalized.value}`);
}

export function defineParserAdapter(adapter) {
  if (!adapter || typeof adapter !== "object" || Array.isArray(adapter)) {
    rejectImport("PARSER_ADAPTER_INVALID", "parser adapter must be an object");
  }
  const name = requireNonEmptyString(adapter.name, "PARSER_NAME_REQUIRED", "parser.name", 128);
  const version = requireNonEmptyString(adapter.version, "PARSER_VERSION_REQUIRED", "parser.version", 64);
  if (typeof adapter.detect !== "function" || typeof adapter.parse !== "function") {
    rejectImport("PARSER_ADAPTER_INVALID", "parser adapter requires detect and parse functions", { name });
  }
  return Object.freeze({ name, version, detect: adapter.detect, parse: adapter.parse });
}

function dayNumber(value) {
  requireDateOnly(value, "COVERAGE_DATE_INVALID", "coverage date");
  return Math.floor(Date.parse(`${value}T00:00:00Z`) / 86_400_000);
}

function dateFromDay(day) {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

export function buildCoverageReport({
  financialAccountId,
  segments,
  expectedFrom,
  expectedThrough,
}) {
  const accountId = requireNonEmptyString(
    financialAccountId,
    "COVERAGE_ACCOUNT_REQUIRED",
    "financialAccountId",
    256,
  );
  const firstExpectedDay = dayNumber(expectedFrom);
  const lastExpectedDay = dayNumber(expectedThrough);
  if (lastExpectedDay < firstExpectedDay) {
    rejectImport("COVERAGE_RANGE_INVALID", "expectedThrough must not precede expectedFrom");
  }

  const normalized = (Array.isArray(segments) ? segments : [])
    .filter((segment) => segment?.financialAccountId === accountId)
    .map((segment) => {
      const start = dayNumber(segment.periodStart);
      const end = dayNumber(segment.periodEnd);
      if (end < start) rejectImport("COVERAGE_SEGMENT_INVALID", "coverage segment end precedes start");
      return {
        start,
        end,
        artifactHash: requireNonEmptyString(
          segment.artifactHash,
          "COVERAGE_ARTIFACT_HASH_REQUIRED",
          "segment.artifactHash",
          128,
        ),
        quality: segment.quality === "review_required" ? "review_required" : "parsed",
      };
    })
    .sort((left, right) => left.start - right.start
      || left.end - right.end
      || left.artifactHash.localeCompare(right.artifactHash));

  let overlapCount = 0;
  const merged = [];
  for (const segment of normalized) {
    const previous = merged.at(-1);
    if (!previous || segment.start > previous.end + 1) {
      merged.push({ start: segment.start, end: segment.end });
      continue;
    }
    if (segment.start <= previous.end) overlapCount += 1;
    previous.end = Math.max(previous.end, segment.end);
  }

  const gaps = [];
  let cursor = firstExpectedDay;
  for (const interval of merged) {
    const start = Math.max(interval.start, firstExpectedDay);
    const end = Math.min(interval.end, lastExpectedDay);
    if (end < firstExpectedDay || start > lastExpectedDay) continue;
    if (start > cursor) gaps.push({ from: dateFromDay(cursor), through: dateFromDay(start - 1) });
    cursor = Math.max(cursor, end + 1);
  }
  if (cursor <= lastExpectedDay) {
    gaps.push({ from: dateFromDay(cursor), through: dateFromDay(lastExpectedDay) });
  }

  const reviewRequired = normalized.some((segment) => segment.quality === "review_required");
  const coveredThrough = merged.length === 0 ? null : dateFromDay(merged.at(-1).end);
  const status = gaps.length === 0 && !reviewRequired ? "complete" : "qualified";
  return Object.freeze({
    contractVersion: BANK_INGESTION_CONTRACT_VERSION,
    financialAccountId: accountId,
    expectedFrom,
    expectedThrough,
    status,
    qualifier: status === "complete" ? null : "incomplete_or_review_required_statement_coverage",
    coveredThrough,
    stale: coveredThrough == null || dayNumber(coveredThrough) < lastExpectedDay,
    overlapCount,
    intervals: Object.freeze(merged.map((interval) => Object.freeze({
      from: dateFromDay(interval.start),
      through: dateFromDay(interval.end),
    }))),
    gaps: Object.freeze(gaps.map(Object.freeze)),
    reviewRequired,
  });
}
