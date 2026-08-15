# Parsacar Cartable Engineering Rules

## Scope and source of truth

- This repository is the source of truth for the Parsacar administrative cartable.
- `main` must remain stable, tested, and deployable.
- Start each task from the latest `main` and use one short-lived branch per task.
- Do not treat old ZIP packages, generated output, or chat transcripts as newer than `main`.
- The production stack is Cloudflare Workers with D1, R2, Workers AI, and static assets.
- The supported runtime is Node.js 22.13.0 or newer.

## Product context bridge

- For product, workflow, UI/UX, domain-model, RBAC, finance, inventory, search/reporting, AI/voice, or reusable-deployment work, read `docs/context/START_HERE_FOR_AI.md` and the relevant files under `docs/context/` before changing behavior.
- `docs/context/` captures long-lived business intent and product decisions; it does not override the current repository/runtime state. Verify current schema, migrations, APIs, branches, and Production before making current-state claims.
- When an approved product/architecture decision changes a documented non-negotiable, update the relevant context file in the same pull request so future agents do not depend on private chat history.

## Required validation

- Run `npm ci` after a fresh clone or a lockfile change.
- Run `npm test` before requesting review or merging.
- Do not merge when build, tests, static checks, or integrity checks fail.
- Keep changes focused and avoid modifying unrelated files.
- Update `CHANGELOG.md` for material user-visible, security, database, role, or deployment changes.

## Production safety

- Never delete, reset, recreate, or replace the production D1 database.
- Never use destructive production migrations or remove production records.
- All database migrations must be additive, idempotent, and safe to retry.
- Create and verify a complete D1 backup before every production migration.
- Production deployment requires explicit owner approval after backup, build, tests, and D1 preflight succeed.
- Never rotate or overwrite an existing complete VAPID key pair automatically.
- Generated directories such as `dist/`, `legacy/server/`, `.wrangler/`, and `.deploy-runtime/` are not source files and must not be committed.

## Secrets and real data

- Never commit passwords, password hashes, salts, session tokens, API tokens, private keys, VAPID private keys, or authenticated `.env` files.
- Never commit D1 backups, R2 exports, production logs, or real financial, vehicle, customer, or employee records.
- Keep only placeholder names in `.env.example`; configure Cloudflare secrets with Wrangler.
- Authentication credentials must be created interactively by the account activation tools and must never be printed or written to a persistent file.
- Test fixtures must be synthetic and clearly non-production.

## Interface and access control

- The primary interface language is Persian and layouts must remain RTL.
- Preserve the Parsacar visual identity and orange accent without reducing readability or accessibility.
- Pejman and Mobin use the management workspace.
- Alireza has operational access without sensitive financial amounts and may assign general work only within the server-enforced allowlist.
- Zahra owns the finance workspace and Sepidar-related financial workflows.
- Amir, Dariush, Abolfazl, and Yousef may access only their own assigned work and permitted responses.
- Moslem may access only technical work orders assigned to him and must not receive general, finance, inventory, forms, or broad vehicle access.
- Enforce permissions on the Worker/API side; hiding a UI control is never sufficient authorization.
- Any RBAC change requires regression tests for both allowed and forbidden paths.

## Business invariants

- Vehicle identity is based on explicit stable identifiers; never merge vehicles using model name alone.
- Conflicting internal ID and plate information must block automatic selection and require review.
- Financial amounts must not leak into non-finance responses, notifications, logs, or UI payloads.
- AI and voice actions must remain proposals until a permitted user explicitly confirms them.
- Sepidar exports must use approved templates and preserve the documented field and control rules.
- Audit logging must accompany material operational and financial mutations.

## Pull request and review rules

- Use branch names such as `feature/...`, `fix/...`, `docs/...`, or `agent/...`.
- Explain what changed, why, user impact, database impact, deployment impact, and validation in every pull request.
- Review migrations for destructive SQL, credential material, personal data, and retry safety.
- Review API changes for authentication, authorization, validation, audit logging, and data minimization.
- Do not deploy production from a pull request branch.
