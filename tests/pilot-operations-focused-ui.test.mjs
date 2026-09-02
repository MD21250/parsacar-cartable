import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const workspace = read("app/operational-capture/workspace.tsx");
const datePicker = read("app/operational-capture/persian-date.tsx");
const intakeMedia = read("app/operational-capture/intake-media.ts");
const intakeDraft = read("app/operational-capture/intake-draft.ts");
const css = read("app/operational-capture/operational-capture.css");
const domainApi = read("src/p0-operational-capture.js");
const mediaApi = read("src/pilot-operations-v2.js");

function componentSource(name, nextName) {
  const start = workspace.indexOf(`function ${name}`);
  assert.notEqual(start, -1, `${name} component is missing`);
  const end = nextName ? workspace.indexOf(`function ${nextName}`, start + 1) : -1;
  return workspace.slice(start, end === -1 ? undefined : end);
}

test("the Tehran time picker accepts every minute and keeps quarter-hour values as optional shortcuts", () => {
  assert.match(datePicker, /timeZone:\s*TEHRAN_TIME_ZONE/);
  assert.match(datePicker, /confirmedTimePart\(hour, 23\)/);
  assert.match(datePicker, /confirmedTimePart\(minute, 59\)/);
  assert.match(datePicker, /inputMode="numeric"[\s\S]*aria-label="ساعت از صفر تا بیست‌وسه"/);
  assert.match(datePicker, /inputMode="numeric"[\s\S]*aria-label="دقیقه از صفر تا پنجاه‌ونه"/);
  assert.match(datePicker, /\[0, 15, 30, 45\]\.map/);
  assert.match(datePicker, /دقیقه با گام یک‌دقیقه قابل واردکردن است/);
  assert.doesNotMatch(datePicker, /type="time"/);
  assert.match(css, /\.persian-time/);
  assert.match(css, /\.persian-time-shortcuts/);
});

