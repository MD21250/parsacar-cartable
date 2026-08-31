# Production UAT Checkpoint — v20.1.0

- Environment: Production
- Production URL: https://parsacar-cartable.pejmanaghmian.workers.dev/
- Repository: MD21250/parsacar-cartable (private)
- Release: v20.1.0
- Production commit: a3b155094229211bf671dd28717e02d87b358706
- Execution date: 2026-08-15 / 24 Mordad 1405
- Final local Windows time: 2026-08-15 14:44:35 +03:30
- Decision: Conditional Go
- GitHub tracking issue: #53

## Executive summary

This checkpoint consolidates the real-role Production UAT completed for Pejman, Mobin, Zahra, Alireza, Amir, Dariush, Moslem, Abolfazl, and Yousef.

The latest four-role pass added 50 Pass, 0 Fail, 4 Blocked, and 3 Observations. No new P0 or P1 authorization failure was observed. UI route boundaries, self-scope, financial-data hiding, bounded UAT creation, logout, and session invalidation were largely successful.

Issue #53 must remain open. Remaining gaps include a bounded technical workflow for Moslem, clean protected-route retest for Dariush, bounded project-role mutation scenarios if required, mobile browser coverage, complete Voice/Push acceptance, API-level authorization checks, and a synthetic isolated vehicle-lifecycle test.

## Safety boundary

- No uncertain row was changed. All 2,318 uncertain rows remained untouched.
- No Master Data or Master Review row was changed.
- No real financial, bank, transaction, invoice, vehicle, inventory, or customer record was created or modified.
- No real record was deleted, cancelled, archived, or moved.
- No hard delete was performed.
- No deployment, migration, merge, Cloudflare change, D1/R2/Worker/Secret change, or GitHub Actions change was performed during UAT.
- No credentials, passwords, OTPs, or secrets are included in this report.
- Production remains on v20.1.0 at the exact commit above.
- Current main is ahead of Production and must not be deployed without explicit approval, backup, and migration preflight.

## Previously completed real-role UAT

### Pejman Aghmian

- Windows Production UAT completed.
- Test task #11: UAT-WINDOWS-PEJMAN-20260815.
- No amount and no vehicle.
- State history: New → Started → Cancelled.
- Windows Push tested: subscribe, test send, receive, unsubscribe, confirm no delivery, resubscribe, final receive.
- Logout and session invalidation passed.

### Mobin Dastdar

- Manager, Operations, Finance, Forms, and Voice access passed.
- Technical access was blocked.
- Test task #12: UAT-WINDOWS-MOBIN-20260815.
- No amount and no vehicle.
- State history: New → Started → Cancelled.
- Logout and session invalidation passed.

### Zahra Noei

- Finance read-only, Sepidar, Master Data, and Master Review read access were reviewed.
- No uncertain row was touched.
- Finance inquiry: UAT-FINANCE-ZAHRA-20260815.
- Display ID: #59626ab8.
- No amount, vehicle, transaction, document, bank data, or other real financial information.
- Recipient: Pejman only.
- State history: Sent → Needs Document → Closed.
- Logout and session invalidation passed.
- Issue #74 tracks manager-only import controls visible in Zahra UI. The API correctly returned 403; severity is P2 UI-only.

### Alireza Mahmoudi

- Role: Sales and Operations responsible.
- Allowed: /alireza-v18, /operations-v18, /compliance-v18, /forms-v18.
- Manager, Finance, Technical, and Master Data routes redirected to the Alireza desk.
- RTL and no horizontal overflow passed.
- Test task: UAT-OPERATIONS-ALIREZA-20260815.
- Assigned to Amir; no vehicle, collaborator, deadline, or attachment; normal priority.
- State history: New → Started → Cancelled.
- Logout and session invalidation passed.
- Alireza is expected to assign tasks only to Amir Zolfaghari and Dariush Saadati; enforcement must exist in both UI and API.

### Amir Zolfaghari

- Role: Organization employee; personal desk only.
- Finance was hidden.
- /forms-v18 was allowed.
- Manager, Alireza, Operations, Finance, Technical, and Master Data routes redirected to the employee desk.
- Daily report: UAT-EMPLOYEE-AMIR-20260815.
- Date: 2026-08-15 / 24 Mordad 1405; workday; event type Other.
- No vehicle, cost, payment, refund, external person, deliverer, receiver, invoice, problem, next action, follow-up, or attachment.
- Form counter changed 0 → 1 and details were read back.
- Logout and session invalidation passed.
- Observation: the employee-dashboard quick action “ثبت گزارش روزانه” had no visible response, while the same form worked through /forms-v18. This is not yet a confirmed product bug.

## Additional real-role UAT completed in this checkpoint

### Dariush Saadati

