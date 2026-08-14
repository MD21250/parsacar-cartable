# Accounting Workbook Delta Audit — Chat1→11 vs Chat1→12

Date: 2026-08-14  
Status: evidence reconciliation only; no import and no Production mutation

## Compared artifacts

| Artifact | SHA-256 |
|---|---|
| `Parsacar_Accounting_Comprehensive_Master_Chat1_to_11_v8-55.xlsx` | `c1e69b12ba7ab0ad329662638cadd13d59fb89f86d45d1df3370d5304400d82f` |
| `Parsacar_Accounting_Comprehensive_Master_Chat1_to_12_v8 (2).xlsx` | `1b4162918c690cc797d8c456875f4ed74bd9f2d780e36b8a9c8a230edde6e0a8` |
| `master_curated_rows_complete.jsonl` | `81becfce3ac234a3fffa440c5b2b7d8e51220f1d9016727bcce60b6fa5d10da3` |

All three supplied copies of the JSONL artifact have the same hash. The JSONL contains 5,664 nonblank records, all parse successfully, and no duplicate canonical record was found inside the file.

## Cell-level comparison result

- Chat1→11 contains 72 worksheets.
- Chat1→12 contains 78 worksheets.
- 66 common worksheets are cell-for-cell identical, including the main ledger, bank, vehicle, inventory, operations and reconciliation sheets.
- Chat1→12 adds seven Chat12 worksheets:
  - `README_CHAT12`
  - `C12_253_FARAMARZ`
  - `C12_REZA207_PARTIES`
  - `C12_REZA207_PAY`
  - `C12_DELTA_AUDIT`
  - `C12_MY_FOLLOWUPS`
  - `C12_AUTOMATION_LOG`
- Chat1→12 omits the Chat1→11 worksheet `C11_LATE_FINDINGS`.
- Five common worksheets differ:
  - `00_README`
  - `01_CONTROL`
  - `32_CHAT_DECISIONS`
  - `C11_ENGINEER_PERFORMANCE`
  - `README_CHAT11`

The `01_CONTROL` difference is formula quoting only. The other differences remove audit/interpretation controls rather than introducing new economic transactions.

## Semantic controls lost from Chat1→12

The omitted material records three important principles:

1. A gap in available engineer forms is **not computable**, not zero performance.
2. A specific settlement package total must not be relabelled as all direct bank deposits without a defined account/time scope.
3. Previously recorded bank events and reversals must not be counted again merely because a later chat restates or reinterprets them.

These controls are material to auditability even though their intended new financial effect is zero.

## Canonical-data decision

Chat1→12 and its approved JSONL remain frozen as the already-imported source package. This audit does not authorize a re-import, replacement package, ledger rewrite or review-queue update.

The missing Chat1→11 controls must be preserved as a separate audit supplement unless a future, explicitly approved package version defines how non-economic control rows participate in the import contract.

## Non-negotiable data rules

- Do not edit or regenerate historical source rows merely to make the workbooks look like strict supersets.
- Do not create financial, inventory or vehicle effects from `C11_LATE_FINDINGS`; its rows are controls with zero intended economic effect.
- Do not auto-resolve any of the 2,318 uncertain master-review rows.
- Do not use an uncertain row in a real bank reconciliation or vehicle closure.
- Do not guess whether a residual bank amount is a fee. Issue #58 requires the residual to remain explicitly unallocated/review-required until evidence classifies it.

## Acceptance criteria for any future package revision

A future package such as v12.1 must be prepared and tested outside Production and must prove:

- an explicit sheet/row delta manifest;
- preservation of all 5,664 current source records unless a reviewed source correction says otherwise;
- no duplicate economic effect;
- no silent loss of audit controls;
- identical totals for unchanged canonical sheets;
- a new package hash and independent dry-run receipt;
- explicit owner/finance approval before any import decision;
- zero automatic decisions on the 2,318 uncertain rows.
