import {
  defineParserAdapter,
  isDateOnly,
  isOffsetInstant,
  rejectImport,
  sha256,
} from "../contracts.js";

const FORMAT_MARKER = "# format=parsacar-redacted-bank-statement-v1";
const HEADERS = Object.freeze([
  "source_row_id",
  "posting_at",
  "direction",
  "amount_rial",
  "bank_reference",
  "description",
  "counterparty_account_type",
  "counterparty_account_reference",
  "transfer_link_reference",
  "lineage_action",
  "related_source_row_id",
]);
const REQUIRED_METADATA = Object.freeze([
  "account_reference_type",
  "account_reference",
  "period_start",
  "period_end",
]);

function parseCsvLine(line, lineNumber, sourceRowOrdinal = undefined) {
  const location = Number.isSafeInteger(sourceRowOrdinal)
    ? { lineNumber, sourceRowOrdinal }
    : { lineNumber };
  const fields = [];
  let current = "";
  let quoted = false;
  let closedQuote = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      if (character === '"' && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        current += character;
      }
      continue;
    }
    if (character === '"') {
      if (current || closedQuote) {
        rejectImport("CSV_QUOTE_INVALID", "quote is only allowed at the start of a field", location);
      }
      quoted = true;
      continue;
    }
    if (character === ",") {
      fields.push(current);
      current = "";
      closedQuote = false;
      continue;
    }
    if (closedQuote) {
      rejectImport("CSV_TRAILING_CHARACTER", "quoted field has trailing characters", location);
    }
    current += character;
  }
  if (quoted) rejectImport("CSV_QUOTE_UNCLOSED", "quoted field is not closed", location);
  fields.push(current);
  return fields;
}

function parseMetadata(lines) {
  const metadata = {};
  let headerIndex = -1;
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.startsWith("# ")) {
      const separator = line.indexOf("=");
      if (separator < 3) {
        rejectImport("FORMAT_METADATA_INVALID", "statement metadata line is invalid", { lineNumber: index + 1 });
      }
      const key = line.slice(2, separator).trim();
      const value = line.slice(separator + 1).trim();
      if (key in metadata) {
        rejectImport("FORMAT_METADATA_DUPLICATE", "statement metadata key is duplicated", { key });
      }
      metadata[key] = value;
      continue;
    }
    headerIndex = index;
    break;
  }
  if (headerIndex < 0) rejectImport("FORMAT_HEADER_MISSING", "statement header row is missing");
  for (const key of REQUIRED_METADATA) {
    if (!metadata[key]) rejectImport("FORMAT_METADATA_MISSING", "required statement metadata is missing", { key });
  }
  if (!isDateOnly(metadata.period_start) || !isDateOnly(metadata.period_end)) {
    rejectImport("STATEMENT_PERIOD_INVALID", "statement period must use valid ISO dates");
  }
  if (metadata.period_end < metadata.period_start) {
    rejectImport("STATEMENT_PERIOD_INVALID", "statement period end precedes start");
  }
  return { metadata, headerIndex };
}

