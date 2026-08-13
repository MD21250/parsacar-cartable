# UAT Execution Checklist — Parsacar Cartable

Date: 2026-08-14
Purpose: collect the human/device evidence that automation cannot replace.

## Evidence header for every session

Record before starting:

- UAT ID
- date/time (Tehran)
- user ID and display name
- role/access level
- device model
- OS version
- browser/version
- network type (normal / weak simulation)
- Production release header observed
- tester/witness

Do not record passwords, session cookies, tokens or unnecessary personal/financial values in screenshots/logs.

## Global pass rules

- No P0/P1 defect remains without an explicit owner decision.
- Direct URL/API denial must match the visible UI restrictions.
- Every create/update must result in one canonical domain effect, not a second parallel record.
- A failed upload/network retry must not create duplicates.
- Financial amount/identity ambiguity must stop or enter review; it must never be guessed.
- Evidence must name expected result, actual result and PASS/FAIL.

## Management — Pejman / Mobin

- [ ] Login succeeds and management dashboard loads.
- [ ] Vehicle dossier opens with operational + authorized finance sections.
- [ ] Create a bounded task; assign/reassign only through permitted flow.
- [ ] Create/review one daily event and follow-up task.
- [ ] Open finance center and a bank row without leaking values to screenshots beyond what is required.
- [ ] AI informational query respects role scope.
- [ ] AI action intent produces a proposal/draft first; cancel makes no domain write.
- [ ] Confirmed AI action rechecks permission and produces one canonical record.
- [ ] Voice raw note saves, transcription/draft is shown, ambiguity is surfaced, cancel is non-mutating.
- [ ] Canonical vehicle closure readiness shows unmet prerequisites instead of auto-closing.
- [ ] Logout invalidates session behavior expected by UI/API.

## Finance — Zahra

- [ ] Login lands in finance workspace.
- [ ] Bank/finance/master-review routes allowed.
- [ ] Manager-only Voice raw-note area denied where policy requires.
- [ ] Alireza workspace / unrelated operations-wide controls denied where policy requires.
- [ ] One real controlled bank row can be reviewed without duplicate creation.
- [ ] Partial/full reconciliation prevents over-allocation.
- [ ] Cancellation/undo is non-destructive and audited.
- [ ] Master ambiguous row remains review-only and does not change live stock/finance.
- [ ] Sepidar area clearly identifies control output as non-official until official template trial passes.

## Operations — Alireza

- [ ] Login opens operations workspace without sensitive finance amounts.
- [ ] Vehicle/task/operations/compliance routes allowed.
- [ ] Direct finance URL/API denied; dossier finance section absent/null.
- [ ] No purchase/sale price, profit, bank amount or sensitive financial payload leaks in UI/network response.
- [ ] General task creation allowed.
- [ ] Assignment to Amir and Dariush allowed.
- [ ] Assignment outside allowlist rejected server-side.
- [ ] Operational forms allowed; financial forms rejected server-side.
- [ ] Canonical final vehicle archive action rejected (manager-only).

## Employee self-scope — Amir

- [ ] Only own/collaborating tasks and permitted vehicles appear.
- [ ] Initial/intake or handover path works within permitted scope.
- [ ] Daily report works.
- [ ] Finance details and purchase price are absent/denied.
- [ ] Upload ownership is limited to allowed vehicle/intake context.

## Employee self-scope — Dariush / Abolfazl / Yousef

- [ ] Own tasks/daily report visible.
- [ ] Other employees' unrelated tasks inaccessible by direct ID/API.
- [ ] Financial routes denied.
- [ ] Broad forms/inventory/vehicle control denied.

## Technical — Moslem

- [ ] Technical workspace loads assigned work orders only.
- [ ] Progress/result/QC-related permitted actions work on assigned order.
- [ ] Unassigned technical order denied.
- [ ] General task API denied.
- [ ] Finance, broad forms, broad inventory and unrelated vehicle data denied.

## Vehicle lifecycle — one bounded real case

Use a real but controlled vehicle only after the tester identifies exactly which records may be created.

- [ ] Stable vehicle identity selected/created without model-name guessing.
- [ ] Purchase/intake source recorded.
- [ ] Documents/equipment snapshot recorded.
- [ ] Task/work order created and completed through authorized roles.
- [ ] Part receipt/consumption changes stock exactly once.
- [ ] Supplier invoice linked once.
- [ ] Financial note remains claim until bank provenance exists.
- [ ] Confirmed real bank row reconciles to the correct invoice/deal without over-allocation.
- [ ] Sale deal recorded.
- [ ] Customer handover recorded.
- [ ] Final closure refused while settlement/obligation/plate-transfer prerequisite remains open.
- [ ] Final closure succeeds only when all prerequisites are evidenced and preserves the dossier in active archive.

## Mobile — iPhone / Safari

- [ ] Login and dashboard fit viewport without horizontal page scroll.
- [ ] Navigation/drawer/tabs reachable.
- [ ] Text input handles Persian keyboard and normalized digits.
- [ ] Jalali date input maps correctly to stored/API date.
- [ ] Camera/file upload works.
- [ ] Touch targets are comfortably usable.
- [ ] Dialogs/actions remain visible with keyboard open.
- [ ] Weak/retried request does not duplicate record.
- [ ] Push opt-in, receive, deep-link and unsubscribe work.
- [ ] Voice microphone permission, raw save, transcription, draft, cancel and confirm work.

## Mobile — Android / Chrome

Repeat the iPhone checklist with Android-specific keyboard, permissions, camera/file picker and background/notification behavior.

## Desktop — Windows browser

- [ ] Dashboard/finance/operations layouts readable at normal scaling.
- [ ] No stale sensitive cache after logout/back navigation.
- [ ] File upload/download authorization works.
- [ ] Push (if supported/used) follows subscribe/test/unsubscribe flow.

## Weak network / duplicate prevention

For one safe non-financial form and one file upload:

- [ ] Introduce slow/interrupted network.
- [ ] Submit once; UI shows bounded loading/error/retry state.
- [ ] Retry does not create a second domain event for the same source submission.
- [ ] Failed attachment does not make a saved form look unsaved and trigger duplicate re-entry.

## UAT sign-off table

For each scenario capture:

| UAT ID | Role | Device | Scenario | Expected | Actual | Evidence | Result | Issue |
|---|---|---|---|---|---|---|---|---|

Final sign-off requires:

- Owner/management
- Finance representative
- Operations representative
- QA/test witness

Full operational acceptance must not be declared from a blank checklist; completed evidence is required.