- UI role: Organization employee.
- Start route: /employee-v18.
- Dashboard: 0 open tasks, 0 urgent tasks, 0 related vehicles, 0 open work orders.
- No cross-user or financial data was visible.
- Allowed: /employee-v18, /forms-v18, /notifications-v18.
- Redirected to /employee-v18: /manager-v18, /alireza-v18, /operations-v18, /finance-v18, /technical-v19, /master-data-v19, /compliance-v18.
- RTL, lang=fa, and no horizontal overflow passed.
- Daily report: UAT-EMPLOYEE-DARIUSH-20260815.
- Internal ID: fe4eadb9-5556-4634-8dad-dd06abc8b0a3.
- Owner: Dariush Saadati.
- Date: 2026-08-15 / 24 Mordad 1405.
- Workday; event type Other; status Registered.
- Counter changed 0 → 1 and the success toast was observed.
- No vehicle, cost, payment, refund, external party, deliverer, receiver, invoice, problem, next action, follow-up, or attachment.
- Logout reached the login page.
- Immediate Back/protected-route validation was blocked by a browser error. After reconnect, the login page showed no authenticated Dariush session.

### Moslem Rezaei Chegini

- Actual role: Mechanic collaborator.
- Allowed: /technical-v19.
- Manager, Finance, Operations, Master Data, Forms, and Notifications redirected to /technical-v19.
- Four technical counters were zero and no assigned work order existed.
- No financial data, general form, import control, or user management was visible.
- RTL and no horizontal overflow passed.
- Logout passed.
- Direct /technical-v19 after logout redirected to / and the login page.
- Bounded technical mutation was Blocked because no safe assigned UAT work order existed.

### Abolfazl Shahrokhi

- Actual role: Project collaborator.
- Allowed: /employee-v18, /forms-v18, /notifications-v18.
- Manager, Finance, Operations, Technical, and Master Data redirected to /employee-v18.
- Four personal counters were zero.
- No cross-user, financial, administrative, or import data was visible.
- RTL and no horizontal overflow passed.
- Logout and protected-route redirect passed.
- Bounded project mutation was Blocked because no approved low-risk scenario was defined.

### Yousef Zolfaghari

- Actual role: Project collaborator.
- Allowed: /employee-v18, /forms-v18, /notifications-v18.
- Manager, Finance, Operations, Technical, and Master Data redirected to /employee-v18.
- Four personal counters were zero.
- No cross-user, financial, administrative, or import data was visible.
- RTL and no horizontal overflow passed.
- Logout and protected-route redirect passed.
- Screenshot capture timed out, but DOM and final URL evidence were recorded.
- Bounded project mutation was Blocked because no approved low-risk scenario was defined.

## New UAT artifact

| Title | Type | Owner | Internal ID | Status | Financial data | Vehicle | Attachment |
|---|---|---|---|---|---|---|---|
| UAT-EMPLOYEE-DARIUSH-20260815 | Daily report | Dariush Saadati | fe4eadb9-5556-4634-8dad-dd06abc8b0a3 | Registered | None | None | None |

This record remains in Production for audit history and must not be deleted.

## New observations

### Employee Forms dashboard link may point to manager route

- Account: Dariush Saadati.
- Route: /forms-v18.
- Observed href: /manager-v18.
- Expected: /employee-v18.
- Server-side redirect prevented unauthorized access.
- Classification: Observation / P3; reproduce before creating a dedicated issue.

### Moslem Notifications link is visible but route redirects

- Account: Moslem Rezaei Chegini.
- Menu displayed a Notifications link.
- /notifications-v18 redirected to /technical-v19.
- No unauthorized access was proven.
- Classification: Observation / P3; similar presentation pattern to #74 but a distinct role/control.

### Login footer displays Release 19

- Login footer displayed “Release 19 · Parsacar”.
- Official Production baseline is v20.1.0.
- Operational impact was not observed.
- Classification: Observation / P3; verify whether this is an intended UI release label before filing an issue.

## Known tracked items

- #50: Sepidar template remains open.
- #53: Real-role UAT tracking remains open.
- #58: Code fix is merged on main but is not in Production.
- #73: UTC/local-time display bug.
- #74: Manager-only import controls visible to Zahra; API authorization is correct.

## Remaining work

1. Create a fully synthetic technical work order named UAT-TECHNICAL-MOSLEM-20260815 using an authorized manager account.
2. The work order must contain no real vehicle, part, inventory, cost, amount, or attachment.
3. With Moslem, perform only one permitted audit-preserving status transition.
4. Return to an authorized manager and cancel the same synthetic work order without hard deletion.
5. Retest Dariush logout by directly opening /employee-v18 after logout rather than using Back.
6. Reproduce the three P3 observations before creating dedicated issues.
7. Complete API-level authorization verification for the remaining real roles.
8. Complete Android Chrome and iOS Safari coverage.
9. Complete the remaining Voice and Push acceptance matrix.
10. Test the vehicle lifecycle only with a synthetic isolated record or in Staging; never use a real Production vehicle.
11. Keep #53 open until the remaining evidence is complete.

## Release decision

Conditional Go remains appropriate. No new P0/P1 authorization issue was found, but the open UAT and device/API gaps prevent final unconditional acceptance.
