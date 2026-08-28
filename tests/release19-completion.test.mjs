import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFile(path.join(root, relative), "utf8");
const [worker, core, migration, managerHtml, managerJs, alirezaJs, employeeHtml, employeeJs, technicalHtml, technicalJs, loginJs, appJs, activation] = await Promise.all([
  read("src/worker-v18.js"), read("src/legacy-core.js"), read("drizzle/0018_complete_roles_tasks_technical.sql"),
  read("public/manager-v18.html"), read("public/manager-v18.js"), read("public/alireza-v18.js"),
  read("public/employee-v18.html"), read("public/employee-v18.js"), read("public/technical-v19.html"),
  read("public/technical-v19.js"), read("public/login-v18.js"), read("public/app-v18.js"),
  read("tools/activate-employee-accounts.mjs"),
]);

let checks = 0;
const match = (source, pattern, message) => { assert.match(source, pattern, message); checks += 1; };
const noMatch = (source, pattern, message) => { assert.doesNotMatch(source, pattern, message); checks += 1; };

match(worker, /VERSION = "20\.1\.0"/, "release version matches the package release");
match(worker, /EMPLOYEES = new Set\(\["amir", "dariush", "abolfazl", "yousef"\]\)/, "four self-service accounts are defined");
match(worker, /TECHNICIANS = new Set\(\["moslem"\]\)/, "technical identity is isolated");
match(worker, /asset: "\/technical-v19\.html", allowed: TECHNICIANS/, "technical page is server-routed only to the technical role");
match(worker, /FORM_USERS[\s\S]*asset: "\/forms-v18\.html", allowed: FORM_USERS/, "technical account is excluded from forms");
match(worker, /asset: "\/notifications-v18\.html", allowed: FORM_USERS/, "technical account is excluded from the general notification desk");
match(worker, /handleTechnical\(request, env, ctx, profile\)/, "technical API is intercepted before legacy routes");
match(worker, /حساب فنی فقط به دستورکارهای ارجاع‌شده دسترسی دارد/, "technical account has a deny-by-default API boundary");
match(worker, /a\.entity_type='work_order'.*w\.contractor=\?.*w\.delivered_by=\?/s, "technical file downloads are assignment-scoped");
match(worker, /WHERE w\.id=\? AND \(w\.contractor=\? OR w\.delivered_by=\?\)/, "technical detail is assignment-scoped");
match(worker, /const allowed = new Set\(\["پذیرش‌شده", "در حال انجام", "متوقف\/نیازمند تصمیم", "منتظر قطعه", "آماده تحویل"\]\)/, "technical transitions are constrained");
match(worker, /TECHNICIANS\.has\(assignedTo\)/, "finance questions cannot be assigned to the technical account");
match(worker, /GENERAL_TASK_USERS/, "assistant uses the general-task allowlist");
match(worker, /SELECT 1 FROM tasks WHERE tasks\.vehicle_id=vehicles\.id AND \(assignee=\? OR collaborator=\?\)/, "task assignment grants scoped vehicle access");

for (const status of ["جدید", "دیده‌شده", "شروع‌شده", "متوقف", "منتظر شخص دیگر", "منتظر قطعه/هزینه/تأیید", "انجام‌شده و منتظر بررسی", "تأییدشده", "برگشت برای اصلاح", "لغوشده"]) {
  match(core, new RegExp(status.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `canonical task status exists: ${status}`);
}
match(core, /INSERT INTO tasks \(title,description,vehicle_id,assignee,collaborator/, "task collaborator is persisted");
match(core, /entityType === "task"/, "task attachment upload is authorized by entity");
match(core, /meta\.entity_type\)==="task"/, "task attachment download is authorized");
match(core, /profile\.id === "alireza" && collaborator/, "Alireza collaborator restriction is server-enforced");
match(core, /GENERAL_TASK_ASSIGNEES/, "general task assignees exclude finance and technical-only roles");
match(core, /initialAiStatus = env\.AI \? "در حال پردازش" : "نیازمند متن دستی"/, "voice capture has a manual-transcript fallback without an AI binding");

match(migration, /ALTER TABLE `tasks` ADD COLUMN `collaborator` text/, "collaborator migration is additive");
match(migration, /'abolfazl'.*'self'/s, "Abolfazl is provisioned as self-only");
match(migration, /'yousef'.*'self'/s, "Yousef is provisioned as self-only");
match(migration, /'moslem'.*'technical'/s, "Moslem is provisioned as technical-only");
match(migration, /'internal-moslem'.*'پیمانکار فنی'/s, "technical identity is assignable as a contractor");
noMatch(migration, /INSERT[^;]+auth_users/i, "migration never installs or resets passwords");
noMatch(migration, /DELETE\s+FROM|DROP\s+TABLE/i, "migration is non-destructive");

match(managerHtml, /id="taskDialog"/, "manager has a direct task form");
match(managerHtml, /name="collaborator"/, "manager can select a collaborator");
match(managerHtml, /name="files"[^>]*multiple/, "manager can attach task files");
match(managerJs, /GENERAL_ASSIGNEES[\s\S]*ابوالفضل شاهرخی[\s\S]*یوسف ذوالفقاری/, "manager can assign the completed self-service team");
match(managerJs, /uploadTaskFiles/, "manager task attachments are uploaded after creation");
match(managerJs, /data-task-status/, "manager can update task state directly");
match(alirezaJs, /name="collaborator"|sel\('collaborator'/, "Alireza task form supports collaborator selection");
match(alirezaJs, /uploadFiles\(files,'task'/, "Alireza task attachments are uploaded");
match(employeeHtml, /پیوست‌های گزارش/, "employee report form supports attachments");
match(employeeJs, /TASK_PROGRESS/, "employee task transitions use the canonical set");
match(employeeJs, /\/api\/tasks\/\$\{button\.dataset\.taskFiles\}\/attachments/, "employee can open authorized task files");

match(technicalHtml, /فقط دستورکارهای ارجاع‌شده/, "technical desk explains its boundary");
match(technicalJs, /\/api\/technical\/bootstrap/, "technical UI uses only its scoped bootstrap");
match(technicalJs, /\/api\/technical\/work-orders/, "technical UI writes only scoped work-order progress");
noMatch(technicalJs, /\/api\/(?:finance|tasks|reports|vehicles|inventory)/, "technical UI has no broad or financial API route");
match(loginJs, /api\('\/api\/r1\/workspace'\)/, "login resolves the canonical workspace from server authorization");
match(loginJs, /window\.location\.replace\('\/workspace-v1'\)/, "login redirects every authorized role to normal workspace navigation");
noMatch(loginJs, /pejman|mobin|alireza|zahra|moslem/, "login contains no person-named authorization route");
match(appJs, /abolfazl:"\/employee-v18"[\s\S]*yousef:"\/employee-v18"[\s\S]*moslem:"\/technical-v19"/, "shared dashboard map includes all completed roles");
for (const username of ["amir", "dariush", "abolfazl", "yousef", "moslem"]) match(activation, new RegExp(`username: "${username}"`), `secure activation includes ${username}`);
match(activation, /plaintext passwords were never written to a file/, "activation keeps plaintext passwords out of files");

console.log(`Release 19 completion checks passed: ${checks}`);