function validateRow(fields, lineNumber, sourceRowOrdinal, rawRowHash, period) {
  const row = Object.fromEntries(HEADERS.map((header, index) => [header, fields[index]?.trim() ?? ""]));
  const violations = [];
  if (!row.source_row_id || row.source_row_id.length > 256) violations.push("source_row_id");
  if (!isOffsetInstant(row.posting_at)) violations.push("posting_at");
  if (!(["inflow", "outflow"].includes(row.direction))) violations.push("direction");
  if (!/^[1-9]\d*$/.test(row.amount_rial) || !Number.isSafeInteger(Number(row.amount_rial))) {
    violations.push("amount_rial");
  }
  if (!(["posting", "correction", "reversal"].includes(row.lineage_action))) {
    violations.push("lineage_action");
  }
  if (row.lineage_action === "posting" && row.related_source_row_id) {
    violations.push("related_source_row_id_not_allowed");
  }
  if (row.lineage_action === "reversal" && !row.related_source_row_id) {
    violations.push("related_source_row_id_required");
  }
  if (row.lineage_action === "correction" && row.related_source_row_id !== row.source_row_id) {
    violations.push("correction_source_identity");
  }
  if (row.posting_at && (row.posting_at.slice(0, 10) < period.start || row.posting_at.slice(0, 10) > period.end)) {
    violations.push("posting_at_outside_statement_period");
  }
  const hasCounterpartyType = Boolean(row.counterparty_account_type);
  const hasCounterpartyValue = Boolean(row.counterparty_account_reference);
  if (hasCounterpartyType !== hasCounterpartyValue) violations.push("counterparty_account_reference_incomplete");
  if (violations.length > 0) {
    return {
      issue: Object.freeze({
        scope: "row",
        disposition: "review_required",
        code: "ROW_MALFORMED_OR_AMBIGUOUS",
        lineNumber,
        sourceRowOrdinal,
        sourceRowKey: row.source_row_id || null,
        sourceRowHash: rawRowHash,
        violations: Object.freeze(violations),
      }),
    };
  }
  return {
    row: Object.freeze({
      lineNumber,
      sourceRowOrdinal,
      sourceRowId: row.source_row_id,
      postingAt: row.posting_at,
      direction: row.direction,
      amountRial: Number(row.amount_rial),
      currency: "IRR",
      bankReference: row.bank_reference,
      sourceDescription: row.description,
      counterpartyAccountReference: hasCounterpartyType
        ? Object.freeze({ type: row.counterparty_account_type, value: row.counterparty_account_reference })
        : null,
      transferLinkReference: row.transfer_link_reference,
      lineageAction: row.lineage_action,
      relatedSourceRowId: row.related_source_row_id || null,
      sourceRowHash: rawRowHash,
    }),
  };
}

export const redactedDelimitedStatementV1 = defineParserAdapter({
  name: "parsacar.redacted-delimited-statement",
  version: "1.0.0",
  detect(rawText) {
    return rawText.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] === FORMAT_MARKER;
  },
  async parse(rawText) {
    const lines = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n");
    while (lines.at(-1) === "") lines.pop();
    if (lines[0] !== FORMAT_MARKER) {
      rejectImport("FORMAT_MARKER_INVALID", "statement format marker is invalid");
    }
    const { metadata, headerIndex } = parseMetadata(lines);
    const actualHeaders = parseCsvLine(lines[headerIndex], headerIndex + 1);
    if (actualHeaders.length !== HEADERS.length
      || actualHeaders.some((header, index) => header !== HEADERS[index])) {
      rejectImport("FORMAT_CHANGED", "statement headers do not match the deterministic adapter", {
        expectedHeaders: HEADERS,
        actualHeaders,
      });
    }
    const parsedRows = [];
    const issues = [];
    const sourceRowIds = new Set();
    let sourceRowOrdinal = 0;
    for (let index = headerIndex + 1; index < lines.length; index += 1) {
      if (!lines[index].trim()) continue;
      const currentSourceRowOrdinal = sourceRowOrdinal;
      sourceRowOrdinal += 1;
      const fields = parseCsvLine(lines[index], index + 1, currentSourceRowOrdinal);
      if (fields.length !== HEADERS.length) {
        issues.push(Object.freeze({
          scope: "row",
          disposition: "review_required",
          code: "ROW_COLUMN_COUNT_INVALID",
          lineNumber: index + 1,
          sourceRowOrdinal: currentSourceRowOrdinal,
          sourceRowKey: fields[0]?.trim() || null,
          sourceRowHash: await sha256(lines[index]),
        }));
        continue;
      }
      const rawRowHash = await sha256(lines[index]);
      const validation = validateRow(fields, index + 1, currentSourceRowOrdinal, rawRowHash, {
        start: metadata.period_start,
        end: metadata.period_end,
      });
      if (validation.issue) {
        issues.push(validation.issue);
        continue;
      }
      if (sourceRowIds.has(validation.row.sourceRowId)) {
        rejectImport("SOURCE_ROW_ID_DUPLICATE", "source row identity is duplicated within the statement", {
          sourceRowId: validation.row.sourceRowId,
          sourceRowOrdinal: currentSourceRowOrdinal,
          lineNumber: index + 1,
        });
      }
      sourceRowIds.add(validation.row.sourceRowId);
      parsedRows.push(validation.row);
    }
    return Object.freeze({
      accountReference: Object.freeze({
        type: metadata.account_reference_type,
        value: metadata.account_reference,
      }),
      statementPeriod: Object.freeze({
        start: metadata.period_start,
        end: metadata.period_end,
      }),
      rows: Object.freeze(parsedRows),
      issues: Object.freeze(issues),
    });
  },
});
