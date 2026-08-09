# Changelog

All material changes to Parsacar Cartable are recorded here.

## [Unreleased]

### Added

- Manual GitHub Actions Production deployment workflow protected by the `production` environment, mandatory confirmation, repeat validation, Wrangler dry-run, and smoke test.
- Production deployment guide that keeps D1 migrations separate from Worker deployment and requires backup/preflight before schema changes.
- Repository-level Codex and contributor rules in `AGENTS.md`.
- GitHub Actions validation for pull requests and `main`.
- A safe `.env.example` containing only non-secret local tool defaults.
- A pull request checklist for security, D1 safety, tests, and deployment impact.

### Changed

- Repository ignore rules now exclude Cloudflare deployment tools, D1 backups, Codex logs, and other generated runtime state.

## [19.1.1] - 2026-08-09

### Fixed

- Forms now reject non-existent vehicle IDs for every role before saving a record.
- Persian-digit and grouped-number entry works consistently in structured form amount, quantity, and odometer fields.
- A failed attachment upload no longer presents a saved form as a failed submission, preventing accidental duplicate form records.
- Repaired the structured business forms migration and internal forms-center failure.
- Removed the large empty management-dashboard gap with independent responsive columns.
- Added safe one-time VAPID configuration for device notifications.

### Security

- Removed generated server artifacts containing build-time secrets from source control.
- Removed seeded password hashes, salts, and personal email addresses from the authentication migration.
- Kept account activation interactive so plaintext credentials are never stored in the repository.

[Unreleased]: https://github.com/MD21250/parsacar-cartable/compare/v19.1.1...HEAD
[19.1.1]: https://github.com/MD21250/parsacar-cartable/releases/tag/v19.1.1