test("optional-time editing and IndexedDB draft restoration preserve the user's exact temporal and upload state", () => {
  assert.match(datePicker, /initialValue\?: string; initialTimeIncluded\?: boolean/);
  assert.match(datePicker, /const includeInitialTime = !dateOnly && \(optionalTime \? Boolean\(initialTimeIncluded \?\? explicitMatch\?\.\[4\]\) : true\)/);
  assert.match(datePicker, /useState\(includeInitialTime\)/);
  assert.match(workspace, /initialTimeIncluded=\{intake\.timeProvided\} optionalTime/);
  assert.match(workspace, /setRestoredOpenedAt\(draftCandidate\.fields\.openedAt \|\| ""\)/);
  assert.match(workspace, /initialValue=\{restoredOpenedAt \|\| undefined\}/);
  assert.match(workspace, /initialTimeIncluded=\{\/\\s\+\\d\{1,2\}:\\d\{2\}\$\/\.test\(toLatinDigits\(restoredOpenedAt\)\)\}/);

  assert.match(workspace, /setSubmissionKey\(draftCandidate\.submissionKey\)/);
  assert.match(workspace, /setMedia\(\(draftCandidate\.media as IntakeMediaItem\[\]\)\.map/);
  assert.match(workspace, /status: item\.stageKey && item\.previewFile \? "verifying" : "queued"/);
  assert.match(workspace, /preparationStatus: item\.previewFile \? "ready" : "pending"/);
  assert.match(workspace, /setAudio\(draftCandidate\.audio \|\| null\)/);
  assert.match(workspace, /if \(draftCandidate\.serverResult\) setServerResult/);
  assert.match(workspace, /draftCandidate\.fields\[element\.name\]/);
  assert.match(intakeDraft, /version: 2/);
  assert.match(intakeDraft, /scopeKey: string/);
  assert.match(intakeDraft, /\$\{LEGACY_UNSCOPED_KEY\}:\$\{encodeURIComponent\(scopeKey\)\}/);
  assert.match(intakeDraft, /draft\.scopeKey !== scope\.scopeKey/);
  assert.match(intakeDraft, /media: DraftMediaItem\[\]/);
  assert.match(intakeDraft, /file: File/);
  assert.match(intakeDraft, /previewFile\?: File/);
  assert.match(intakeDraft, /serverResult\?: \{ intakeKey: string; vehicle: unknown \}/);

  const intakeStart = workspace.indexOf("function VehicleIntake");
  const finalizeIndex = workspace.indexOf('"/api/p0/operation-files/finalize"', intakeStart);
  const finalizedIndex = workspace.indexOf("finalized.current = true", intakeStart);
  const deleteIndex = workspace.indexOf("await deleteIntakeDraft(draftScope)", finalizedIndex);
  assert.ok(finalizeIndex > intakeStart && finalizedIndex > finalizeIndex && deleteIndex > finalizedIndex,
    "the persisted draft must be deleted only after server creation and required media finalization complete");
});

test("intake media starts measured staging immediately and client/server limits stay aligned", () => {
  for (const contract of [
    /INTAKE_PHOTO_MAX_BYTES\s*=\s*15 \* 1024 \* 1024/,
    /INTAKE_VIDEO_MAX_BYTES\s*=\s*50 \* 1024 \* 1024/,
    /INTAKE_TOTAL_MAX_BYTES\s*=\s*250 \* 1024 \* 1024/,
    /INTAKE_VIDEO_MAX_SECONDS\s*=\s*90/,
  ]) assert.match(intakeMedia, contract);
  assert.match(mediaApi, /MAX_INTAKE_PHOTO_BYTES\s*=\s*15 \* 1024 \* 1024/);
  assert.match(mediaApi, /MAX_INTAKE_VIDEO_BYTES\s*=\s*MAX_FILE_BYTES/);
  assert.match(mediaApi, /MAX_FILE_BYTES\s*=\s*50 \* 1024 \* 1024/);
  assert.match(mediaApi, /MAX_INTAKE_MEDIA_BYTES\s*=\s*250 \* 1024 \* 1024/);
  assert.match(mediaApi, /durationSeconds\s*>\s*90/);

  assert.match(intakeMedia, /new XMLHttpRequest\(\)/);
  assert.match(intakeMedia, /request\.open\("PUT", "\/api\/p0\/operation-files\/stage"\)/);
  const stageClient = intakeMedia.slice(
    intakeMedia.indexOf("export function stageIntakeFile"),
    intakeMedia.indexOf("export async function discardStagedIntakeFile"),
  );
  assert.match(stageClient, /setRequestHeader\("x-p0-upload-format", "raw-binary-v1"\)/);
  assert.match(stageClient, /setRequestHeader\("x-p0-submission-key", options\.submissionKey\)/);
  assert.match(stageClient, /setRequestHeader\("x-p0-upload-key", options\.uploadKey\)/);
  assert.match(stageClient, /request\.send\(options\.file\)/);
  assert.doesNotMatch(stageClient, /new FormData\(\)/);
  assert.match(mediaApi, /const RAW_STAGE_FORMAT = "raw-binary-v1"/);
  assert.match(mediaApi, /const bytes = await request\.arrayBuffer\(\)/);
  assert.match(mediaApi, /size: bytes\.byteLength/);
  assert.match(intakeMedia, /request\.upload\.onprogress/);
  assert.match(intakeMedia, /bytesPerSecond:/);
  assert.match(intakeMedia, /etaSeconds:/);
  assert.match(workspace, /stageIntakeFile\(/);
  assert.match(workspace, /status:\s*"uploading"/);
  assert.match(workspace, /در حال محاسبه زمان…/);
  assert.match(workspace, /formatUploadSpeed\(item\.bytesPerSecond\)/);
  assert.match(workspace, /queueReason:\s*navigator\.onLine\s*\?\s*"concurrency"\s*:\s*"offline"/);
  assert.match(workspace, /item\.queueReason === "offline" \? "در صف ارسال — آفلاین" : "در صف ارسال — محدودیت هم‌زمانی"/);
  assert.match(workspace, /const mediaDraftCheckpoint = useMemo\(\(\) => media\.map/);
  assert.match(workspace, /fuelPin, mediaDraftCheckpoint, audio, serverResult/);
  const checkpointSource = workspace.slice(
    workspace.indexOf("const mediaDraftCheckpoint = useMemo"),
    workspace.indexOf("const formFields = () =>", workspace.indexOf("const mediaDraftCheckpoint = useMemo")),
  );
  assert.doesNotMatch(checkpointSource, /item\.(?:progress|loadedBytes|totalBytes|bytesPerSecond|etaSeconds)/);
  assert.match(workspace, /finalizePending/);
  assert.match(workspace, /status:\s*"confirmed"/);
  assert.match(intakeDraft, /"preparing"\s*\|\s*"queued"\s*\|\s*"uploading"\s*\|\s*"verifying"\s*\|\s*"staged"\s*\|\s*"confirmed"\s*\|\s*"failed"/);
});

test("media previews are derivative-first, originals are demand-loaded, and video delivery is range-capable", () => {
  assert.match(intakeMedia, /Math\.min\(1, 480 \/ Math\.max/);
  assert.match(intakeMedia, /"image\/webp"/);
  assert.match(intakeMedia, /blob\.size > 100 \* 1024/);
  assert.match(intakeMedia, /createVideoPoster/);
  assert.match(intakeMedia, /video\.preload = "metadata"/);

  const localPreview = componentSource("LocalMediaPreview", "IntakeMediaSection");
  assert.match(localPreview, /previewFile \? URL\.createObjectURL\(previewFile\) : ""/);
  assert.match(localPreview, /if \(!url\)/);
  assert.doesNotMatch(localPreview, /URL\.createObjectURL\(file\)/);

  const intakeSlot = componentSource("IntakeMediaSection", "AudioRecorder");
  assert.match(intakeSlot, /onError\(""\)[\s\S]*validateIntakeMediaSelection\(file, kind, totalBytes, replacingBytes\)/);
  assert.match(intakeSlot, /input\.value = ""/);
  assert.doesNotMatch(intakeSlot, /type="file"[^>]*\bmultiple\b/);

  const gallery = componentSource("DossierMediaGallery", "DeleteVehicleDialog");
  assert.match(gallery, /const preview = image \? file\.thumbnailHref : video \? file\.posterHref : null/);
  assert.match(gallery, /loading="lazy"/);
  assert.match(gallery, /decoding="async"/);
  assert.doesNotMatch(gallery, /<Image src=\{file\.downloadHref\}/);
  const dossier = componentSource("VehicleDossier", "TaskList");
  assert.match(dossier, /viewerFile\.contentType\.startsWith\("image\/"\) \? <Image src=\{viewerFile\.downloadHref\}/);
  assert.match(dossier, /<video src=\{viewerFile\.downloadHref\}[\s\S]*preload="none"/);
  assert.match(mediaApi, /requestedByteRange/);
  assert.match(mediaApi, /status:\s*range\.partial \? 206 : 200/);
  assert.match(mediaApi, /"content-range"/);
  assert.match(mediaApi, /representation === "thumbnail"/);
  assert.match(mediaApi, /representation === "poster"/);
});

test("document follow-up remains a compact secondary action and is absent for the none option", () => {
  const intake = componentSource("VehicleIntake", "TaskDesk");
  assert.match(intake, /code !== "none" \? <button[^>]*className=\{`follow-up-toggle/);
  assert.match(css, /\.follow-up-toggle\s*\{[^}]*width:\s*auto[^}]*max-width:\s*min\(104px, 33%\)[^}]*height:\s*34px/s);
  assert.match(css, /\.checklist-row-main label\s*\{[^}]*flex:\s*1 1 auto[^}]*font-weight:\s*800/s);
});

test("the dossier is tabbed, responsive master-detail, and exposes real edit and guarded disposition flows", () => {
  const dossier = componentSource("VehicleDossier", "TaskList");
  for (const pair of [
    '["summary", "خلاصه"]',
    '["intake", "پذیرش"]',
    '["work", "کارها و پیگیری‌ها"]',
    '["timeline", "خط زمانی"]',
  ]) assert.ok(dossier.includes(pair), pair);
  for (const tab of ["summary", "intake", "work", "timeline"]) {
    assert.match(dossier, new RegExp(`activeTab === "${tab}"`));
  }
  assert.match(dossier, /className="dossier-master-detail"/);
  assert.match(dossier, /className="dossier-summary-rail"/);
  assert.match(dossier, /className="dossier-tab-panel"/);
  assert.match(dossier, /setEditOpen\(true\)/);
  assert.match(dossier, /setDeleteOpen\(true\)/);
  assert.match(dossier, /<IntakeEditDialog/);
  assert.match(dossier, /<DeleteVehicleDialog/);

  const edit = componentSource("IntakeEditDialog", "DossierMediaGallery");
  for (const field of ["vehicleType", "fullVin", "modelYear", "color", "plate", "documents", "belongings", "description"]) {
    assert.match(edit, new RegExp(field));
  }
  assert.ok(edit.includes("/api/p0/vehicle-intakes/"));
  assert.match(edit, /beforeunload/);
  assert.match(edit, /stageIntakeFile/);
  assert.match(edit, /operation-files\//);

  const disposition = componentSource("DeleteVehicleDialog", "VehicleDossier");
  assert.match(disposition, /\/delete-impact/);
  assert.match(disposition, /const action = impact\?\.canHardDelete \? "delete" : "archive"/);
  assert.match(disposition, /command\(\{ action, confirmation, reason \}\)/);
  assert.match(disposition, /confirmation/);
  assert.match(disposition, /reason/);
  assert.match(domainApi, /actor\.roleId !== "ROLE-MANAGEMENT"/);
  assert.match(domainApi, /P0_VEHICLE_ARCHIVE_REQUIRED/);
  assert.match(domainApi, /vehicle_hard_deleted/);
  assert.match(domainApi, /vehicle_archived/);

  assert.match(css, /\.dossier-sticky-header/);
  assert.match(css, /\.dossier-master-detail/);
  assert.match(css, /@media\s*\(max-width:\s*820px\)/);
});

test("inventory/search/action-center navigation uses current-cycle cards without hidden vehicle selection", () => {
  assert.match(workspace, /type Tab = [^;]*"inventory"/);
  assert.match(workspace, /key:\s*"inventory"[^\n]*label:\s*"خودروهای موجود"/);
  assert.match(workspace, /function VehicleInventoryPage/);
  assert.match(workspace, /onViewAll=\{\(\) => selectTab\("inventory"\)\}/);
  assert.match(workspace, /vehicles\.length[\s\S]*VehicleInventoryGrid/);
  const actionCenter = componentSource("ActionCenter", "ReportLinker");
  assert.doesNotMatch(actionCenter, /خودروی انتخاب‌شده/);
  assert.doesNotMatch(actionCenter, /دریافت، نصب و برگشت قطعه/);
  assert.match(actionCenter, /مشاهده همه/);
  assert.match(actionCenter, /VehicleInventoryGrid/);
  assert.doesNotMatch(workspace, /خودروی انتخاب‌شده/);
  assert.match(domainApi, /cycle\.status='فعال' AND cycle\.closed_on IS NULL/);
  assert.match(domainApi, /COALESCE\(vehicle\.sold,0\)=0/);
  assert.match(domainApi, /open_action_count/);
  assert.match(domainApi, /urgent_action_count/);
});

test("the UI removes internal implementation copy and keeps the page-level surfaces light", () => {
  for (const internalCopy of [
    "فرم مستقل و امن",
    "نادیده‌گرفتن پارامترهای خودرو",
    "ساخت پرونده و دوره پس از ثبت قطعی",
    "Audit Log",
  ]) assert.doesNotMatch(workspace, new RegExp(internalCopy));
  assert.match(workspace, /<h1>پذیرش خودروی جدید<\/h1>/);
  assert.match(workspace, /اطلاعات خودرو و پذیرش را ثبت کنید/);
  assert.match(workspace, /✓ ذخیره شد/);
  assert.match(css, /--capture-orange:/);
  assert.match(css, /--capture-gold:/);
  assert.match(css, /--capture-surface:/);
  assert.match(css, /\.capture-sidebar/);
  assert.doesNotMatch(css, /\.capture-sidebar\s*\{[^}]*background:\s*(?:#000|#111|#1[0-9a-f]{5}|var\(--capture-navy(?:-strong)?\))/is);
  assert.doesNotMatch(css, /\.dossier-sticky-header\s*\{[^}]*background:\s*(?:#000|#111|#1[0-9a-f]{5}|var\(--capture-navy(?:-strong)?\))/is);
  assert.match(css, /:focus-visible/);
});
