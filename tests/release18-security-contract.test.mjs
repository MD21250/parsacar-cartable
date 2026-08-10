import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const worker = await readFile(path.join(root, "src", "worker-v18.js"), "utf8");
const migration = await readFile(path.join(root, "drizzle", "0016_release18_workflows.sql"), "utf8");
let checks = 0;

for (const table of ["app_notifications", "finance_questions", "finance_transaction_details", "action_drafts", "sepidar_export_batches"]) {
  assert.ok(migration.includes(`CREATE TABLE IF NOT EXISTS \`${table}\``), `migration creates ${table}`);
  checks += 1;
}

for (const invariant of [
  /target_user_id=\? ORDER BY created_at DESC/,
  /WHERE id=\? AND target_user_id=\?/,
  /String\(before\.assigned_to\) !== profile\.id && !profile\.isManager/,
  /if \(!profile\.canFinance\) return jsonError\("دسترسی مالی ندارید", 403\)/,
  /!profile\.canManageTasks && !\(profile\.canRegisterVehicle && entityType === "vehicle_intake_media"\)/,
  /\["vehicle_media", "vehicle_intake_media"\]/,
  /video\/quicktime/,
  /&& !sameOrigin\(request\)\) return jsonError\("درخواست نامعتبر است", 403\)/,
  /x-frame-options", "DENY"/,
  /object-src 'none'/,
  /status='در حال ثبت'.*status='پیش‌نویس'/s,
  /detailsMatch = url\.pathname\.match/,
  /JOIN auth_users a ON a\.person_id=p\.id/,
  /x-parsacar-upload.*vehicle-media/,
  /if \(userId === "alireza"\) return "\/alireza-v18#tasks"/,
]) {
  assert.match(worker, invariant);
  checks += 1;
}

assert.doesNotMatch(migration, /DROP\s+TABLE|DELETE\s+FROM|UPDATE\s+(?:vehicles|finance_transactions|tasks)/i, "migration is additive and non-destructive");
checks += 1;

assert.match(worker, /officialImportTemplate: false/, "Sepidar export is explicitly a control export, not a fake official import file");
checks += 1;

assert.match(worker, /status='پیش‌نویس'/, "assistant confirmations are bound to draft state");
checks += 1;

console.log(`Release 18 security contract checks passed: ${checks}`);
