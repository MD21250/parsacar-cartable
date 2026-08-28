import legacyWorker from "./legacy-core.js";
import { formDraftsFromVoiceText } from "./voice-parser-v18.js";
import { handleSalesCloseGuard, handleVehicleClosure } from "./vehicle-closure-v20.js";

const VERSION = "20.1.0";
const MANAGERS = new Set(["pejman", "mobin"]);
const OPERATIONS = new Set(["pejman", "mobin", "alireza"]);
const FINANCE = new Set(["pejman", "mobin", "zahra"]);
const EMPLOYEES = new Set(["amir", "dariush", "abolfazl", "yousef"]);
const TECHNICIANS = new Set(["moslem"]);
const GENERAL_TASK_USERS = new Set(["pejman", "mobin", "alireza", "amir", "dariush", "abolfazl", "yousef"]);
const FORM_USERS = new Set([...MANAGERS, ...OPERATIONS, ...FINANCE, ...EMPLOYEES]);
const KNOWN_USERS = new Set([...FORM_USERS, ...TECHNICIANS]);
const FULL_NAMES = {
  pejman: "پژمان آقمیان",
  mobin: "مبین داس‌دار",
  alireza: "علیرضا محمودی",
  zahra: "زهرا نوعی",
  amir: "امیر ذوالفقاری",
  dariush: "داریوش سعادتی",
  abolfazl: "ابوالفضل شاهرخی",
  yousef: "یوسف ذوالفقاری",
  moslem: "مسلم رضایی چگینی",
};
const ROLES = {
  pejman: "مدیر مجموعه",
  mobin: "مدیر اجرایی",
  alireza: "مسئول فروش و عملیات",
  zahra: "کنترل و گزارش مالی",
  amir: "کارمند مجموعه",
  dariush: "کارمند مجموعه",
  abolfazl: "همکار پروژه‌ای",
  yousef: "همکار پروژه‌ای",
  moslem: "مکانیک همکار",
};
const STATIC_EXTENSIONS = /\.(?:css|js|mjs|png|jpg|jpeg|webp|gif|svg|ico|woff2?|webmanifest|txt|map)$/i;
const R1_G05_PAGE_PATHS = new Set([
  "/r1-g05", "/r1-g05/",
  "/r1-g05-v20", "/r1-g05-v20/",
  "/r1-g05-v20.html", "/r1-g05-v20.html/",
]);
const R1_G01_PAGE_PATHS = new Set([
  "/r1-g01", "/r1-g01/",
  "/r1-g01-v1", "/r1-g01-v1/",
  "/r1-g01-v1.html", "/r1-g01-v1.html/",
]);
const R1_G02_PAGE_PATHS = new Set([
  "/r1-g02", "/r1-g02/",
  "/r1-g02-v1", "/r1-g02-v1/",
  "/r1-g02-v1.html", "/r1-g02-v1.html/",
]);
const R1_G03_PAGE_PATHS = new Set([
  "/r1-g03", "/r1-g03/",
  "/r1-g03-v1", "/r1-g03-v1/",
  "/r1-g03-v1.html", "/r1-g03-v1.html/",
]);
const R1_G04_PAGE_PATHS = new Set([
  "/r1-g04", "/r1-g04/",
  "/r1-g04-v1", "/r1-g04-v1/",
  "/r1-g04-v1.html", "/r1-g04-v1.html/",
]);
const pageGroups = [
  { paths: ["/manager", "/manager-v17", "/manager-v18", "/manager-v18.html"], asset: "/manager-v18.html", allowed: MANAGERS },
  { paths: ["/alireza", "/alireza-v16", "/alireza-v16.html", "/alireza-v17", "/alireza-v17.html", "/alireza-v18", "/alireza-v18.html"], asset: "/alireza-v18.html", allowed: OPERATIONS },
  { paths: ["/finance", "/zahra", "/finance-v16", "/finance-v16.html", "/finance-v17", "/finance-v17.html", "/finance-v18", "/finance-v18.html"], asset: "/finance-v18.html", allowed: FINANCE },
  { paths: ["/bank-print", "/bank-print-v20", "/bank-print-v20.html"], asset: "/bank-print-v20.html", allowed: FINANCE },
  { paths: ["/employee", "/employee-v165", "/employee-v165.html", "/employee-v17", "/employee-v17.html", "/employee-v18", "/employee-v18.html"], asset: "/employee-v18.html", allowed: new Set([...MANAGERS, ...EMPLOYEES]) },
  { paths: ["/technical", "/technician", "/technical-v19", "/technical-v19.html"], asset: "/technical-v19.html", allowed: TECHNICIANS },
  { paths: ["/operations", "/operations-v11", "/operations-v11.html", "/operations-v17", "/operations-v17.html", "/operations-v18", "/operations-v18.html"], asset: "/operations-v18.html", allowed: OPERATIONS },
  { paths: ["/compliance", "/compliance-v11", "/compliance-v11.html", "/compliance-v17", "/compliance-v17.html", "/compliance-v18", "/compliance-v18.html"], asset: "/compliance-v18.html", allowed: OPERATIONS },
  { paths: ["/voice", "/voice-v16", "/voice-v16.html", "/voice-v17", "/voice-v17.html", "/voice-v18", "/voice-v18.html"], asset: "/voice-v18.html", allowed: MANAGERS },
  { paths: ["/forms", "/forms-v18", "/forms-v18.html"], asset: "/forms-v18.html", allowed: FORM_USERS },
  { paths: ["/notifications", "/notifications-setup", "/notifications-v16", "/notifications-v16.html", "/notifications-v17", "/notifications-v17.html", "/notifications-v18", "/notifications-v18.html"], asset: "/notifications-v18.html", allowed: FORM_USERS },
  { paths: ["/master-data", "/master-data-v19", "/master-data-v19.html"], asset: "/master-data-v19.html", allowed: FINANCE },
  { paths: ["/master-review", "/master-review-v19", "/master-review-v19.html"], asset: "/master-review-v19.html", allowed: FINANCE },
  { paths: ["/integrity-test", "/integrity-v20", "/integrity-v20.html"], asset: "/integrity-v20.html", allowed: MANAGERS },
].map((group) => ({ ...group, paths: new Set(group.paths.flatMap((path) => [path, `${path}/`])) }));

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

function sessionToken(request) {
  const cookie = request.headers.get("cookie") || "";
  for (const part of cookie.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === "parsacar_session") return value.join("=") || null;
  }
  return null;
}

async function currentUserId(request, db) {
  const token = sessionToken(request);
  if (!token) return null;
  const row = await db.prepare("SELECT person_id FROM auth_sessions WHERE token_hash=? AND expires_at>CURRENT_TIMESTAMP").bind(await sha256(token)).first();
  return row?.person_id && KNOWN_USERS.has(String(row.person_id)) ? String(row.person_id) : null;
}

async function currentActiveSubjectId(request, db) {
  const token = sessionToken(request);
  if (!token) return null;
  const row = await db.prepare(`SELECT session.person_id
    FROM auth_sessions session
    JOIN people person ON person.id=session.person_id AND person.active=1
    WHERE session.token_hash=? AND session.expires_at>CURRENT_TIMESTAMP`)
    .bind(await sha256(token)).first();
  return row?.person_id ? String(row.person_id) : null;
}

function cleanText(value, maxLength = 1000) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function normalizeText(value) {
  return cleanText(value, 4000)
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/\s+/g, " ");
}

function normalizeDigits(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

function numberOrNull(value) {
  const normalized = normalizeDigits(value).replace(/[\s,٬،]/g, "");
  if (!normalized) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

export function bankReconciliationSummary(amountRial, appliedAmountRial) {
  const normalizeRial = (value) => {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : 0;
  };
  const grossAmountRial = normalizeRial(amountRial);
  const allocatedAmountRial = normalizeRial(appliedAmountRial);
  const unallocatedAmountRial = Math.max(grossAmountRial - allocatedAmountRial, 0);
  const overallocatedAmountRial = Math.max(allocatedAmountRial - grossAmountRial, 0);
  const fullyReconciled = grossAmountRial > 0 && allocatedAmountRial === grossAmountRial;
  const reconciliationStatus = overallocatedAmountRial > 0
    ? "ناسازگاری تخصیص؛ نیازمند بررسی"
    : fullyReconciled
      ? "تطبیق کامل"
      : allocatedAmountRial > 0
        ? "تطبیق بخشی؛ مانده نیازمند بررسی"
        : "تخصیص‌نیافته";
  return {
    allocated_amount_rial: allocatedAmountRial,
    unallocated_amount_rial: unallocatedAmountRial,
    overallocated_amount_rial: overallocatedAmountRial,
    fully_reconciled: fullyReconciled,
    reconciliation_status: reconciliationStatus,
  };
}

function profileFor(userId) {
  if (!userId) return null;
  return {
    id: userId,
    fullName: FULL_NAMES[userId],
    role: ROLES[userId],
    accessLevel: TECHNICIANS.has(userId) ? "technical" : EMPLOYEES.has(userId) ? "self" : userId === "zahra" ? "finance" : userId === "alireza" ? "operations_no_finance" : "full",
    isManager: MANAGERS.has(userId),
    canOperate: OPERATIONS.has(userId),
    canFinance: FINANCE.has(userId),
    canManageTasks: OPERATIONS.has(userId),
    canViewAllVehicles: OPERATIONS.has(userId),
    canRegisterVehicle: OPERATIONS.has(userId) || userId === "amir",
  };
}

const FORM_DEFINITIONS = Object.freeze({
  daily_almanac: { label: "سالنامه و گزارش روزانه", icon: "▤", description: "اتفاقات روز، کارهای انجام‌شده، مشکل و اقدام بعدی" },
  parts_movement: { label: "گردش روزانه قطعات", icon: "⇄", description: "ورود، خروج، تحویل، نصب یا برگشت قطعه" },
  manager_transaction: { label: "تراکنش‌های نوشته‌شده توسط مهندس", icon: "◈", description: "یادداشت مالی نیازمند تطبیق با پرینت بانک" },
  supplier_invoice: { label: "فاکتور تأمین‌کنندگان", icon: "▱", description: "فاکتور قطعه یا خدمت و وضعیت پرداخت آن" },
  purchase_contract: { label: "قولنامه خرید و فروش", icon: "✎", description: "طرفین، مبلغ، چک‌ها، تعهدات و تحویل" },
  vehicle_handover: { label: "ورود، خروج و تحویل خودرو", icon: "⌁", description: "مدارک، لوازم همراه، وضعیت بدنه و تحویل‌گیرنده" },
});
const ALL_FORM_TYPES = Object.freeze(Object.keys(FORM_DEFINITIONS));
const OPERATIONAL_FORM_TYPES = Object.freeze(["daily_almanac", "parts_movement", "vehicle_handover"]);
const EMPLOYEE_DAILY_FORM_TYPES = Object.freeze(["daily_almanac"]);
const AMIR_FORM_TYPES = Object.freeze(["daily_almanac", "vehicle_handover"]);
const FINANCIAL_FORM_TYPES = Object.freeze(["manager_transaction", "supplier_invoice", "purchase_contract"]);
const FORM_FIELDS = Object.freeze({
  daily_almanac: ["dayStatus", "activityType", "performedBy", "externalParty", "externalRole", "deliveredBy", "handedTo", "invoiceRef", "costStatus", "paymentStatus", "returnStatus", "workDone", "problems", "nextAction", "followUpAt"],
  parts_movement: ["itemName", "movementType", "quantity", "unit", "sourceOrDestination", "deliveredBy", "recipient", "invoiceRef", "note"],
  manager_transaction: ["transactionType", "amountToman", "counterparty", "sourceAccount", "destinationAccount", "trackingRef", "bankStatus", "description"],
  supplier_invoice: ["supplierName", "invoiceNumber", "lineItems", "subtotalToman", "vatToman", "discountToman", "amountToman", "paymentStatus", "allocationScope", "relatedService", "description"],
  purchase_contract: ["contractKind", "counterparty", "totalPriceToman", "depositToman", "paymentPlan", "checks", "commissionToman", "obligations", "deliveryStatus"],
  vehicle_handover: ["direction", "counterparty", "deliveredBy", "location", "expectedReturnAt", "odometer", "fuelLevel", "registrationDocument", "vehicleCard", "insuranceDocument", "saleContract", "greenCard", "jack", "wheelWrench", "jackRod", "spareTire", "spareKey", "multimedia", "bodyCondition", "missingItems"],
});
const FORM_NUMBER_FIELDS = new Set(["quantity", "amountToman", "subtotalToman", "vatToman", "discountToman", "totalPriceToman", "depositToman", "commissionToman", "odometer"]);
const FORM_BOOLEAN_FIELDS = new Set(["registrationDocument", "vehicleCard", "insuranceDocument", "saleContract", "greenCard", "jack", "wheelWrench", "jackRod", "spareTire", "spareKey", "multimedia"]);
const FORM_ENUMS = Object.freeze({
  dayStatus: new Set(["روز کاری", "تعطیل رسمی", "تعطیل مجموعه", "بدون عملیات"]),
  activityType: new Set(["تعمیر و آماده‌سازی", "تحویل و جابه‌جایی", "قطعه و انبار", "خرید و تأمین", "فروش و مشتری", "امور اداری و مدارک", "سایر"]),
  costStatus: new Set(["بدون هزینه", "مبلغ نامشخص", "نیازمند فاکتور", "به فاکتور متصل شد"]),
  paymentStatus: new Set(["بدون پرداخت", "اظهار پرداخت؛ نیازمند بانک", "قطعی طبق بانک"]),
  returnStatus: new Set(["موضوع بازگشت ندارد", "امانی/منتظر بازگشت", "برگشت داده شد", "کسری/اختلاف دارد"]),
  movementType: new Set(["ورود انبار", "خروج برای نصب", "تحویل امانی به پیمانکار", "برگشت قطعه کهنه", "برگشت به انبار"]),
  transactionType: new Set(["پرداخت", "دریافت", "انتقال داخلی", "چک/تعهد", "اصلاح/برگشت"]),
  paymentStatusInvoice: new Set(["پرداخت‌نشده", "بخشی پرداخت شده؛ نیازمند بانک", "اعلام پرداخت‌شده؛ نیازمند بانک", "تطبیق‌شده با بانک"]),
  contractKind: new Set(["خرید خودرو", "فروش خودرو", "امانی", "تهاتر"]),
  deliveryStatus: new Set(["تحویل نشده", "تحویل موقت", "تحویل کامل", "تعویض پلاک باز", "بسته‌شده"]),
  direction: new Set(["ورود خودرو", "خروج خودرو", "بازگشت خودرو", "تحویل به مشتری", "تحویل به پیمانکار"]),
  fuelLevel: new Set(["نامشخص", "خالی", "یک‌چهارم", "نصف", "سه‌چهارم", "پر"]),
  allocationScope: new Set(["خودرو انتخاب‌شده", "هزینه عمومی", "نیازمند تعیین"]),
});

function invoiceBreakdown(payload) {
  const rawLines = String(payload.lineItems || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (rawLines.length > 50) return { error:"حداکثر ۵۰ ردیف برای هر فاکتور مجاز است" };
  const lines = [];
  for (const raw of rawLines) {
    const parts = raw.split("|").map((part) => part.trim());
    const quantity = numberOrNull(parts[1]);
    const unitPriceToman = numberOrNull(parts[2]);
    if (parts.length !== 3 || !parts[0] || !(quantity > 0) || !(unitPriceToman >= 0)) return { error:"هر ردیف فاکتور باید به شکل «شرح | تعداد | مبلغ واحد تومان» باشد" };
    lines.push({ description:parts[0], quantity, lineAmountRial:Math.round(quantity * unitPriceToman * 10) });
  }
  const lineSubtotalRial = lines.reduce((sum, line) => sum + line.lineAmountRial, 0);
  const vatRial = Math.round(Number(payload.vatToman || 0) * 10);
  const discountRial = Math.round(Number(payload.discountToman || 0) * 10);
  const explicitSubtotalRial = payload.subtotalToman == null ? null : Math.round(Number(payload.subtotalToman) * 10);
  const subtotalRial = explicitSubtotalRial ?? (lines.length ? lineSubtotalRial : Number(payload.amountRial || 0) - vatRial + discountRial);
  if ([subtotalRial, vatRial, discountRial].some((value) => !Number.isSafeInteger(value) || value < 0)) return { error:"جمع جزء، مالیات و تخفیف باید مبلغ معتبر و غیرمنفی باشند" };
  if (lines.length && subtotalRial !== lineSubtotalRial) return { error:"جمع ردیف‌های فاکتور با جمع جزء برابر نیست" };
  if (subtotalRial + vatRial - discountRial !== Number(payload.amountRial)) return { error:"مبلغ کل باید برابر جمع جزء به‌علاوه مالیات و منهای تخفیف باشد" };
  return { lines, subtotalRial, vatRial, discountRial };
}

function allowedFormTypes(profile, mode = "view") {
  if (profile.isManager) return [...ALL_FORM_TYPES];
  if (profile.id === "zahra") return mode === "create" ? ["supplier_invoice", "purchase_contract"] : [...FINANCIAL_FORM_TYPES];
  if (profile.id === "alireza") return [...OPERATIONAL_FORM_TYPES];
  if (profile.id === "amir") return [...AMIR_FORM_TYPES];
  if (EMPLOYEES.has(profile.id)) return [...EMPLOYEE_DAILY_FORM_TYPES];
  return [];
}

function sanitizeFormPayload(formType, input) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const payload = {};
  for (const field of FORM_FIELDS[formType] || []) {
    if (FORM_BOOLEAN_FIELDS.has(field)) payload[field] = source[field] === true || source[field] === "true" || source[field] === "on";
    else if (FORM_NUMBER_FIELDS.has(field)) payload[field] = numberOrNull(source[field]);
    else payload[field] = cleanText(source[field], field === "description" || field === "workDone" || field === "obligations" || field === "bodyCondition" || field === "lineItems" ? 4000 : 1200);
  }
  payload.amountRial = payload.amountToman == null ? null : Math.round(payload.amountToman * 10);
  payload.totalPriceRial = payload.totalPriceToman == null ? null : Math.round(payload.totalPriceToman * 10);
  payload.depositRial = payload.depositToman == null ? null : Math.round(payload.depositToman * 10);
  payload.commissionRial = payload.commissionToman == null ? null : Math.round(payload.commissionToman * 10);
  if (formType === "manager_transaction") payload.bankStatus = "نیازمند تطبیق";
  if (formType === "daily_almanac") {
    payload.dayStatus ||= "روز کاری";
    payload.activityType ||= "سایر";
    payload.performedBy ||= "";
    payload.costStatus ||= "بدون هزینه";
    payload.paymentStatus ||= "بدون پرداخت";
    payload.returnStatus ||= "موضوع بازگشت ندارد";
  }
  if (formType === "vehicle_handover") payload.fuelLevel ||= "نامشخص";
  return payload;
}

function validateFormPayload(formType, payload, vehicleId) {
  if (formType === "daily_almanac") {
    if (!FORM_ENUMS.dayStatus.has(payload.dayStatus) || !FORM_ENUMS.activityType.has(payload.activityType) || !FORM_ENUMS.costStatus.has(payload.costStatus) || !FORM_ENUMS.paymentStatus.has(payload.paymentStatus) || !FORM_ENUMS.returnStatus.has(payload.returnStatus)) return "یکی از وضعیت‌های سالنامه معتبر نیست";
    if (payload.dayStatus === "روز کاری" && !payload.workDone) return "شرح کارهای انجام‌شده در روز کاری الزامی است";
    if (payload.paymentStatus === "قطعی طبق بانک") return "سالنامه نمی‌تواند پرداخت را قطعی بانکی کند؛ تراکنش باید در مرکز مالی به پرینت بانک متصل شود";
  }
  if (formType === "parts_movement" && (!payload.itemName || !FORM_ENUMS.movementType.has(payload.movementType) || !(payload.quantity > 0))) return "نام قطعه، نوع گردش و تعداد معتبر الزامی است";
  if (formType === "manager_transaction" && (!FORM_ENUMS.transactionType.has(payload.transactionType) || !(payload.amountToman > 0))) return "نوع تراکنش و مبلغ معتبر الزامی است";
  if (formType === "supplier_invoice" && (!payload.supplierName || !(payload.amountToman > 0))) return "نام تأمین‌کننده و مبلغ معتبر الزامی است";
  if (formType === "supplier_invoice" && !FORM_ENUMS.paymentStatusInvoice.has(payload.paymentStatus || "پرداخت‌نشده")) return "وضعیت پرداخت فاکتور معتبر نیست";
  if (formType === "supplier_invoice" && !FORM_ENUMS.allocationScope.has(payload.allocationScope || "نیازمند تعیین")) return "نوع تخصیص فاکتور معتبر نیست";
  if (formType === "supplier_invoice" && payload.allocationScope === "خودرو انتخاب‌شده" && !vehicleId) return "برای تخصیص فاکتور به خودرو، انتخاب خودرو الزامی است";
  if (formType === "supplier_invoice" && payload.allocationScope === "هزینه عمومی" && vehicleId) return "فاکتور عمومی نباید هم‌زمان به خودرو متصل شود";
  if (formType === "supplier_invoice") { const breakdown = invoiceBreakdown(payload); if (breakdown.error) return breakdown.error; }
  if (formType === "purchase_contract" && (!vehicleId || !FORM_ENUMS.contractKind.has(payload.contractKind) || !payload.counterparty || !(payload.totalPriceToman > 0) || !FORM_ENUMS.deliveryStatus.has(payload.deliveryStatus || "تحویل نشده"))) return "خودرو، نوع قولنامه، طرف معامله، مبلغ کل و وضعیت تحویل معتبر الزامی است";
  if (formType === "vehicle_handover" && (!vehicleId || !FORM_ENUMS.direction.has(payload.direction) || !payload.counterparty || !FORM_ENUMS.fuelLevel.has(payload.fuelLevel || "نامشخص"))) return "خودرو، نوع ورود/خروج، تحویل‌دهنده یا تحویل‌گیرنده و سوخت معتبر الزامی است";
  return null;
}

function structuredFormTitle(formType, payload) {
  if (formType === "parts_movement") return `گردش قطعه${payload.itemName ? ` · ${payload.itemName}` : ""}`;
  if (formType === "manager_transaction") return `تراکنش دست‌نویس مهندس${payload.counterparty ? ` · ${payload.counterparty}` : ""}`;
  if (formType === "supplier_invoice") return `فاکتور تأمین‌کننده${payload.supplierName ? ` · ${payload.supplierName}` : ""}`;
  if (formType === "purchase_contract") return `قولنامه ${payload.contractKind || "خودرو"}${payload.counterparty ? ` · ${payload.counterparty}` : ""}`;
  if (formType === "vehicle_handover") return `${payload.direction || "تحویل"} خودرو`;
  return FORM_DEFINITIONS[formType]?.label || "فرم پارساکار";
}

function randomDomainIntegerId() {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return 1_000_000_000 + (values[0] % 1_000_000_000);
}

function validSourceSubmissionId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}

function domainStatusFor(formType, payload) {
  if (formType === "manager_transaction") return "نیازمند تطبیق";
  if (formType === "supplier_invoice") return payload.paymentStatus || "پرداخت‌نشده";
  if (formType === "purchase_contract") return payload.deliveryStatus || "تحویل نشده";
  return "ثبت‌شده";
}

function homeFor(userId) {
  if (MANAGERS.has(userId)) return "/manager-v18";
  if (userId === "alireza") return "/alireza-v18";
  if (userId === "zahra") return "/finance-v18";
  if (EMPLOYEES.has(userId)) return "/employee-v18";
  if (TECHNICIANS.has(userId)) return "/technical-v19";
  return null;
}

function taskInboxFor(userId) {
  if (userId === "alireza") return "/alireza-v18#tasks";
  if (MANAGERS.has(userId)) return "/manager-v18#tasks";
  if (EMPLOYEES.has(userId)) return "/employee-v18#tasks";
  if (TECHNICIANS.has(userId)) return "/technical-v19";
  return "/notifications-v18";
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  const expected = new URL(request.url).origin;
  if (origin) return origin === expected;
  const referer = request.headers.get("referer");
  if (referer) {
    try { return new URL(referer).origin === expected; } catch { return false; }
  }
  return false;
}

function jsonError(message, status) {
  return Response.json({ error: message }, { status });
}

function securityHeaders(response, { html = false, api = false } = {}) {
  const headers = new Headers(response.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()");
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  headers.set("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  headers.set("x-parsacar-release", VERSION);
  if (html || api) headers.set("cache-control", "no-store, max-age=0");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function redirect(request, path) {
  return Response.redirect(new URL(path, request.url).toString(), 302);
}

async function assetResponse(request, env, assetPath, html = false) {
  const response = await env.ASSETS.fetch(new Request(new URL(assetPath, request.url), { method: "GET", headers: request.headers }));
  return securityHeaders(response, { html });
}

function notFound() {
  return securityHeaders(new Response("صفحه پیدا نشد", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }), { html: true });
}

function validPushEndpoint(value) {
  try {
    const url = new URL(String(value));
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return host === "push.apple.com"
      || host.endsWith(".push.apple.com")
      || host === "fcm.googleapis.com"
      || host.endsWith(".push.services.mozilla.com")
      || host === "updates.push.services.mozilla.com"
      || host.endsWith(".notify.windows.com")
      || host.endsWith(".push.microsoft.com");
  } catch {
    return false;
  }
}

function base64UrlJson(value) {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

async function vapidAuthorization(endpoint, env) {
  if (!env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) throw new Error("VAPID_NOT_CONFIGURED");
  const key = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_PRIVATE_JWK), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const target = new URL(endpoint);
  const header = base64UrlJson({ typ: "JWT", alg: "ES256" });
  const payload = base64UrlJson({ aud: target.origin, exp: Math.floor(Date.now() / 1000) + (12 * 60 * 60), sub: "mailto:admin@parsacar.ir" });
  const input = `${header}.${payload}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(input));
  return `vapid t=${input}.${base64Url(new Uint8Array(signature))}, k=${env.VAPID_PUBLIC_KEY}`;
}

async function sendEmptyPush(endpoint, env, urgency = "normal") {
  if (!validPushEndpoint(endpoint)) return { ok: false, status: 400, terminal: true };
  const authorization = await vapidAuthorization(endpoint, env);
  const response = await fetch(endpoint, { method: "POST", headers: { Authorization: authorization, TTL: "300", Urgency: urgency } });
  return { ok: response.ok, status: response.status, terminal: response.status === 404 || response.status === 410 };
}

async function pushUser(env, userId, urgency = "normal") {
  if (!env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) return;
  const subscriptions = await env.DB.prepare("SELECT id,endpoint FROM push_subscriptions WHERE user_id=? AND active=1 ORDER BY updated_at DESC LIMIT 12").bind(userId).all();
  for (const subscription of subscriptions.results) {
    try {
      const result = await sendEmptyPush(String(subscription.endpoint), env, urgency);
      if (result.ok) {
        await env.DB.prepare("UPDATE push_subscriptions SET last_success_at=CURRENT_TIMESTAMP,failure_count=0,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(subscription.id).run();
      } else if (result.terminal) {
        await env.DB.prepare("UPDATE push_subscriptions SET active=0,failure_count=failure_count+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(subscription.id).run();
      } else {
        await env.DB.prepare("UPDATE push_subscriptions SET failure_count=failure_count+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(subscription.id).run();
      }
    } catch (error) {
      console.log(JSON.stringify({ event: "event_push_error", userId, subscriptionId: subscription.id, message: String(error?.message || error) }));
    }
  }
}

async function createNotification(env, ctx, targetUserId, actorUserId, eventType, title, body, linkUrl, entityType, entityId, urgency = "normal") {
  if (!KNOWN_USERS.has(targetUserId)) return null;
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO app_notifications (id,target_user_id,actor_user_id,event_type,title,body,link_url,entity_type,entity_id) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(id, targetUserId, actorUserId || null, eventType, cleanText(title, 200), cleanText(body, 600), cleanText(linkUrl, 300) || null, entityType || null, entityId == null ? null : String(entityId)).run();
  const promise = pushUser(env, targetUserId, urgency);
  if (ctx?.waitUntil) ctx.waitUntil(promise);
  else await promise;
  return id;
}

async function userIdForFullName(db, fullName) {
  const normalized = normalizeText(fullName);
  const known = Object.entries(FULL_NAMES).find(([, name]) => normalizeText(name) === normalized);
  if (known) return known[0];
  const row = await db.prepare("SELECT id FROM people WHERE full_name=? AND active=1 LIMIT 1").bind(fullName).first();
  return row?.id ? String(row.id) : null;
}

function tehranParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date);
  const object = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${object.year}-${object.month}-${object.day}`, time: `${object.hour}:${object.minute}` };
}

async function dispatchScheduledPush(env, controller) {
  if (!env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) return;
  const now = tehranParts(new Date(controller?.scheduledTime || Date.now()));
  const rules = await env.DB.prepare("SELECT * FROM notification_rules WHERE enabled=1 AND local_time=? ORDER BY rule_key").bind(now.time).all();
  for (const rule of rules.results) {
    const subscriptions = await env.DB.prepare("SELECT id,endpoint FROM push_subscriptions WHERE active=1 AND user_id=? ORDER BY updated_at DESC").bind(rule.target_user_id).all();
    for (const subscription of subscriptions.results) {
      const prior = await env.DB.prepare("SELECT id FROM push_notification_dispatches WHERE rule_key=? AND local_date=? AND subscription_id=? LIMIT 1").bind(rule.rule_key, now.date, subscription.id).first();
      if (prior) continue;
      try {
        const result = await sendEmptyPush(String(subscription.endpoint), env, String(rule.urgency || "normal"));
        if (result.ok) {
          await env.DB.batch([
            env.DB.prepare("INSERT INTO push_notification_dispatches (rule_key,local_date,subscription_id,http_status) VALUES (?,?,?,?)").bind(rule.rule_key, now.date, subscription.id, result.status),
            env.DB.prepare("UPDATE push_subscriptions SET last_success_at=CURRENT_TIMESTAMP,failure_count=0,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(subscription.id),
          ]);
        } else if (result.terminal) {
          await env.DB.prepare("UPDATE push_subscriptions SET active=0,failure_count=failure_count+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(subscription.id).run();
        }
      } catch (error) {
        console.log(JSON.stringify({ event: "scheduled_push_error", rule: rule.rule_key, message: String(error?.message || error) }));
      }
    }
  }
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

async function canAccessVehicle(env, profile, vehicleId) {
  if (profile.canViewAllVehicles || profile.canFinance) {
    return Boolean(await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first());
  }
  const row = await env.DB.prepare(`SELECT id FROM vehicles WHERE id=? AND (
    current_responsible=? OR EXISTS (
      SELECT 1 FROM work_orders WHERE work_orders.vehicle_id=vehicles.id AND (contractor=? OR delivered_by=?)
	) OR EXISTS (
	  SELECT 1 FROM tasks WHERE tasks.vehicle_id=vehicles.id AND (assignee=? OR collaborator=?)
    )
  )`).bind(vehicleId, profile.fullName, profile.fullName, profile.fullName, profile.fullName, profile.fullName).first();
  return Boolean(row);
}

function sanitizeVehicleIntake(row, canFinance) {
  if (!row) return null;
  if (canFinance) return row;
  const { purchase_price_rial: _purchasePrice, deposit_rial: _deposit, ...safe } = row;
  return safe;
}

async function handleVehicleDossier(request, env, profile) {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/api\/vehicles\/([^/]+)\/dossier$/);
  if (!match || request.method !== "GET") return null;
  const vehicleId = decodeURIComponent(match[1]);
  if (!await canAccessVehicle(env, profile, vehicleId)) return jsonError("پرونده خودرو پیدا نشد یا دسترسی مجاز نیست", 404);
  const [vehicle, identity, tasks, workOrders, movements, documents, insurance, intake, files, finance, history, masterEvents, masterParts] = await Promise.all([
    env.DB.prepare("SELECT id,name,plate,model_year,color,lifecycle_stage,status,status_tone,current_location,current_responsible,open_action,follow_up_at,insurance_expires_at,sold,created_at,updated_at FROM vehicles WHERE id=?").bind(vehicleId).first(),
    env.DB.prepare("SELECT chassis_number,engine_number,ownership_type,entry_date,title_document_status,power_of_attorney_status,inspection_status,updated_at FROM vehicle_identity_details WHERE vehicle_id=?").bind(vehicleId).first(),
    env.DB.prepare("SELECT id,title,description,assignee,collaborator,due_at,priority,status,created_at,updated_at FROM tasks WHERE vehicle_id=? ORDER BY CASE WHEN status NOT IN ('تأییدشده','لغوشده') THEN 0 ELSE 1 END,updated_at DESC LIMIT 100").bind(vehicleId).all(),
    env.DB.prepare("SELECT id,contractor,service_type,description,assigned_by,delivered_by,due_at,status,quality_status,notes,created_at,updated_at FROM work_orders WHERE vehicle_id=? ORDER BY updated_at DESC LIMIT 100").bind(vehicleId).all(),
    env.DB.prepare("SELECT id,from_location,to_location,purpose,handed_to,moved_by,expected_return_at,returned_at,created_at FROM vehicle_movements WHERE vehicle_id=? ORDER BY created_at DESC LIMIT 100").bind(vehicleId).all(),
    env.DB.prepare("SELECT id,document_type,status,document_number,issued_at,expires_at,notes,confidence,review_status,created_by,created_at,updated_at FROM vehicle_documents WHERE vehicle_id=? ORDER BY updated_at DESC LIMIT 100").bind(vehicleId).all(),
    env.DB.prepare("SELECT id,policy_type,insurer,policy_number,starts_at,expires_at,status,notes,created_by,created_at,updated_at FROM insurance_policies WHERE vehicle_id=? ORDER BY expires_at DESC,id DESC LIMIT 50").bind(vehicleId).all(),
    env.DB.prepare("SELECT * FROM vehicle_intakes WHERE vehicle_id=? ORDER BY created_at DESC LIMIT 1").bind(vehicleId).first(),
    env.DB.prepare(profile.canFinance
      ? "SELECT id,entity_type,entity_id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE vehicle_id=? ORDER BY created_at DESC LIMIT 150"
      : "SELECT id,entity_type,entity_id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE vehicle_id=? AND entity_type NOT IN ('finance_transaction','vehicle_expense','financial_entry') ORDER BY created_at DESC LIMIT 150").bind(vehicleId).all(),
    profile.canFinance
      ? env.DB.prepare("SELECT id,transaction_type,amount_rial,counterparty,occurred_at,tracking_ref,bank_status,review_status,description,created_by,created_at FROM finance_transactions WHERE vehicle_id=? ORDER BY occurred_at DESC,id DESC LIMIT 150").bind(vehicleId).all()
      : Promise.resolve({ results: [] }),
    env.DB.prepare("SELECT actor,action,created_at FROM audit_logs WHERE entity_type='vehicle' AND entity_id=? ORDER BY created_at DESC LIMIT 100").bind(vehicleId).all(),
    env.DB.prepare(profile.canFinance
      ? "SELECT id,occurred_on,event_type,description,amount_rial,record_state,source_record_id FROM master_operational_events WHERE canonical_vehicle_id=? ORDER BY occurred_on DESC,source_row_number DESC LIMIT 500"
      : "SELECT id,occurred_on,event_type,event_type AS description,NULL AS amount_rial,record_state,source_record_id FROM master_operational_events WHERE canonical_vehicle_id=? AND amount_rial IS NULL ORDER BY occurred_on DESC,source_row_number DESC LIMIT 500").bind(vehicleId).all(),
    env.DB.prepare("SELECT p.event_id,p.item_name,p.quantity,p.unit,p.movement_type,p.match_state,e.occurred_on FROM master_event_parts p JOIN master_operational_events e ON e.id=p.event_id WHERE e.canonical_vehicle_id=? ORDER BY e.occurred_on DESC,p.item_name LIMIT 500").bind(vehicleId).all(),
  ]);
  if (!vehicle) return jsonError("پرونده خودرو پیدا نشد", 404);
  const openTasks = tasks.results.filter((row) => !["تأییدشده", "لغوشده"].includes(String(row.status)));
  const openWorkOrders = workOrders.results.filter((row) => !["تکمیل‌شده", "لغوشده", "تأیید نهایی"].includes(String(row.status)));
  const missingDocuments = documents.results.filter((row) => !["موجود", "تأییدشده"].includes(String(row.status)));
  const financialTotals = profile.canFinance ? finance.results.reduce((totals, row) => {
    const amount = Number(row.amount_rial || 0);
    const incoming = /دریافت|فروش|درآمد/.test(String(row.transaction_type || ""));
    totals[incoming ? "incomingRial" : "outgoingRial"] += amount;
    totals.netRial += incoming ? amount : -amount;
    return totals;
  }, { incomingRial:0, outgoingRial:0, netRial:0 }) : null;
  if (profile.canFinance) {
    await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)")
      .bind(profile.fullName, "مشاهده پرونده مالی خودرو", "vehicle", vehicleId, JSON.stringify({ route:url.pathname })).run();
  }
  return Response.json({
    vehicle,
    identity: identity || null,
    summary: {
      openTaskCount: openTasks.length,
      openWorkOrderCount: openWorkOrders.length,
      missingDocumentCount: missingDocuments.length,
      latestMovement: movements.results[0] || null,
      nextAction: vehicle.open_action || openTasks[0]?.title || openWorkOrders[0]?.description || null,
    },
    tasks: tasks.results,
    workOrders: workOrders.results,
    movements: movements.results,
    documents: documents.results,
    insurance: insurance.results,
    intake: sanitizeVehicleIntake(intake, profile.canFinance),
    files: files.results.map((row) => ({ ...row, url:`/api/files/${encodeURIComponent(String(row.id))}` })),
    finance: profile.canFinance ? { totals:financialTotals, transactions:finance.results } : null,
    masterEvents: masterEvents.results,
    masterParts: masterParts.results,
    history: history.results,
  }, { headers: { "cache-control":"private, no-store" } });
}

async function handleTaskExtensions(request, env, profile) {
  const url = new URL(request.url);
  const attachmentMatch = url.pathname.match(/^\/api\/tasks\/(\d+)\/attachments$/);
  if (!attachmentMatch || request.method !== "GET") return null;
  if (TECHNICIANS.has(profile.id)) return jsonError("میز فنی به وظایف عمومی دسترسی ندارد", 403);
  const taskId = Number(attachmentMatch[1]);
  const task = await env.DB.prepare("SELECT id,assignee,collaborator FROM tasks WHERE id=?").bind(taskId).first();
  if (!task) return jsonError("وظیفه پیدا نشد", 404);
  if (!profile.canManageTasks && ![String(task.assignee || ""), String(task.collaborator || "")].includes(profile.fullName)) return jsonError("دسترسی به پیوست‌های این وظیفه مجاز نیست", 403);
  const rows = await env.DB.prepare("SELECT id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE entity_type='task' AND entity_id=? ORDER BY created_at DESC").bind(String(taskId)).all();
  return Response.json({
    taskId,
    attachments: rows.results.map((row) => ({ ...row, url: `/api/files/${encodeURIComponent(String(row.id))}` })),
  }, { headers: { "cache-control": "no-store" } });
}


function performancePercent(numerator, denominator) {
  if (!denominator) return 0;
  return Math.round((Number(numerator || 0) / Number(denominator)) * 100);
}

async function handleEmployeePerformance(request, env, profile) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/management/employee-performance" || request.method !== "GET") return null;
  if (!profile.isManager) return jsonError("گزارش عملکرد فقط برای مدیران مجموعه مجاز است", 403);

  const [taskRows, reportRows, masterRows] = await Promise.all([
    env.DB.prepare(`SELECT assignee AS full_name,
      COUNT(*) AS assigned_count,
      SUM(CASE WHEN status='تأییدشده' THEN 1 ELSE 0 END) AS approved_count,
      SUM(CASE WHEN status='انجام‌شده و منتظر بررسی' THEN 1 ELSE 0 END) AS awaiting_review_count,
      SUM(CASE WHEN status='برگشت برای اصلاح' THEN 1 ELSE 0 END) AS returned_count,
      SUM(CASE WHEN status NOT IN ('تأییدشده','لغوشده') AND due_at IS NOT NULL AND datetime(due_at)<CURRENT_TIMESTAMP THEN 1 ELSE 0 END) AS overdue_count,
      SUM(CASE WHEN status='تأییدشده' AND (due_at IS NULL OR datetime(updated_at)<=datetime(due_at)) THEN 1 ELSE 0 END) AS on_time_count,
      SUM(CASE WHEN status IN ('تأییدشده','برگشت برای اصلاح') THEN 1 ELSE 0 END) AS reviewed_count
      FROM tasks
      WHERE assignee IS NOT NULL AND TRIM(assignee)<>''
      GROUP BY assignee`).all(),
    env.DB.prepare(`SELECT created_by AS full_name,COUNT(*) AS reports_30d
      FROM business_forms
      WHERE form_type='daily_almanac' AND datetime(created_at)>=datetime('now','-30 days')
      GROUP BY created_by`).all(),
    env.DB.prepare(`SELECT p.person_id,COUNT(DISTINCT p.event_id) AS historical_events,
      COUNT(DISTINCT CASE WHEN x.event_id IS NOT NULL THEN p.event_id END) AS historical_part_events
      FROM master_event_people p
      JOIN master_operational_events e ON e.id=p.event_id
      LEFT JOIN master_event_parts x ON x.event_id=e.id
      WHERE p.relation_role='مجری/پیگیری' AND p.match_state='قطعی از عبارت انجام‌دهنده/پیگیری'
      GROUP BY p.person_id`).all(),
  ]);

  const taskByName = new Map(taskRows.results.map((row) => [String(row.full_name), row]));
  const reportsByName = new Map(reportRows.results.map((row) => [String(row.full_name), Number(row.reports_30d || 0)]));
  const masterById = new Map(masterRows.results.map((row) => [String(row.person_id), row]));
  const staffIds = ["alireza", "amir", "dariush", "abolfazl", "yousef", "moslem"];
  const employees = staffIds.map((id) => {
    const row = taskByName.get(FULL_NAMES[id]) || {};
    const assigned = Number(row.assigned_count || 0);
    const approved = Number(row.approved_count || 0);
    const reviewed = Number(row.reviewed_count || 0);
    const returned = Number(row.returned_count || 0);
    const reports30d = reportsByName.get(FULL_NAMES[id]) || 0;
    const completionRate = performancePercent(approved, assigned);
    const onTimeRate = performancePercent(row.on_time_count, approved);
    const qualityRate = reviewed ? performancePercent(Math.max(0, reviewed - returned), reviewed) : 0;
    const reportingRate = Math.min(100, Math.round((reports30d / 20) * 100));
    const sufficientData = assigned >= 3;
    const provisionalScore = sufficientData
      ? Math.round(completionRate * 0.35 + onTimeRate * 0.30 + qualityRate * 0.20 + reportingRate * 0.15)
      : null;
    return {
      id, fullName: FULL_NAMES[id], role: ROLES[id], assigned, approved,
      awaitingReview: Number(row.awaiting_review_count || 0),
      overdue: Number(row.overdue_count || 0), returned, reports30d,
      completionRate, onTimeRate, qualityRate, reportingRate, provisionalScore, sufficientData,
      historicalMasterEvents:Number(masterById.get(id)?.historical_events || 0),
      historicalMasterPartEvents:Number(masterById.get(id)?.historical_part_events || 0),
    };
  });

  return Response.json({
    period: { rollingDays: 30, expectedReports: 20 },
    methodology: {
      completion: 35, onTime: 30, quality: 20, reporting: 15, minimumAssignedTasks: 3,
      note: "این امتیاز اولیه است و برای رتبه‌بندی یا تصمیم حقوقی کافی نیست؛ سختی وظیفه و تأیید مدیر باید جداگانه بررسی شود.",
      masterNote: "فعالیت‌های تاریخی فایل مادر جدا از امتیاز زنده نمایش داده می‌شوند تا دوباره‌شماری یا ارزیابی نادرست ایجاد نشود.",
    },
    employees,
  }, { headers: { "cache-control": "private, no-store" } });
}

async function handleTechnical(request, env, ctx, profile) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/technical/")) return null;
  if (!TECHNICIANS.has(profile.id)) return jsonError("این بخش فقط برای کارتابل فنی تعریف شده است", 403);

  if (url.pathname === "/api/technical/bootstrap" && request.method === "GET") {
    const rows = await env.DB.prepare(`SELECT w.id,w.vehicle_id,w.contractor,w.service_type,w.description,w.delivered_by,w.due_at,w.status,w.notes,w.created_at,w.updated_at,
      v.name AS vehicle_name,v.plate,v.current_location,
      COALESCE(s.title,w.service_type) AS service_title,
      (SELECT u.progress_percent FROM work_order_updates u WHERE u.work_order_id=w.id ORDER BY u.id DESC LIMIT 1) AS progress_percent,
      (SELECT u.next_follow_up_at FROM work_order_updates u WHERE u.work_order_id=w.id ORDER BY u.id DESC LIMIT 1) AS next_follow_up_at,
      (SELECT COUNT(*) FROM attachments a WHERE a.entity_type='work_order' AND a.entity_id=CAST(w.id AS TEXT)) AS attachment_count
      FROM work_orders w
      JOIN vehicles v ON v.id=w.vehicle_id
      LEFT JOIN work_order_links l ON l.work_order_id=w.id
      LEFT JOIN service_catalog s ON s.id=l.service_id
      WHERE w.contractor=? OR w.delivered_by=?
      ORDER BY CASE WHEN w.status IN ('تأیید نهایی','لغوشده') THEN 1 ELSE 0 END,w.updated_at DESC,w.id DESC LIMIT 120`).bind(profile.fullName, profile.fullName).all();
    return Response.json({ profile, workOrders: rows.results }, { headers: { "cache-control": "no-store" } });
  }

  const detailMatch = url.pathname.match(/^\/api\/technical\/work-orders\/(\d+)$/);
  if (detailMatch && request.method === "GET") {
    const id = Number(detailMatch[1]);
    const workOrder = await env.DB.prepare(`SELECT w.id,w.vehicle_id,w.contractor,w.service_type,w.description,w.delivered_by,w.due_at,w.status,w.notes,w.created_at,w.updated_at,
      v.name AS vehicle_name,v.plate,v.current_location,
      COALESCE(s.title,w.service_type) AS service_title,
      (SELECT u.progress_percent FROM work_order_updates u WHERE u.work_order_id=w.id ORDER BY u.id DESC LIMIT 1) AS progress_percent
      FROM work_orders w JOIN vehicles v ON v.id=w.vehicle_id
      LEFT JOIN work_order_links l ON l.work_order_id=w.id
      LEFT JOIN service_catalog s ON s.id=l.service_id
      WHERE w.id=? AND (w.contractor=? OR w.delivered_by=?)`).bind(id, profile.fullName, profile.fullName).first();
    if (!workOrder) return jsonError("دستورکار فنی پیدا نشد یا به شما ارجاع نشده است", 404);
    const [updates, files] = await Promise.all([
      env.DB.prepare("SELECT id,status,progress_percent,note,next_follow_up_at,created_by,created_at FROM work_order_updates WHERE work_order_id=? ORDER BY id DESC LIMIT 80").bind(id).all(),
      env.DB.prepare("SELECT id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE entity_type='work_order' AND entity_id=? ORDER BY created_at DESC").bind(String(id)).all(),
    ]);
    return Response.json({ workOrder, updates: updates.results, files: files.results.map((row) => ({ ...row, url: `/api/files/${encodeURIComponent(String(row.id))}` })) }, { headers: { "cache-control": "no-store" } });
  }

  if (detailMatch && request.method === "PATCH") {
    const id = Number(detailMatch[1]);
    const before = await env.DB.prepare("SELECT * FROM work_orders WHERE id=? AND (contractor=? OR delivered_by=?)").bind(id, profile.fullName, profile.fullName).first();
    if (!before) return jsonError("دستورکار فنی پیدا نشد یا به شما ارجاع نشده است", 404);
    const payload = await request.json();
    const status = cleanText(payload.status, 60);
    const allowed = new Set(["پذیرش‌شده", "در حال انجام", "متوقف/نیازمند تصمیم", "منتظر قطعه", "آماده تحویل"]);
    if (!allowed.has(status)) return jsonError("وضعیت دستورکار فنی نامعتبر است", 400);
    const note = cleanText(payload.note, 1600);
    if (!note) return jsonError("شرح پیگیری الزامی است", 400);
    const progressValue = numberOrNull(payload.progressPercent);
    const progress = progressValue == null ? null : Math.min(100, Math.max(0, Math.round(progressValue)));
    const nextFollowUpAt = cleanText(payload.nextFollowUpAt, 80) || null;
    const now = new Date().toISOString();
    const vehicleStatus = status === "منتظر قطعه" ? "منتظر قطعه" : status === "آماده تحویل" ? "آماده تحویل از تعمیرکار" : "در دست اقدام فنی";
    const tone = status === "متوقف/نیازمند تصمیم" ? "red" : status === "در حال انجام" ? "blue" : "amber";
    await env.DB.batch([
      env.DB.prepare("UPDATE work_orders SET status=?,due_at=COALESCE(?,due_at),updated_at=? WHERE id=?").bind(status, nextFollowUpAt, now, id),
      env.DB.prepare("INSERT INTO work_order_updates (work_order_id,status,progress_percent,note,next_follow_up_at,created_by) VALUES (?,?,?,?,?,?)").bind(id, status, progress, note, nextFollowUpAt, profile.fullName),
      env.DB.prepare("UPDATE vehicles SET status=?,status_tone=?,current_responsible=?,open_action=?,follow_up_at=?,updated_at=? WHERE id=?").bind(vehicleStatus, tone, profile.fullName, note, nextFollowUpAt || before.due_at || "بدون مهلت", now, before.vehicle_id),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "ثبت پیشرفت از کارتابل فنی", "work_order", String(id), JSON.stringify(before), JSON.stringify({ status, progressPercent: progress, note, nextFollowUpAt })),
    ]);
    const urgency = ["متوقف/نیازمند تصمیم", "آماده تحویل"].includes(status) ? "high" : "normal";
    const notificationTitle = status === "آماده تحویل" ? "دستورکار آماده تحویل" : status === "متوقف/نیازمند تصمیم" ? "دستورکار نیازمند تصمیم" : "پیشرفت دستورکار فنی";
    await Promise.all(["pejman", "mobin"].map((target) => createNotification(env, ctx, target, profile.id, "گزارش فنی", notificationTitle, `دستورکار #${id} · ${status} · ${note}`, "/operations-v18#work-orders", "work_order", id, urgency)));
    return Response.json({ ok: true, status, progressPercent: progress });
  }

  return jsonError("مسیر کارتابل فنی پیدا نشد", 404);
}

async function handleNotifications(request, env, profile) {
  const url = new URL(request.url);
  if ((url.pathname === "/api/notifications" || url.pathname === "/api/notifications/inbox") && request.method === "GET") {
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));
    const rows = await env.DB.prepare("SELECT id,event_type,title,body,link_url,entity_type,entity_id,read_at,created_at FROM app_notifications WHERE target_user_id=? ORDER BY created_at DESC LIMIT ?").bind(profile.id, limit).all();
    const notifications = rows.results.map((row) => ({
      id: row.id,
      kind: row.event_type,
      title: row.title,
      detail: row.body,
      linkUrl: row.link_url,
      entityType: row.entity_type,
      entityId: row.entity_id,
      readAt: row.read_at,
      createdAt: row.created_at,
      tone: row.read_at ? "neutral" : "warning",
    }));
    return Response.json({ notifications, unreadCount: notifications.filter((item) => !item.readAt).length }, { headers: { "cache-control": "no-store" } });
  }
  const match = url.pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (match && request.method === "PATCH") {
    await env.DB.prepare("UPDATE app_notifications SET read_at=COALESCE(read_at,CURRENT_TIMESTAMP) WHERE id=? AND target_user_id=?").bind(decodeURIComponent(match[1]), profile.id).run();
    return Response.json({ ok: true });
  }
  return null;
}

async function handlePush(request, env, profile) {
  const url = new URL(request.url);
  if (url.pathname === "/api/push/public-key" && request.method === "GET") {
    if (!env.VAPID_PUBLIC_KEY) return jsonError("کلید اعلان سرور هنوز تنظیم نشده است", 503);
    return Response.json({ publicKey: env.VAPID_PUBLIC_KEY, user: profile.id });
  }
  if (url.pathname === "/api/push/status" && request.method === "GET") {
    const [rules, subscriptions] = await Promise.all([
      env.DB.prepare("SELECT rule_key,local_time,title,body,urgency,enabled FROM notification_rules WHERE target_user_id=? ORDER BY local_time").bind(profile.id).all(),
      env.DB.prepare("SELECT id,device_label,active,last_success_at,failure_count,created_at,updated_at FROM push_subscriptions WHERE user_id=? ORDER BY updated_at DESC").bind(profile.id).all(),
    ]);
    return Response.json({ configured: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK), rules: rules.results, subscriptions: subscriptions.results });
  }
  if (url.pathname === "/api/push/subscribe" && request.method === "POST") {
    const payload = await request.json();
    const endpoint = cleanText(payload?.endpoint, 2000);
    const p256dh = cleanText(payload?.keys?.p256dh, 500);
    const auth = cleanText(payload?.keys?.auth, 500);
    if (!validPushEndpoint(endpoint) || !p256dh || !auth) return jsonError("اشتراک اعلان معتبر نیست", 400);
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth,device_label,active,updated_at) VALUES (?,?,?,?,?,?,1,CURRENT_TIMESTAMP) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,device_label=excluded.device_label,active=1,updated_at=CURRENT_TIMESTAMP")
      .bind(id, profile.id, endpoint, p256dh, auth, cleanText(payload.deviceLabel, 120) || "مرورگر کاربر").run();
    return Response.json({ ok: true }, { status: 201 });
  }
  if (url.pathname === "/api/push/unsubscribe" && request.method === "POST") {
    const endpoint = cleanText((await request.json())?.endpoint, 2000);
    if (endpoint) await env.DB.prepare("UPDATE push_subscriptions SET active=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND endpoint=?").bind(profile.id, endpoint).run();
    return Response.json({ ok: true });
  }
  if (url.pathname === "/api/push/test" && request.method === "POST") {
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) return jsonError("تنظیم VAPID سرور کامل نشده است", 503);
    await createNotification(env, null, profile.id, profile.id, "آزمایش اعلان", "اعلان آزمایشی پارساکار", "اعلان این دستگاه با موفقیت به حساب شما متصل است.", "/notifications-v18", "user", profile.id, "high");
    return Response.json({ ok: true, sent: 1 });
  }
  return null;
}

function formRowVisibleTo(profile, row) {
  if (!row || !allowedFormTypes(profile, "view").includes(String(row.form_type))) return false;
  if (EMPLOYEES.has(profile.id) && String(row.created_by_user_id || "") !== profile.id) return false;
  return true;
}

function publicFormRow(row) {
  let payload = {};
  try { payload = JSON.parse(String(row.payload_json || "{}")); } catch { payload = {}; }
  return {
    id: row.id,
    formType: row.form_type,
    entryDate: row.entry_date,
    vehicleId: row.vehicle_id,
    vehicleName: row.vehicle_name,
    plate: row.plate,
    title: row.title,
    payload,
    status: row.domain_status || row.status,
    sourceStatus: row.status,
    domainType: row.domain_type || null,
    domainRecordId: row.domain_record_id || null,
    sourceType: row.source_type,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    attachmentCount: Number(row.attachment_count || 0),
  };
}

async function formRecord(env, formId) {
  return env.DB.prepare("SELECT b.*,v.name AS vehicle_name,v.plate,r.domain_record_id,d.domain_type,d.status AS domain_status FROM business_forms b LEFT JOIN vehicles v ON v.id=b.vehicle_id LEFT JOIN domain_submission_routes r ON r.source_submission_id=b.id LEFT JOIN domain_records d ON d.id=r.domain_record_id WHERE b.id=?").bind(formId).first();
}

async function handleStructuredForms(request, env, ctx, profile) {
  const url = new URL(request.url);
  if ((url.pathname === "/api/forms/bootstrap" || url.pathname === "/api/forms") && request.method === "GET") {
    const viewTypes = allowedFormTypes(profile, "view");
    if (!viewTypes.length) return jsonError("برای این حساب فرم فعالی تعریف نشده است", 403);
    const placeholders = viewTypes.map(() => "?").join(",");
    const ownOnly = EMPLOYEES.has(profile.id) ? " AND b.created_by_user_id=?" : "";
    const formArgs = EMPLOYEES.has(profile.id) ? [...viewTypes, profile.id] : viewTypes;
    const formQuery = env.DB.prepare(`SELECT b.*,v.name AS vehicle_name,v.plate,r.domain_record_id,d.domain_type,d.status AS domain_status,(SELECT COUNT(*) FROM attachments a WHERE a.entity_type='business_form' AND a.entity_id=b.id) AS attachment_count FROM business_forms b LEFT JOIN vehicles v ON v.id=b.vehicle_id LEFT JOIN domain_submission_routes r ON r.source_submission_id=b.id LEFT JOIN domain_records d ON d.id=r.domain_record_id WHERE b.form_type IN (${placeholders})${ownOnly} ORDER BY b.entry_date DESC,b.created_at DESC LIMIT 300`).bind(...formArgs);
    const vehicleQuery = EMPLOYEES.has(profile.id)
      ? env.DB.prepare("SELECT id,name,plate,current_location,current_responsible FROM vehicles WHERE current_responsible=? OR EXISTS (SELECT 1 FROM work_orders w WHERE w.vehicle_id=vehicles.id AND (w.contractor=? OR w.delivered_by=?)) OR EXISTS (SELECT 1 FROM tasks t WHERE t.vehicle_id=vehicles.id AND (t.assignee=? OR t.collaborator=?)) ORDER BY updated_at DESC").bind(profile.fullName, profile.fullName, profile.fullName, profile.fullName, profile.fullName)
      : env.DB.prepare("SELECT id,name,plate,current_location,current_responsible FROM vehicles ORDER BY updated_at DESC");
    const [forms, vehicles] = await Promise.all([formQuery.all(), vehicleQuery.all()]);
    const createTypes = new Set(allowedFormTypes(profile, "create"));
    const catalog = viewTypes.map((type) => ({ type, ...FORM_DEFINITIONS[type], canCreate: createTypes.has(type) }));
    return Response.json({
      profile: { id: profile.id, fullName: profile.fullName, role: profile.isManager ? "مدیریت" : profile.id === "zahra" ? "کنترل مالی" : profile.id === "alireza" ? "فروش و عملیات" : "کارمند مجموعه" },
      catalog,
      vehicles: vehicles.results,
      forms: forms.results.filter((row) => formRowVisibleTo(profile, row)).map(publicFormRow),
    }, { headers: { "cache-control": "no-store" } });
  }

  if (url.pathname === "/api/forms" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const formType = cleanText(body.formType, 60);
    if (!ALL_FORM_TYPES.includes(formType)) return jsonError("نوع فرم نامعتبر است", 400);
    if (!allowedFormTypes(profile, "create").includes(formType)) return jsonError("اجازه ثبت این نوع فرم را ندارید", 403);
    const entryDate = cleanText(body.entryDate, 20) || tehranParts().date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) return jsonError("تاریخ فرم معتبر نیست", 400);
    const vehicleId = cleanText(body.vehicleId, 60) || null;
    if (vehicleId && !await canAccessVehicle(env, profile, vehicleId)) return jsonError("دسترسی به خودروی انتخاب‌شده مجاز نیست", 403);
    const payload = sanitizeFormPayload(formType, body.payload);
    const validationError = validateFormPayload(formType, payload, vehicleId);
    if (validationError) return jsonError(validationError, 400);
    const requestedSourceId = cleanText(body.sourceSubmissionId, 80);
    const id = validSourceSubmissionId(requestedSourceId) ? requestedSourceId : crypto.randomUUID();
    const existing = await formRecord(env, id);
    if (existing) {
      if (String(existing.created_by_user_id || "") !== profile.id || String(existing.form_type || "") !== formType) {
        return jsonError("شناسه ثبت قبلاً برای رکورد دیگری استفاده شده است", 409);
      }
      return Response.json({ form: publicFormRow(existing), duplicatePrevented: true }, { headers: { "cache-control": "no-store" } });
    }
    const title = structuredFormTitle(formType, payload);
    const sourceType = cleanText(body.sourceType, 80) === "صدای مدیر" && profile.isManager ? "صدای مدیر" : "ثبت مستقیم";
    const payloadJson = JSON.stringify(payload);
    const domainId = crypto.randomUUID();
    const domainStatus = domainStatusFor(formType, payload);
    const statements = [
      env.DB.prepare("INSERT INTO business_forms (id,form_type,entry_date,vehicle_id,title,payload_json,status,source_type,created_by_user_id,created_by) VALUES (?,?,?,?,?,?,'ثبت منشأ',?,?,?)").bind(id, formType, entryDate, vehicleId, title, payloadJson, sourceType, profile.id, profile.fullName),
      env.DB.prepare("INSERT INTO domain_records (id,domain_type,status,vehicle_id,created_by_user_id,created_by,occurred_on) VALUES (?,?,?,?,?,?,?)").bind(domainId, formType, domainStatus, vehicleId, profile.id, profile.fullName, entryDate),
      env.DB.prepare("INSERT INTO domain_submission_routes (source_submission_id,form_type,domain_record_id) VALUES (?,?,?)").bind(id, formType, domainId),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, `ثبت ${FORM_DEFINITIONS[formType].label}`, "business_form", id, JSON.stringify({ formType, entryDate, vehicleId, title, sourceType, payload })),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "ایجاد رکورد دامنه از ثبت منشأ", "domain_record", domainId, JSON.stringify({ sourceSubmissionId: id, formType, status: domainStatus })),
    ];
    if (formType === "daily_almanac") {
      statements.push(env.DB.prepare("INSERT INTO daily_events (id,source_submission_id,vehicle_id,event_date,work_done,problems,next_action,follow_up_at,created_by) VALUES (?,?,?,?,?,?,?,?,?)").bind(domainId, id, vehicleId, entryDate, payload.workDone, payload.problems || null, payload.nextAction || null, payload.followUpAt || null, profile.fullName));
      statements.push(env.DB.prepare("INSERT INTO daily_event_contexts (daily_event_id,day_status,activity_type,performed_by,external_party,external_role,delivered_by,handed_to,invoice_ref,cost_status,payment_status,return_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(domainId, payload.dayStatus, payload.activityType, payload.performedBy || profile.fullName, payload.externalParty || null, payload.externalRole || null, payload.deliveredBy || null, payload.handedTo || null, payload.invoiceRef || null, payload.costStatus, payload.paymentStatus, payload.returnStatus));
      if (payload.nextAction) {
        const taskId = randomDomainIntegerId();
        statements.push(
          env.DB.prepare("INSERT INTO tasks (id,title,description,vehicle_id,assignee,created_by,due_at,priority,status) VALUES (?,?,?,?,?,?,?,'عادی','باز')").bind(taskId, payload.nextAction.slice(0, 240), payload.problems || payload.workDone || "", vehicleId, profile.fullName, profile.fullName, payload.followUpAt || null),
          env.DB.prepare("INSERT INTO daily_event_tasks (daily_event_id,task_id) VALUES (?,?)").bind(domainId, taskId),
        );
      }
    }
    if (formType === "parts_movement") {
      const normalizedItemKey = `${String(payload.itemName).trim().toLocaleLowerCase("fa-IR")}|${String(payload.unit || "عدد").trim().toLocaleLowerCase("fa-IR")}`;
      const registeredItem = await env.DB.prepare("SELECT r.item_id,i.quantity FROM inventory_item_registry r JOIN inventory_items i ON i.id=r.item_id WHERE r.normalized_key=?").bind(normalizedItemKey).first();
      const itemId = Number(registeredItem?.item_id || randomDomainIntegerId());
      const movementId = randomDomainIntegerId();
      const balanceBefore = Number(registeredItem?.quantity || 0);
      const delta = ["ورود انبار", "برگشت به انبار"].includes(payload.movementType) ? Number(payload.quantity) : ["خروج برای نصب", "تحویل امانی به پیمانکار"].includes(payload.movementType) ? -Number(payload.quantity) : 0;
      const balanceAfter = balanceBefore + delta;
      if (!registeredItem && delta <= 0) return jsonError("این قطعه هنوز موجودی ندارد؛ ابتدا ورود انبار آن را ثبت کنید", 409);
      if (balanceAfter < 0) return jsonError(`موجودی کافی نیست؛ موجودی فعلی ${balanceBefore} ${payload.unit || "عدد"} است`, 409);
      if (!registeredItem) {
        statements.push(
          env.DB.prepare("INSERT INTO inventory_items (id,name,unit,quantity,minimum_quantity) VALUES (?,?,?,0,0)").bind(itemId, payload.itemName, payload.unit || "عدد"),
          env.DB.prepare("INSERT INTO inventory_item_registry (normalized_key,item_id) VALUES (?,?)").bind(normalizedItemKey, itemId),
        );
      }
      statements.push(
        env.DB.prepare("INSERT INTO inventory_movements (id,item_id,vehicle_id,movement_type,quantity,performed_by,note) VALUES (?,?,?,?,?,?,?)").bind(movementId, itemId, vehicleId, payload.movementType, payload.quantity, profile.fullName, payload.note || payload.sourceOrDestination || null),
        env.DB.prepare("INSERT INTO inventory_movement_sources (source_submission_id,domain_record_id,movement_id) VALUES (?,?,?)").bind(id, domainId, movementId),
        env.DB.prepare("UPDATE inventory_items SET quantity=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(balanceAfter, itemId),
        env.DB.prepare("INSERT INTO inventory_balance_audits (source_submission_id,movement_id,item_id,balance_before,quantity_delta,balance_after,reason,created_by) VALUES (?,?,?,?,?,?,?,?)").bind(id, movementId, itemId, balanceBefore, delta, balanceAfter, payload.movementType, profile.fullName),
      );
    }
    if (formType === "manager_transaction") {
      statements.push(env.DB.prepare("INSERT INTO financial_claims (id,source_submission_id,claim_type,amount_rial,vehicle_id,counterparty,source_account,destination_account,tracking_ref,description,review_status,claimed_on,created_by) VALUES (?,?,?,?,?,?,?,?,?,?, 'نیازمند تطبیق',?,?)")
        .bind(domainId, id, payload.transactionType, payload.amountRial, vehicleId, payload.counterparty || null, payload.sourceAccount || null, payload.destinationAccount || null, payload.trackingRef || null, payload.description || null, entryDate, profile.fullName));
    }
    if (formType === "supplier_invoice") {
      const breakdown = invoiceBreakdown(payload);
      const invoiceLines = breakdown.lines.length ? breakdown.lines : [{ description:payload.relatedService || payload.description || "شرح ثبت‌نشده", quantity:1, lineAmountRial:breakdown.subtotalRial }];
      statements.push(
        env.DB.prepare("INSERT INTO supplier_invoices (id,source_submission_id,supplier_name,invoice_number,invoice_date,total_amount_rial,settlement_status,description,vehicle_id,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(domainId, id, payload.supplierName, payload.invoiceNumber || null, entryDate, payload.amountRial, payload.paymentStatus || "پرداخت‌نشده", payload.description || null, vehicleId, profile.fullName),
        ...invoiceLines.map((line) => env.DB.prepare("INSERT INTO supplier_invoice_lines (id,invoice_id,description,quantity,line_amount_rial) VALUES (?,?,?,?,?)").bind(crypto.randomUUID(), domainId, line.description, line.quantity, line.lineAmountRial)),
        env.DB.prepare("INSERT INTO supplier_invoice_amount_details (invoice_id,subtotal_rial,vat_rial,discount_rial,allocation_scope) VALUES (?,?,?,?,?)").bind(domainId, breakdown.subtotalRial, breakdown.vatRial, breakdown.discountRial, payload.allocationScope || "نیازمند تعیین"),
        env.DB.prepare("INSERT INTO supplier_invoice_controls (invoice_id,bank_reconciliation_status,allocation_status) VALUES (?,'نیازمند تطبیق',?)").bind(domainId, payload.allocationScope === "نیازمند تعیین" ? "نیازمند کنترل تخصیص" : "تخصیص مشخص"),
      );
    }
    if (formType === "purchase_contract") {
      statements.push(env.DB.prepare("INSERT INTO vehicle_deals (id,source_submission_id,vehicle_id,deal_kind,counterparty,total_price_rial,deposit_rial,commission_rial,delivery_status,deal_date,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(domainId, id, vehicleId, payload.contractKind, payload.counterparty, payload.totalPriceRial, payload.depositRial, payload.commissionRial, payload.deliveryStatus || "تحویل نشده", entryDate, profile.fullName));
      if (payload.paymentPlan) statements.push(env.DB.prepare("INSERT INTO deal_payment_schedules (id,deal_id,schedule_text) VALUES (?,?,?)").bind(crypto.randomUUID(), domainId, payload.paymentPlan));
      if (payload.checks) statements.push(env.DB.prepare("INSERT INTO deal_checks (id,deal_id,check_text) VALUES (?,?,?)").bind(crypto.randomUUID(), domainId, payload.checks));
      if (payload.obligations) statements.push(env.DB.prepare("INSERT INTO deal_obligations (id,deal_id,obligation_text) VALUES (?,?,?)").bind(crypto.randomUUID(), domainId, payload.obligations));
    }
    if (formType === "vehicle_handover") {
      const movementId = randomDomainIntegerId();
      const vehicle = await env.DB.prepare("SELECT current_location FROM vehicles WHERE id=?").bind(vehicleId).first();
      const incoming = ["ورود خودرو", "بازگشت خودرو"].includes(payload.direction);
      const fromLocation = incoming ? payload.counterparty : (vehicle?.current_location || "نامشخص");
      const toLocation = incoming ? (payload.location || vehicle?.current_location || "مجموعه") : (payload.location || payload.counterparty);
      const documentsJson = JSON.stringify({ registrationDocument: payload.registrationDocument, vehicleCard: payload.vehicleCard, insuranceDocument: payload.insuranceDocument, saleContract: payload.saleContract, greenCard: payload.greenCard });
      const equipmentJson = JSON.stringify({ jack: payload.jack, wheelWrench: payload.wheelWrench, jackRod: payload.jackRod, spareTire: payload.spareTire, spareKey: payload.spareKey, multimedia: payload.multimedia });
      statements.push(
        env.DB.prepare("INSERT INTO vehicle_movements (id,vehicle_id,from_location,to_location,purpose,handed_to,moved_by,expected_return_at) VALUES (?,?,?,?,?,?,?,?)").bind(movementId, vehicleId, fromLocation, toLocation, payload.direction, payload.counterparty, payload.deliveredBy || profile.fullName, payload.expectedReturnAt || null),
        env.DB.prepare("INSERT INTO vehicle_movement_snapshots (source_submission_id,domain_record_id,movement_id,odometer,documents_json,equipment_json,body_condition,missing_items) VALUES (?,?,?,?,?,?,?,?)").bind(id, domainId, movementId, payload.odometer, documentsJson, equipmentJson, payload.bodyCondition || null, payload.missingItems || null),
        env.DB.prepare("INSERT INTO vehicle_movement_contexts (movement_id,direction,fuel_level,delivered_by,received_by) VALUES (?,?,?,?,?)").bind(movementId, payload.direction, payload.fuelLevel, payload.deliveredBy || profile.fullName, payload.counterparty),
      );
      if (payload.direction === "بازگشت خودرو") {
        statements.push(env.DB.prepare("UPDATE vehicle_movements SET returned_at=CURRENT_TIMESTAMP WHERE id=(SELECT id FROM vehicle_movements WHERE vehicle_id=? AND returned_at IS NULL AND id<>? ORDER BY id DESC LIMIT 1)").bind(vehicleId, movementId));
        statements.push(env.DB.prepare("UPDATE vehicles SET status='موجود در مجموعه',status_tone='green',current_location=?,current_responsible=?,open_action='کنترل وضعیت پس از بازگشت',follow_up_at='امروز',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(toLocation, profile.fullName, vehicleId));
      } else if (["خروج خودرو", "تحویل به پیمانکار"].includes(payload.direction)) {
        statements.push(env.DB.prepare("UPDATE vehicles SET status=?,status_tone='amber',current_location=?,current_responsible=?,open_action='پیگیری بازگشت یا تحویل بعدی',follow_up_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(payload.direction === "تحویل به پیمانکار" ? "نزد پیمانکار" : "خارج از مجموعه", toLocation, payload.counterparty, payload.expectedReturnAt || "بدون مهلت", vehicleId));
      } else if (payload.direction === "تحویل به مشتری") {
        statements.push(env.DB.prepare("UPDATE vehicles SET lifecycle_stage='فروش و تحویل',status='تحویل‌شده؛ کنترل تسویه و تعویض پلاک باز',status_tone='amber',current_location=?,current_responsible=?,open_action='کنترل تسویه، مدارک و تعویض پلاک',follow_up_at='امروز',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(toLocation, payload.counterparty, vehicleId));
      } else {
        statements.push(env.DB.prepare("UPDATE vehicles SET status='موجود در مجموعه',status_tone='green',current_location=?,current_responsible=?,open_action='تکمیل کنترل ورود و مدارک',follow_up_at='امروز',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(toLocation, profile.fullName, vehicleId));
      }
      statements.push(env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "همگام‌سازی وضعیت خودرو با فرم ورود/خروج", "vehicle", vehicleId, JSON.stringify({ direction:payload.direction, fromLocation, toLocation, responsible:payload.direction.includes("خروج") || payload.direction.includes("تحویل") ? payload.counterparty : profile.fullName, expectedReturnAt:payload.expectedReturnAt || null })));
    }
    await env.DB.batch(statements);
    if (["manager_transaction", "supplier_invoice"].includes(formType) && profile.id !== "zahra") {
      await createNotification(env, ctx, "zahra", profile.id, "فرم مالی جدید", title, `ثبت‌کننده: ${profile.fullName} · نیازمند کنترل مالی`, "/forms-v18", "business_form", id, "normal");
    }
    return Response.json({ form: { id, formType, entryDate, vehicleId, title, payload, status: domainStatus, sourceStatus: "ثبت منشأ", domainType: formType, domainRecordId: domainId, sourceType, createdBy: profile.fullName } }, { status: 201 });
  }

  const attachmentMatch = url.pathname.match(/^\/api\/forms\/([^/]+)\/attachments$/);
  if (attachmentMatch && ["GET", "POST"].includes(request.method)) {
    const formId = decodeURIComponent(attachmentMatch[1]);
    const form = await formRecord(env, formId);
    if (!form || !formRowVisibleTo(profile, form)) return jsonError("فرم پیدا نشد یا دسترسی مجاز نیست", 404);
    if (request.method === "GET") {
      const rows = await env.DB.prepare("SELECT id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE entity_type='business_form' AND entity_id=? ORDER BY created_at DESC").bind(formId).all();
      return Response.json({ attachments: rows.results });
    }
    if (!allowedFormTypes(profile, "create").includes(String(form.form_type))) return jsonError("اجازه افزودن فایل به این فرم را ندارید", 403);
    const data = await request.formData();
    const file = data.get("file");
    if (!(file instanceof File) || !file.size) return jsonError("فایل انتخاب نشده است", 400);
    const contentType = cleanText(file.type, 120).toLowerCase();
    const allowed = contentType.startsWith("image/") || contentType.startsWith("audio/") || ["application/pdf", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"].includes(contentType);
    if (!allowed) return jsonError("فقط عکس، صدا، PDF یا فایل اکسل مجاز است", 400);
    if (file.size > 15 * 1024 * 1024) return jsonError("حداکثر حجم هر فایل ۱۵ مگابایت است", 400);
    const attachmentId = crypto.randomUUID();
    const safeName = (file.name || "form-file").replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 120) || "form-file";
    const objectKey = `business-forms/${formId}/${attachmentId}-${safeName}`;
    await env.BUCKET.put(objectKey, file.stream(), { httpMetadata: { contentType }, customMetadata: { uploadedBy: profile.id, formId, formType: String(form.form_type) } });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO attachments (id,entity_type,entity_id,vehicle_id,object_key,file_name,content_type,size_bytes,uploaded_by) VALUES (?,'business_form',?,?,?,?,?,?,?)").bind(attachmentId, formId, form.vehicle_id || null, objectKey, file.name || safeName, contentType, file.size, profile.fullName),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "افزودن پیوست فرم", "business_form", formId, JSON.stringify({ attachmentId, fileName: file.name || safeName, contentType, sizeBytes: file.size })),
    ]);
    return Response.json({ attachment: { id: attachmentId, fileName: file.name || safeName, contentType, sizeBytes: file.size } }, { status: 201 });
  }

  if (url.pathname.startsWith("/api/form-files/") && request.method === "GET") {
    const attachmentId = decodeURIComponent(url.pathname.slice("/api/form-files/".length));
    const meta = await env.DB.prepare("SELECT a.object_key,a.file_name,a.content_type,a.entity_id,b.form_type,b.created_by_user_id FROM attachments a JOIN business_forms b ON b.id=a.entity_id WHERE a.id=? AND a.entity_type='business_form'").bind(attachmentId).first();
    if (!meta || !formRowVisibleTo(profile, meta)) return jsonError("فایل پیدا نشد یا دسترسی مجاز نیست", 404);
    const object = await env.BUCKET.get(String(meta.object_key));
    if (!object) return new Response("فایل پیدا نشد", { status: 404 });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("content-type", String(meta.content_type));
    headers.set("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(String(meta.file_name))}`);
    headers.set("cache-control", "private, no-store");
    headers.set("x-content-type-options", "nosniff");
    return new Response(object.body, { headers });
  }
  return null;
}

const FINANCE_INQUIRY_RECIPIENTS = new Set(["pejman", "mobin"]);
const FINANCE_INQUIRY_STATUSES = new Set(["پیش‌نویس", "ارسال‌شده", "در انتظار پاسخ", "نیازمند مدرک", "پاسخ‌داده‌شده", "مختومه"]);
const FINANCE_INQUIRY_PRIORITIES = new Set(["عادی", "مهم", "فوری"]);
const FINANCE_INQUIRY_FILE_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

async function financeInquiryAccessRow(env, profile, inquiryId) {
  if (!profile.canFinance) return null;
  return env.DB.prepare(`SELECT i.* FROM finance_inquiries i WHERE i.id=? AND (
    ?=1 OR i.asked_by=? OR EXISTS (
      SELECT 1 FROM finance_inquiry_recipients r WHERE r.inquiry_id=i.id AND r.user_id=?
    )
  )`).bind(inquiryId, profile.isManager ? 1 : 0, profile.id, profile.id).first();
}

function validateFinanceInquiryFiles(files) {
  if (files.length > 8) return "حداکثر ۸ فایل در هر ارسال مجاز است";
  let total = 0;
  for (const file of files) {
    if (!(file instanceof File) || !file.size) continue;
    const contentType = String(file.type || "").toLowerCase();
    if (!FINANCE_INQUIRY_FILE_TYPES.has(contentType)) return "فقط عکس، PDF، Word یا Excel مجاز است";
    if (file.size > 15 * 1024 * 1024) return "حداکثر حجم هر فایل ۱۵ مگابایت است";
    total += file.size;
  }
  return total > 45 * 1024 * 1024 ? "حجم مجموع فایل‌ها نباید بیشتر از ۴۵ مگابایت باشد" : null;
}

async function saveFinanceInquiryFiles(env, profile, inquiryId, files) {
  const saved = [];
  for (const file of files) {
    if (!(file instanceof File) || !file.size) continue;
    const id = crypto.randomUUID();
    const safeName = (file.name || "document").replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 120) || "document";
    const objectKey = `finance-inquiries/${inquiryId}/${id}-${safeName}`;
    await env.BUCKET.put(objectKey, file.stream(), {
      httpMetadata: { contentType:String(file.type) },
      customMetadata: { uploadedBy:profile.id, inquiryId },
    });
    await env.DB.prepare("INSERT INTO attachments (id,entity_type,entity_id,vehicle_id,object_key,file_name,content_type,size_bytes,uploaded_by) VALUES (?,'finance_inquiry',?,NULL,?,?,?,?,?)")
      .bind(id, inquiryId, objectKey, file.name || safeName, String(file.type), file.size, profile.fullName).run();
    saved.push({ id, fileName:file.name || safeName, contentType:String(file.type), sizeBytes:file.size });
  }
  return saved;
}

async function handleFinance(request, env, ctx, profile) {
  const url = new URL(request.url);
  if (url.pathname === "/api/finance/transactions" && request.method === "POST") {
    if (!profile.canFinance) return jsonError("اجازه ثبت اطلاعات مالی ندارید", 403);
    const payload = await request.clone().json().catch(() => ({}));
    if (!cleanText(payload.economicPurpose, 300)) return jsonError("هدف اقتصادی تراکنش الزامی است؛ ارتباط پول با خرید، خدمت، تسویه یا تعهد را مشخص کنید", 400);
    const documentStatus = cleanText(payload.documentStatus, 80) || "بدون سند";
    if (!["بدون سند", "سند پیوست شد", "سند نزد ثبت‌کننده", "نیازمند دریافت سند", "سند تأیید شد"].includes(documentStatus)) return jsonError("وضعیت سند نامعتبر است", 400);
    if (cleanText(payload.bankStatus, 50) === "قطعی طبق بانک") {
      const hasAccount = Boolean(cleanText(payload.sourceAccount, 160) || cleanText(payload.destinationAccount, 160));
      if (cleanText(payload.sourceType, 80) !== "صورت‌حساب بانکی" || !(numberOrNull(payload.amountRial) > 0) || !cleanText(payload.occurredAt, 40) || !hasAccount || !cleanText(payload.trackingRef, 160)) {
        return jsonError("تأیید بانکی فقط برای ردیف صورت‌حساب دارای مبلغ، تاریخ، حساب و شماره پیگیری/مرجع ردیف مجاز است", 400);
      }
    }
  }
  const transactionStateMatch = url.pathname.match(/^\/api\/finance\/transactions\/(\d+)$/);
  if (transactionStateMatch && request.method === "PATCH") {
    if (!profile.canFinance) return jsonError("دسترسی ویرایش اطلاعات مالی ندارید", 403);
    const payload = await request.clone().json().catch(() => ({}));
    const transactionId = Number(transactionStateMatch[1]);
    const row = await env.DB.prepare("SELECT * FROM finance_transactions WHERE id=?").bind(transactionId).first();
    if (!row) return jsonError("تراکنش پیدا نشد", 404);
    const bankStatus = cleanText(payload.bankStatus, 50) || String(row.bank_status);
    const reviewStatus = cleanText(payload.reviewStatus, 50) || String(row.review_status);
    if (!["نیازمند تطبیق", "قطعی طبق بانک", "تعهد/ثبت موقت", "لغوشده"].includes(bankStatus) || !["نیازمند بررسی", "تأییدشده", "ردشده"].includes(reviewStatus)) return jsonError("وضعیت نامعتبر است", 400);
    let fingerprint = null;
    if (bankStatus === "قطعی طبق بانک") {
      const evidence = await env.DB.prepare("SELECT id FROM attachments WHERE entity_type='finance_transaction' AND entity_id=? LIMIT 1").bind(String(transactionId)).first();
      if (String(row.source_type) !== "صورت‌حساب بانکی" || !(Number(row.amount_rial) > 0) || !row.occurred_at || !(row.source_account || row.destination_account) || !(row.tracking_ref || evidence?.id)) {
        return jsonError("برای قطعی‌کردن بانک، منبع باید صورت‌حساب بانکی و دارای مبلغ، تاریخ، حساب و پیگیری یا سند بانکی باشد", 409);
      }
      fingerprint = await sha256([row.source_account || "", row.destination_account || "", row.occurred_at, String(row.amount_rial), row.tracking_ref || `attachment:${evidence?.id || ""}`].join("|"));
      const duplicate = await env.DB.prepare("SELECT finance_transaction_id FROM bank_transaction_fingerprints WHERE fingerprint=? AND finance_transaction_id<>?").bind(fingerprint, transactionId).first();
      if (duplicate) return jsonError(`این ردیف بانکی قبلاً با شناسه ${duplicate.finance_transaction_id} ثبت شده است`, 409);
    }
    const trackingRef = cleanText(payload.trackingRef, 160) || row.tracking_ref;
    const description = cleanText(payload.description, 1600) || row.description;
    const after = { ...row, bank_status:bankStatus, review_status:reviewStatus, tracking_ref:trackingRef, description, updated_by:profile.fullName };
    const statements = [
      env.DB.prepare("UPDATE finance_transactions SET bank_status=?,review_status=?,tracking_ref=?,description=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(bankStatus, reviewStatus, trackingRef, description, profile.fullName, transactionId),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "کنترل/ویرایش تراکنش مالی", "finance_transaction", String(transactionId), JSON.stringify(row), JSON.stringify(after)),
    ];
    if (fingerprint) statements.push(env.DB.prepare("INSERT INTO bank_transaction_fingerprints (fingerprint,finance_transaction_id,source_account,destination_account,occurred_at,amount_rial,tracking_ref) VALUES (?,?,?,?,?,?,?) ON CONFLICT(finance_transaction_id) DO UPDATE SET fingerprint=excluded.fingerprint,source_account=excluded.source_account,destination_account=excluded.destination_account,occurred_at=excluded.occurred_at,amount_rial=excluded.amount_rial,tracking_ref=excluded.tracking_ref").bind(fingerprint, transactionId, row.source_account || null, row.destination_account || null, row.occurred_at, row.amount_rial, row.tracking_ref || null));
    await env.DB.batch(statements);
    return Response.json({ transaction:after });
  }
  if (url.pathname === "/api/finance/bank-print-data" && request.method === "GET") {
    if (!profile.canFinance) return jsonError("دسترسی پرینت بانک ندارید",403);
    const requested=cleanText(url.searchParams.get("identifier"),220); const normalized=normalizeBankIdentifier(requested);
    if (normalized.length<5) return jsonError("حساب، کارت یا شبای معتبر را انتخاب کنید",400);
    const directory=(await env.DB.prepare(`SELECT identifier_type,identifier_value,normalized_identifier,bank_name,owner_name,owner_status,account_role,confidence,source_label,notes
      FROM bank_identifier_directory WHERE normalized_identifier=?
      AND batch_id=(SELECT id FROM master_import_batches WHERE status='واردشده و آماده بازبینی' ORDER BY completed_at DESC LIMIT 1)
      ORDER BY confidence DESC,source_sheet,source_row_number`).bind(normalized).all()).results;
    const ownerNames=[...new Set(directory.map((row)=>cleanText(row.owner_name,240)).filter(Boolean).map((name)=>normalizeText(name)))];
    const transactions=(await env.DB.prepare(`SELECT f.*,v.name AS vehicle_name,v.plate,d.economic_purpose,d.document_status
      FROM finance_transactions f LEFT JOIN vehicles v ON v.id=f.vehicle_id LEFT JOIN finance_transaction_details d ON d.transaction_id=f.id
      WHERE f.bank_status='قطعی طبق بانک' AND f.review_status='تأییدشده' ORDER BY f.occurred_at,f.id LIMIT 5000`).all()).results.filter((row)=>normalizeBankIdentifier(row.source_account)===normalized||normalizeBankIdentifier(row.destination_account)===normalized);
    const transactionIds=new Set(transactions.map((row)=>Number(row.id)));
    const allocations=(await env.DB.prepare("SELECT * FROM financial_reconciliation_links ORDER BY created_at LIMIT 10000").all()).results.filter((row)=>transactionIds.has(Number(row.finance_transaction_id)));
    const rows=transactions.map((row)=>{
      const sourceMatch=normalizeBankIdentifier(row.source_account)===normalized; const destinationMatch=normalizeBankIdentifier(row.destination_account)===normalized;
      const direction=sourceMatch&&destinationMatch?"انتقال درون همان شناسه":destinationMatch?"ورود":"خروج";
      const rowAllocations=allocations.filter((link)=>Number(link.finance_transaction_id)===Number(row.id));
      const activeAllocatedRial=rowAllocations.filter((link)=>link.match_state!=="لغوشده").reduce((sum,link)=>sum+Number(link.applied_amount_rial||0),0);
      return {...row,direction,allocations:rowAllocations,...bankReconciliationSummary(row.amount_rial,activeAllocatedRial)};
    });
    const incomingRial=rows.filter((row)=>row.direction==="ورود").reduce((sum,row)=>sum+Number(row.amount_rial||0),0);
    const outgoingRial=rows.filter((row)=>row.direction==="خروج").reduce((sum,row)=>sum+Number(row.amount_rial||0),0);
    const allocatedRial=rows.reduce((sum,row)=>sum+Number(row.allocated_amount_rial||0),0);
    const unallocatedRial=rows.reduce((sum,row)=>sum+Number(row.unallocated_amount_rial||0),0);
    const overallocatedRial=rows.reduce((sum,row)=>sum+Number(row.overallocated_amount_rial||0),0);
    return Response.json({
      identifier:{requested,normalized,type:directory[0]?.identifier_type||null,value:directory[0]?.identifier_value||requested,bankName:directory[0]?.bank_name||null,resolvedOwnerName:ownerNames.length===1?ownerNames[0]:null,ownerStatus:ownerNames.length===0?"فاقد نام":ownerNames.length===1?"تطبیق یکتای دفترچه":"تعارض مالک؛ اتصال خودکار متوقف",ownerCandidates:ownerNames,evidence:directory},
      rows,totals:{rowCount:rows.length,incomingRial,outgoingRial,netRial:incomingRial-outgoingRial,allocatedRial,unallocatedRial,overallocatedRial},printedAt:new Date().toISOString(),
    },{headers:{"cache-control":"private, no-store"}});
  }
  if (url.pathname === "/api/finance/bootstrap" && request.method === "GET") {
    if (!profile.canFinance) return jsonError("دسترسی مالی ندارید", 403);
    const inquiryScope = profile.isManager
      ? env.DB.prepare("SELECT i.*,p.full_name AS asker_name,v.name AS vehicle_name,v.plate FROM finance_inquiries i LEFT JOIN people p ON p.id=i.asked_by LEFT JOIN vehicles v ON v.id=i.vehicle_id ORDER BY CASE WHEN i.status='پیش‌نویس' THEN 1 WHEN i.status='مختومه' THEN 2 ELSE 0 END,i.updated_at DESC LIMIT 500").all()
      : env.DB.prepare("SELECT DISTINCT i.*,p.full_name AS asker_name,v.name AS vehicle_name,v.plate FROM finance_inquiries i LEFT JOIN people p ON p.id=i.asked_by LEFT JOIN vehicles v ON v.id=i.vehicle_id LEFT JOIN finance_inquiry_recipients r ON r.inquiry_id=i.id WHERE i.asked_by=? OR r.user_id=? ORDER BY CASE WHEN i.status='پیش‌نویس' THEN 1 WHEN i.status='مختومه' THEN 2 ELSE 0 END,i.updated_at DESC LIMIT 500").bind(profile.id, profile.id).all();
    const [transactions, vehicles, contacts, attachments, questions, recorders, inquiries, inquiryRecipients, inquiryMessages, inquiryAttachments, supplierInvoices, vehicleDeals, reconciliations, reconciliationTotals, masterSuppliers, bankDirectory] = await Promise.all([
      env.DB.prepare("SELECT f.*,v.name AS vehicle_name,v.plate,d.economic_purpose,d.service_category,d.settlement_period,d.payment_method,d.document_status,d.supplier_message_ref,d.sepidar_account_code,d.sepidar_party_code,d.raw_description FROM finance_transactions f LEFT JOIN vehicles v ON v.id=f.vehicle_id LEFT JOIN finance_transaction_details d ON d.transaction_id=f.id ORDER BY f.occurred_at DESC,f.id DESC LIMIT 1000").all(),
      env.DB.prepare("SELECT id,name,plate,model_year,color,lifecycle_stage,status,current_location,current_responsible,open_action,follow_up_at,insurance_expires_at,sold,updated_at FROM vehicles ORDER BY sold ASC,updated_at DESC").all(),
      env.DB.prepare("SELECT id,display_name,entity_group,mobile FROM contact_entities WHERE active=1 ORDER BY display_name LIMIT 800").all(),
      env.DB.prepare("SELECT id,entity_id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE entity_type='finance_transaction' ORDER BY created_at DESC LIMIT 2000").all(),
      env.DB.prepare("SELECT q.*,t.transaction_type,t.amount_rial,t.vehicle_id,t.counterparty,t.occurred_at,t.description AS transaction_description,pa.full_name AS asker_name,pt.full_name AS assignee_name,pans.full_name AS answerer_name FROM finance_questions q JOIN finance_transactions t ON t.id=q.transaction_id LEFT JOIN people pa ON pa.id=q.asked_by LEFT JOIN people pt ON pt.id=q.assigned_to LEFT JOIN people pans ON pans.id=q.answered_by ORDER BY q.created_at DESC LIMIT 1000").all(),
      env.DB.prepare("SELECT DISTINCT p.id,p.full_name FROM people p JOIN finance_transactions f ON f.created_by=p.full_name WHERE p.active=1 ORDER BY p.full_name").all(),
      inquiryScope,
      env.DB.prepare("SELECT r.inquiry_id,r.user_id,p.full_name FROM finance_inquiry_recipients r JOIN people p ON p.id=r.user_id ORDER BY r.created_at").all(),
      env.DB.prepare("SELECT m.id,m.inquiry_id,m.author_id,m.body,m.created_at,p.full_name AS author_name FROM finance_inquiry_messages m JOIN people p ON p.id=m.author_id ORDER BY m.created_at").all(),
      env.DB.prepare("SELECT id,entity_id AS inquiry_id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE entity_type='finance_inquiry' ORDER BY created_at").all(),
      env.DB.prepare("SELECT i.id,i.supplier_name,i.invoice_number,i.invoice_date,i.total_amount_rial,i.settlement_status,i.vehicle_id,v.name AS vehicle_name FROM supplier_invoices i LEFT JOIN vehicles v ON v.id=i.vehicle_id ORDER BY i.invoice_date DESC,i.created_at DESC LIMIT 1000").all(),
      env.DB.prepare("SELECT d.id,d.vehicle_id,d.deal_kind,d.counterparty,d.total_price_rial,d.deal_date,v.name AS vehicle_name,v.plate FROM vehicle_deals d JOIN vehicles v ON v.id=d.vehicle_id WHERE d.deal_kind IN ('خرید خودرو','فروش خودرو') ORDER BY d.deal_date DESC,d.created_at DESC LIMIT 1000").all(),
      env.DB.prepare("SELECT l.*,t.transaction_type,t.amount_rial AS transaction_amount_rial,t.occurred_at,t.tracking_ref FROM financial_reconciliation_links l JOIN finance_transactions t ON t.id=l.finance_transaction_id ORDER BY l.created_at DESC LIMIT 2000").all(),
      env.DB.prepare("SELECT finance_transaction_id,COALESCE(SUM(applied_amount_rial),0) AS allocated_amount_rial FROM financial_reconciliation_links WHERE match_state<>'لغوشده' GROUP BY finance_transaction_id").all(),
      env.DB.prepare("SELECT * FROM supplier_directory_v20 ORDER BY display_name LIMIT 2000").all(),
      env.DB.prepare(`SELECT normalized_identifier,MIN(identifier_value) AS identifier_value,MIN(identifier_type) AS identifier_type,MIN(bank_name) AS bank_name,
        CASE WHEN COUNT(DISTINCT COALESCE(owner_name,''))=1 THEN MIN(owner_name) ELSE NULL END AS resolved_owner_name,
        COUNT(DISTINCT COALESCE(owner_name,'')) AS owner_count,COUNT(*) AS evidence_count
        FROM bank_identifier_directory
        WHERE batch_id=(SELECT id FROM master_import_batches WHERE status='واردشده و آماده بازبینی' ORDER BY completed_at DESC LIMIT 1)
        GROUP BY normalized_identifier ORDER BY bank_name,identifier_value LIMIT 3000`).all(),
    ]);
    const allocationTotals = new Map(reconciliationTotals.results.map((row) => [Number(row.finance_transaction_id), Number(row.allocated_amount_rial || 0)]));
    const financeTransactions = transactions.results.map((row) => ({
      ...row,
      ...bankReconciliationSummary(row.amount_rial, allocationTotals.get(Number(row.id)) || 0),
    }));
    const visibleInquiryIds = new Set(inquiries.results.map((row) => String(row.id)));
    return Response.json({
      profile: { id: profile.id, fullName: profile.fullName, role: profile.id === "zahra" ? "کنترل و گزارش مالی" : "مدیریت" },
      transactions: financeTransactions,
      vehicles: vehicles.results,
      contacts: contacts.results,
      attachments: attachments.results,
      questions: questions.results,
      recorders: recorders.results,
      inquiries: inquiries.results,
      inquiryRecipients: inquiryRecipients.results.filter((row) => visibleInquiryIds.has(String(row.inquiry_id))),
      inquiryMessages: inquiryMessages.results.filter((row) => visibleInquiryIds.has(String(row.inquiry_id))),
      inquiryAttachments: inquiryAttachments.results.filter((row) => visibleInquiryIds.has(String(row.inquiry_id))),
      supplierInvoices: supplierInvoices.results,
      vehicleDeals: vehicleDeals.results,
      reconciliations: reconciliations.results,
      masterSuppliers: masterSuppliers.results,
      bankDirectory: bankDirectory.results,
      inquiryRespondents: [...FINANCE_INQUIRY_RECIPIENTS].map((id) => ({ id, fullName:FULL_NAMES[id] })),
      controls: {
        rialOnly: true,
        bankIsAuthority: true,
        immutableLedger: true,
        officialSepidarTemplateInstalled: false,
      },
    }, { headers: { "cache-control": "no-store" } });
  }

  if (url.pathname === "/api/finance/reconciliations" && request.method === "POST") {
    if (!profile.canFinance) return jsonError("دسترسی تطبیق مالی ندارید", 403);
    const payload = await request.json().catch(() => ({}));
    const transactionId = Number(payload.transactionId);
    const sourceEntityType = cleanText(payload.sourceEntityType, 40);
    const sourceEntityId = cleanText(payload.sourceEntityId, 80);
    const appliedAmountRial = Math.round(Number(payload.appliedAmountRial));
    const reason = cleanText(payload.reason, 800);
    if (!Number.isInteger(transactionId) || transactionId <= 0 || !["supplier_invoice", "vehicle_deal"].includes(sourceEntityType) || !sourceEntityId || !Number.isSafeInteger(appliedAmountRial) || appliedAmountRial <= 0) return jsonError("تراکنش، منبع و مبلغ تخصیص معتبر الزامی است", 400);
    const transaction = await env.DB.prepare("SELECT id,transaction_type,amount_rial,bank_status,review_status FROM finance_transactions WHERE id=?").bind(transactionId).first();
    if (!transaction) return jsonError("تراکنش بانکی پیدا نشد", 404);
    if (transaction.bank_status !== "قطعی طبق بانک" || transaction.review_status !== "تأییدشده" || !(Number(transaction.amount_rial) > 0) || transaction.transaction_type === "انتقال داخلی") return jsonError("فقط تراکنش بانکی قطعی و تأییدشده قابل تخصیص است", 409);
    let source;
    let sourceAmountRial;
    let sourceKind;
    if (sourceEntityType === "supplier_invoice") {
      source = await env.DB.prepare("SELECT id,total_amount_rial FROM supplier_invoices WHERE id=?").bind(sourceEntityId).first();
      sourceAmountRial = Number(source?.total_amount_rial);
      sourceKind = "پرداخت";
    } else {
      source = await env.DB.prepare("SELECT id,deal_kind,total_price_rial FROM vehicle_deals WHERE id=?").bind(sourceEntityId).first();
      sourceAmountRial = Number(source?.total_price_rial);
      sourceKind = source?.deal_kind === "فروش خودرو" ? "دریافت" : source?.deal_kind === "خرید خودرو" ? "پرداخت" : "";
    }
    if (!source || !(sourceAmountRial > 0) || !sourceKind) return jsonError("منبع مالی معتبر پیدا نشد", 404);
    if (sourceKind === "دریافت" && !/دریافت|فروش|درآمد/.test(String(transaction.transaction_type))) return jsonError("فروش خودرو باید به تراکنش دریافتی متصل شود", 409);
    if (sourceKind === "پرداخت" && !/پرداخت|هزینه/.test(String(transaction.transaction_type))) return jsonError("خرید یا فاکتور باید به تراکنش پرداختی متصل شود", 409);
    const existingPair = await env.DB.prepare("SELECT id,match_state FROM financial_reconciliation_links WHERE finance_transaction_id=? AND source_entity_type=? AND source_entity_id=?").bind(transactionId, sourceEntityType, sourceEntityId).first();
    if (existingPair && existingPair.match_state !== "لغوشده") return jsonError("این تراکنش قبلاً به همین منبع تخصیص یافته است", 409);
    const transactionApplied = await env.DB.prepare("SELECT COALESCE(SUM(applied_amount_rial),0) AS total FROM financial_reconciliation_links WHERE finance_transaction_id=? AND match_state<>'لغوشده'").bind(transactionId).first();
    const sourceApplied = await env.DB.prepare("SELECT COALESCE(SUM(applied_amount_rial),0) AS total FROM financial_reconciliation_links WHERE source_entity_type=? AND source_entity_id=? AND match_state<>'لغوشده'").bind(sourceEntityType, sourceEntityId).first();
    if (Number(transactionApplied?.total || 0) + appliedAmountRial > Number(transaction.amount_rial)) return jsonError("مبلغ تخصیص از مانده تراکنش بانکی بیشتر است", 409);
    if (Number(sourceApplied?.total || 0) + appliedAmountRial > sourceAmountRial) return jsonError("مبلغ تخصیص از مانده فاکتور یا معامله بیشتر است", 409);
    const id = existingPair?.id ? String(existingPair.id) : crypto.randomUUID();
    const nextSourceTotal = Number(sourceApplied?.total || 0) + appliedAmountRial;
    const transactionReconciliation = bankReconciliationSummary(transaction.amount_rial, Number(transactionApplied?.total || 0) + appliedAmountRial);
    const statements = [
      existingPair
        ? env.DB.prepare("UPDATE financial_reconciliation_links SET applied_amount_rial=?,match_state='تأییدشده',reason=?,created_by=?,confirmed_by=?,created_at=CURRENT_TIMESTAMP WHERE id=? AND match_state='لغوشده'").bind(appliedAmountRial, reason || null, profile.fullName, profile.fullName, id)
        : env.DB.prepare("INSERT INTO financial_reconciliation_links (id,finance_transaction_id,source_entity_type,source_entity_id,applied_amount_rial,match_state,reason,created_by,confirmed_by) VALUES (?,?,?,?,?,'تأییدشده',?,?,?)").bind(id, transactionId, sourceEntityType, sourceEntityId, appliedAmountRial, reason || null, profile.fullName, profile.fullName),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "تخصیص تراکنش بانکی به منبع مالی", "financial_reconciliation", id, JSON.stringify({ transactionId, sourceEntityType, sourceEntityId, appliedAmountRial, sourceAmountRial, transactionReconciliation, reason:reason || null })),
    ];
    if (sourceEntityType === "supplier_invoice") statements.push(env.DB.prepare("INSERT INTO supplier_invoice_controls (invoice_id,bank_reconciliation_status,allocation_status,confirmed_transaction_id,confirmed_by,confirmed_at) VALUES (?,?,'نیازمند کنترل تخصیص',?,?,CURRENT_TIMESTAMP) ON CONFLICT(invoice_id) DO UPDATE SET bank_reconciliation_status=excluded.bank_reconciliation_status,confirmed_transaction_id=excluded.confirmed_transaction_id,confirmed_by=excluded.confirmed_by,confirmed_at=CURRENT_TIMESTAMP").bind(sourceEntityId, nextSourceTotal === sourceAmountRial ? "تطبیق کامل" : "تطبیق بخشی", transactionId, profile.fullName));
    await env.DB.batch(statements);
    return Response.json({ reconciliation:{ id, transactionId, sourceEntityType, sourceEntityId, appliedAmountRial, matchState:"تأییدشده" }, transactionReconciliation }, { status:201 });
  }

  const reconciliationMatch = url.pathname.match(/^\/api\/finance\/reconciliations\/([^/]+)$/);
  if (reconciliationMatch && request.method === "PATCH") {
    if (!profile.canFinance) return jsonError("دسترسی اصلاح تطبیق مالی ندارید", 403);
    const id = decodeURIComponent(reconciliationMatch[1]);
    const before = await env.DB.prepare("SELECT * FROM financial_reconciliation_links WHERE id=?").bind(id).first();
    if (!before) return jsonError("تطبیق پیدا نشد", 404);
    if (before.match_state === "لغوشده") return Response.json({ ok:true, status:"لغوشده" });
    const reason = cleanText((await request.json().catch(() => ({}))).reason, 800);
    if (!reason) return jsonError("دلیل لغو تطبیق الزامی است", 400);
    const statements = [
      env.DB.prepare("UPDATE financial_reconciliation_links SET match_state='لغوشده',reason=? WHERE id=?").bind(reason, id),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "لغو غیرحذفی تطبیق مالی", "financial_reconciliation", id, JSON.stringify(before), JSON.stringify({ ...before, match_state:"لغوشده", reason })),
    ];
    if (before.source_entity_type === "supplier_invoice") {
      const remaining = await env.DB.prepare("SELECT COALESCE(SUM(applied_amount_rial),0) AS total FROM financial_reconciliation_links WHERE source_entity_type='supplier_invoice' AND source_entity_id=? AND match_state<>'لغوشده' AND id<>?").bind(before.source_entity_id, id).first();
      statements.push(env.DB.prepare("UPDATE supplier_invoice_controls SET bank_reconciliation_status=?,confirmed_transaction_id=CASE WHEN ?=0 THEN NULL ELSE confirmed_transaction_id END,confirmed_by=?,confirmed_at=CURRENT_TIMESTAMP WHERE invoice_id=?").bind(Number(remaining?.total || 0) > 0 ? "تطبیق بخشی" : "نیازمند تطبیق", Number(remaining?.total || 0), profile.fullName, before.source_entity_id));
    }
    await env.DB.batch(statements);
    return Response.json({ ok:true, status:"لغوشده" });
  }

  if (url.pathname === "/api/finance/questions/inbox" && request.method === "GET") {
	if (TECHNICIANS.has(profile.id)) return Response.json({ questions: [] });
    const rows = await env.DB.prepare("SELECT q.id,q.transaction_id,q.question,q.answer,q.status,q.created_at,q.updated_at,t.transaction_type,t.vehicle_id,t.counterparty,t.occurred_at,t.description AS transaction_description,p.full_name AS asker_name FROM finance_questions q JOIN finance_transactions t ON t.id=q.transaction_id LEFT JOIN people p ON p.id=q.asked_by WHERE q.assigned_to=? ORDER BY CASE WHEN q.status='باز' THEN 0 ELSE 1 END,q.created_at DESC LIMIT 100").bind(profile.id).all();
    return Response.json({ questions: rows.results.map((row) => profile.canFinance ? row : { ...row, amount_rial: undefined }) });
  }

  const detailsMatch = url.pathname.match(/^\/api\/finance\/transactions\/(\d+)\/details$/);
  if (detailsMatch && request.method === "PATCH") {
    if (!profile.canFinance) return jsonError("دسترسی ویرایش اطلاعات کنترلی مالی ندارید", 403);
    const transactionId = Number(detailsMatch[1]);
    const transaction = await env.DB.prepare("SELECT id FROM finance_transactions WHERE id=?").bind(transactionId).first();
    if (!transaction) return jsonError("تراکنش پیدا نشد", 404);
    const payload = await request.json().catch(() => ({}));
    const economicPurpose = cleanText(payload.economicPurpose, 300);
    const documentStatus = cleanText(payload.documentStatus, 80) || "بدون سند";
    if (!economicPurpose) return jsonError("هدف اقتصادی تراکنش الزامی است", 400);
    if (!["بدون سند", "سند پیوست شد", "سند نزد ثبت‌کننده", "نیازمند دریافت سند", "سند تأیید شد"].includes(documentStatus)) return jsonError("وضعیت سند نامعتبر است", 400);
    const before = await env.DB.prepare("SELECT * FROM finance_transaction_details WHERE transaction_id=?").bind(transactionId).first();
    const details = {
      economicPurpose,
      serviceCategory: cleanText(payload.serviceCategory, 120) || null,
      settlementPeriod: cleanText(payload.settlementPeriod, 120) || null,
      paymentMethod: cleanText(payload.paymentMethod, 80) || null,
      documentStatus,
      supplierMessageRef: cleanText(payload.supplierMessageRef, 300) || null,
      sepidarAccountCode: cleanText(payload.sepidarAccountCode, 80) || null,
      sepidarPartyCode: cleanText(payload.sepidarPartyCode, 80) || null,
      rawDescription: cleanText(payload.rawDescription, 2000) || null,
    };
    await env.DB.batch([
      env.DB.prepare("INSERT INTO finance_transaction_details (transaction_id,economic_purpose,service_category,settlement_period,payment_method,document_status,supplier_message_ref,sepidar_account_code,sepidar_party_code,raw_description) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(transaction_id) DO UPDATE SET economic_purpose=excluded.economic_purpose,service_category=excluded.service_category,settlement_period=excluded.settlement_period,payment_method=excluded.payment_method,document_status=excluded.document_status,supplier_message_ref=excluded.supplier_message_ref,sepidar_account_code=excluded.sepidar_account_code,sepidar_party_code=excluded.sepidar_party_code,raw_description=excluded.raw_description,updated_at=CURRENT_TIMESTAMP").bind(transactionId, details.economicPurpose, details.serviceCategory, details.settlementPeriod, details.paymentMethod, details.documentStatus, details.supplierMessageRef, details.sepidarAccountCode, details.sepidarPartyCode, details.rawDescription),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "تکمیل جزئیات کنترلی تراکنش مالی", "finance_transaction", String(transactionId), before ? JSON.stringify(before) : null, JSON.stringify(details)),
    ]);
    return Response.json({ ok: true, transactionId, details });
  }

  if (url.pathname === "/api/finance/inquiries" && request.method === "POST") {
    if (!profile.canFinance) return jsonError("ثبت ابهام مالی فقط برای نقش مالی یا مدیر مجاز است", 403);
    if (Number(request.headers.get("content-length") || 0) > 50 * 1024 * 1024) return jsonError("حجم درخواست بیش از حد مجاز است", 413);
    const form = await request.formData();
    const subject = cleanText(form.get("subject"), 220);
    const body = cleanText(form.get("body"), 4000);
    const category = cleanText(form.get("category"), 80) || "سایر";
    const priority = cleanText(form.get("priority"), 30) || "عادی";
    const requestedStatus = cleanText(form.get("status"), 30) === "پیش‌نویس" ? "پیش‌نویس" : "ارسال‌شده";
    const recipientIds = [...new Set(form.getAll("recipients").map((value) => cleanText(value, 60)).filter((id) => FINANCE_INQUIRY_RECIPIENTS.has(id)))];
    const vehicleId = cleanText(form.get("vehicleId"), 40) || null;
    const transactionRaw = cleanText(form.get("transactionId"), 30);
    const transactionId = transactionRaw ? Number(transactionRaw) : null;
    const files = form.getAll("files").filter((file) => file instanceof File && file.size);
    const fileError = validateFinanceInquiryFiles(files);
    if (!subject) return jsonError("عنوان پرسش الزامی است", 400);
    if (requestedStatus !== "پیش‌نویس" && !body) return jsonError("برای ارسال، شرح پرسش الزامی است", 400);
    if (requestedStatus !== "پیش‌نویس" && !recipientIds.length) return jsonError("حداقل یک پاسخ‌گو انتخاب کنید", 400);
    if (!FINANCE_INQUIRY_PRIORITIES.has(priority)) return jsonError("اولویت نامعتبر است", 400);
    if (transactionRaw && (!Number.isInteger(transactionId) || transactionId <= 0)) return jsonError("شناسه تراکنش نامعتبر است", 400);
    if (fileError) return jsonError(fileError, 400);
    if (vehicleId && !await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first()) return jsonError("خودروی انتخاب‌شده پیدا نشد", 404);
    if (transactionId && !await env.DB.prepare("SELECT id FROM finance_transactions WHERE id=?").bind(transactionId).first()) return jsonError("تراکنش انتخاب‌شده پیدا نشد", 404);
    const id = crypto.randomUUID();
    const messageId = body ? crypto.randomUUID() : null;
    const amountToman = numberOrNull(form.get("amountToman"));
    const statements = [
      env.DB.prepare("INSERT INTO finance_inquiries (id,asked_by,subject,category,vehicle_id,vehicle_hint,transaction_id,transaction_hint,counterparty,amount_rial,occurred_on,status,priority) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(id, profile.id, subject, category, vehicleId, cleanText(form.get("vehicleHint"), 300) || null, transactionId, cleanText(form.get("transactionHint"), 600) || null, cleanText(form.get("counterparty"), 240) || null, amountToman == null ? null : Math.round(amountToman * 10), cleanText(form.get("occurredOn"), 30) || null, requestedStatus, priority),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)")
        .bind(profile.fullName, requestedStatus === "پیش‌نویس" ? "ذخیره پیش‌نویس ابهام مالی" : "ثبت و ارجاع ابهام مالی", "finance_inquiry", id, JSON.stringify({ subject, category, vehicleId, transactionId, recipients:recipientIds, status:requestedStatus, fileCount:files.length })),
    ];
    if (messageId) statements.push(env.DB.prepare("INSERT INTO finance_inquiry_messages (id,inquiry_id,author_id,body) VALUES (?,?,?,?)").bind(messageId, id, profile.id, body));
    for (const recipientId of recipientIds) statements.push(env.DB.prepare("INSERT INTO finance_inquiry_recipients (inquiry_id,user_id) VALUES (?,?)").bind(id, recipientId));
    await env.DB.batch(statements);
    const savedFiles = await saveFinanceInquiryFiles(env, profile, id, files);
    if (requestedStatus !== "پیش‌نویس") {
      for (const recipientId of recipientIds) {
        await createNotification(env, ctx, recipientId, profile.id, "ابهام مالی جدید", subject, body || "مدرک تازه برای بررسی ثبت شد", "/finance-v18#questions", "finance_inquiry", id, priority === "فوری" ? "high" : "normal");
      }
    }
    return Response.json({ inquiry:{ id, status:requestedStatus, subject }, attachments:savedFiles }, { status:201 });
  }

  const inquiryMessageMatch = url.pathname.match(/^\/api\/finance\/inquiries\/([^/]+)\/messages$/);
  if (inquiryMessageMatch && request.method === "POST") {
    const inquiryId = decodeURIComponent(inquiryMessageMatch[1]);
    const inquiry = await financeInquiryAccessRow(env, profile, inquiryId);
    if (!inquiry) return jsonError("پرونده پرسش پیدا نشد یا دسترسی مجاز نیست", 404);
    if (Number(request.headers.get("content-length") || 0) > 50 * 1024 * 1024) return jsonError("حجم درخواست بیش از حد مجاز است", 413);
    const form = await request.formData();
    const files = form.getAll("files").filter((file) => file instanceof File && file.size);
    const fileError = validateFinanceInquiryFiles(files);
    if (fileError) return jsonError(fileError, 400);
    const body = cleanText(form.get("body"), 4000) || (files.length ? "مدرک جدید برای این پرسش بارگذاری شد." : "");
    if (!body) return jsonError("متن پاسخ یا حداقل یک مدرک الزامی است", 400);
    const messageId = crypto.randomUUID();
    const nextStatus = profile.id === String(inquiry.asked_by) ? "در انتظار پاسخ" : "پاسخ‌داده‌شده";
    await env.DB.batch([
      env.DB.prepare("INSERT INTO finance_inquiry_messages (id,inquiry_id,author_id,body) VALUES (?,?,?,?)").bind(messageId, inquiryId, profile.id, body),
      env.DB.prepare("UPDATE finance_inquiries SET status=?,closed_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(nextStatus, inquiryId),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "افزودن پیام به ابهام مالی", "finance_inquiry", inquiryId, JSON.stringify({ messageId, status:nextStatus, fileCount:files.length })),
    ]);
    const savedFiles = await saveFinanceInquiryFiles(env, profile, inquiryId, files);
    const recipientRows = await env.DB.prepare("SELECT user_id FROM finance_inquiry_recipients WHERE inquiry_id=?").bind(inquiryId).all();
    const targets = profile.id === String(inquiry.asked_by) ? recipientRows.results.map((row) => String(row.user_id)) : [String(inquiry.asked_by)];
    for (const target of [...new Set(targets)].filter((id) => id && id !== profile.id)) {
      await createNotification(env, ctx, target, profile.id, "پاسخ در پرونده ابهام مالی", String(inquiry.subject), body, "/finance-v18#questions", "finance_inquiry", inquiryId, "high");
    }
    return Response.json({ message:{ id:messageId, body, status:nextStatus }, attachments:savedFiles }, { status:201 });
  }

  const inquiryMatch = url.pathname.match(/^\/api\/finance\/inquiries\/([^/]+)$/);
  if (inquiryMatch && request.method === "PATCH") {
    const inquiryId = decodeURIComponent(inquiryMatch[1]);
    const inquiry = await financeInquiryAccessRow(env, profile, inquiryId);
    if (!inquiry) return jsonError("پرونده پرسش پیدا نشد یا دسترسی مجاز نیست", 404);
    const payload = await request.json().catch(() => ({}));
    const status = cleanText(payload.status, 40);
    if (!FINANCE_INQUIRY_STATUSES.has(status) || status === "پیش‌نویس") return jsonError("وضعیت درخواستی نامعتبر است", 400);
    await env.DB.batch([
      env.DB.prepare("UPDATE finance_inquiries SET status=?,closed_at=CASE WHEN ?='مختومه' THEN CURRENT_TIMESTAMP ELSE NULL END,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status, status, inquiryId),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "تغییر وضعیت ابهام مالی", "finance_inquiry", inquiryId, JSON.stringify({ status:inquiry.status }), JSON.stringify({ status })),
    ]);
    return Response.json({ ok:true, status });
  }

  if (url.pathname.startsWith("/api/finance/inquiry-files/") && request.method === "GET") {
    const attachmentId = decodeURIComponent(url.pathname.slice("/api/finance/inquiry-files/".length));
    const meta = await env.DB.prepare("SELECT a.object_key,a.file_name,a.content_type,a.entity_id FROM attachments a WHERE a.id=? AND a.entity_type='finance_inquiry'").bind(attachmentId).first();
    if (!meta || !await financeInquiryAccessRow(env, profile, String(meta.entity_id))) return jsonError("فایل پیدا نشد یا دسترسی مجاز نیست", 404);
    const object = await env.BUCKET.get(String(meta.object_key));
    if (!object) return new Response("فایل پیدا نشد", { status:404 });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("content-type", String(meta.content_type));
    headers.set("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(String(meta.file_name))}`);
    headers.set("cache-control", "private, no-store");
    headers.set("x-content-type-options", "nosniff");
    return new Response(object.body, { headers });
  }

  if (url.pathname === "/api/finance/questions" && request.method === "POST") {
    if (!profile.canFinance) return jsonError("ثبت پرسش مالی فقط برای نقش مالی یا مدیر مجاز است", 403);
    const payload = await request.json();
    const transactionId = Number(payload.transactionId);
    const question = cleanText(payload.question, 1600);
    if (!Number.isInteger(transactionId) || transactionId <= 0 || !question) return jsonError("تراکنش و متن پرسش الزامی است", 400);
    const transaction = await env.DB.prepare("SELECT id,created_by,transaction_type,vehicle_id FROM finance_transactions WHERE id=?").bind(transactionId).first();
    if (!transaction) return jsonError("تراکنش پیدا نشد", 404);
    const assignedTo = cleanText(payload.assignedTo, 60) || await userIdForFullName(env.DB, String(transaction.created_by));
    if (!assignedTo || !KNOWN_USERS.has(assignedTo)) return jsonError("ثبت‌کننده حساب فعال قابل ارجاع ندارد؛ مسئول پاسخ را انتخاب کنید", 409);
	if (TECHNICIANS.has(assignedTo)) return jsonError("حساب فنی فقط برای دستورکارهای فنی است و پرسش مالی دریافت نمی‌کند", 409);
    const active = await env.DB.prepare("SELECT p.id FROM people p JOIN auth_users a ON a.person_id=p.id AND lower(a.username)=lower(p.id) WHERE p.id=? AND p.active=1 AND a.active=1").bind(assignedTo).first();
    if (!active) return jsonError("کاربر پاسخ‌گو فعال نیست", 409);
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO finance_questions (id,transaction_id,asked_by,assigned_to,question) VALUES (?,?,?,?,?)").bind(id, transactionId, profile.id, assignedTo, question),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json,requires_approval) VALUES (?,?,?,?,?,0)").bind(profile.fullName, "ارجاع پرسش مالی به ثبت‌کننده", "finance_question", id, JSON.stringify({ transactionId, assignedTo, question })),
    ]);
    await createNotification(env, ctx, assignedTo, profile.id, "پرسش مالی", `پرسش مالی درباره تراکنش #${transactionId}`, question, "/notifications-v18#finance-questions", "finance_question", id, "high");
    return Response.json({ question: { id, transactionId, assignedTo, status: "باز" } }, { status: 201 });
  }

  const questionMatch = url.pathname.match(/^\/api\/finance\/questions\/([^/]+)$/);
  if (questionMatch && request.method === "PATCH") {
	if (TECHNICIANS.has(profile.id)) return jsonError("حساب فنی به گردش مالی دسترسی ندارد", 403);
    const id = decodeURIComponent(questionMatch[1]);
    const before = await env.DB.prepare("SELECT * FROM finance_questions WHERE id=?").bind(id).first();
    if (!before) return jsonError("پرسش پیدا نشد", 404);
    if (String(before.assigned_to) !== profile.id && !profile.isManager) return jsonError("فقط پاسخ‌گوی تعیین‌شده یا مدیر می‌تواند پاسخ دهد", 403);
    const answer = cleanText((await request.json()).answer, 2400);
    if (!answer) return jsonError("متن پاسخ الزامی است", 400);
    await env.DB.batch([
      env.DB.prepare("UPDATE finance_questions SET answer=?,status='پاسخ‌داده‌شده',answered_by=?,answered_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(answer, profile.id, id),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "پاسخ به پرسش مالی", "finance_question", id, JSON.stringify(before), JSON.stringify({ answer, answeredBy: profile.id })),
    ]);
    await createNotification(env, ctx, String(before.asked_by), profile.id, "پاسخ مالی", `پاسخ تراکنش #${before.transaction_id} ثبت شد`, answer, "/finance-v18#questions", "finance_question", id, "high");
    return Response.json({ ok: true, status: "پاسخ‌داده‌شده" });
  }

  if (url.pathname === "/api/finance/sepidar-control-export.csv" && request.method === "GET") {
    if (!profile.canFinance) return jsonError("دسترسی خروجی مالی ندارید", 403);
    const rows = await env.DB.prepare("SELECT f.id,f.transaction_type,f.amount_rial,f.vehicle_id,f.counterparty,f.source_account,f.destination_account,f.occurred_at,f.tracking_ref,f.bank_status,f.source_type,f.confidence,f.review_status,f.description,f.created_by,f.created_at,d.economic_purpose,d.service_category,d.settlement_period,d.payment_method,d.document_status,d.supplier_message_ref,d.sepidar_account_code,d.sepidar_party_code,d.raw_description FROM finance_transactions f LEFT JOIN finance_transaction_details d ON d.transaction_id=f.id ORDER BY f.occurred_at,f.id").all();
    const columns = ["شناسه", "نوع گردش", "ماهیت سند سپیدار", "مبلغ ریال", "شناسه خودرو", "طرف حساب", "هدف اقتصادی", "گروه خدمت", "دوره تسویه", "روش پرداخت", "حساب مبدأ", "حساب مقصد", "تاریخ وقوع", "شماره پیگیری", "وضعیت بانک", "وضعیت سند", "نوع منبع", "مرجع پیام/تأمین‌کننده", "اطمینان", "وضعیت بررسی", "کد حساب سپیدار", "کد طرف حساب سپیدار", "شرح خام", "ثبت‌کننده", "تاریخ ثبت", "آماده انتقال سپیدار", "مانع انتقال"];
    const records = rows.results.map((row) => {
      const blockers = [];
      if (row.amount_rial == null) blockers.push("مبلغ نامشخص");
      if (row.bank_status !== "قطعی طبق بانک") blockers.push("عدم قطعیت بانک");
      if (row.review_status !== "تأییدشده") blockers.push("کنترل‌نشده");
      if (row.transaction_type === "انتقال داخلی") blockers.push("انتقال داخلی؛ ثبت جدا/دستی در سپیدار");
      if (!row.economic_purpose) blockers.push("هدف اقتصادی نامشخص");
      const sepidarNature = row.transaction_type === "دریافت" ? "دریافت" : ["پرداخت", "هزینه"].includes(row.transaction_type) ? "پرداخت" : row.transaction_type === "انتقال داخلی" ? "انتقال داخلی/کنترل جدا" : "تعهد/چک";
      return [row.id, row.transaction_type, sepidarNature, row.amount_rial, row.vehicle_id, row.counterparty, row.economic_purpose, row.service_category, row.settlement_period, row.payment_method, row.source_account, row.destination_account, row.occurred_at, row.tracking_ref, row.bank_status, row.document_status || "بدون سند", row.source_type, row.supplier_message_ref, row.confidence, row.review_status, row.sepidar_account_code, row.sepidar_party_code, row.raw_description || row.description, row.created_by, row.created_at, blockers.length ? "خیر" : "بله", blockers.join("؛ ")];
    });
    const csv = `\ufeff${[columns, ...records].map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const batchId = crypto.randomUUID();
    const confirmed = rows.results.filter((row) => row.bank_status === "قطعی طبق بانک" && row.review_status === "تأییدشده" && row.amount_rial != null && row.transaction_type !== "انتقال داخلی" && Boolean(row.economic_purpose));
    const total = confirmed.reduce((sum, row) => sum + Number(row.amount_rial || 0), 0);
    await env.DB.prepare("INSERT INTO sepidar_export_batches (id,exported_by,row_count,confirmed_row_count,control_total_rial,filter_json) VALUES (?,?,?,?,?,?)").bind(batchId, profile.id, rows.results.length, confirmed.length, total, JSON.stringify({ mode: "control-export", officialImportTemplate: false })).run();
    return new Response(csv, { headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename=parsacar-sepidar-control-${tehranParts().date}.csv`,
      "cache-control": "no-store",
      "x-parsacar-export-batch": batchId,
    } });
  }
  return null;
}

function masterRowState(payloadJson) {
  return /نامشخص|باز|نیازمند|احتمال|کاندیدا|توضیح دهد/.test(String(payloadJson || "")) ? "نیازمند بازبینی" : "قطعی/کنترلی";
}

function normalizeIdentity(value) {
  return String(value || "").normalize("NFKC").replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[\sـ\-_/]+/g,"").toLowerCase();
}

function normalizeBankIdentifier(value) {
  return normalizeDigits(value).normalize("NFKC").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

function isCompleteIranPlate(value) {
  const text=String(value || "");
  return text.includes("ایران") && (text.match(/[0-9۰-۹]/g) || []).length >= 7 && !/نامشخص|اعلام نشده/.test(text);
}

async function handleMasterData(request, env, profile) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/master-data/")) return null;
  if (!profile.canFinance) return jsonError("دسترسی آرشیو مادر فقط برای مدیریت و نقش مالی مجاز است", 403);
  const managerImport = MANAGERS.has(profile.id);
  if (url.pathname === "/api/master-data/import/init" && request.method === "POST") {
    if (!managerImport) return jsonError("ورود فایل مادر فقط برای مدیران مجاز است", 403);
    if (Number(request.headers.get("content-length") || 0) > 256 * 1024) return jsonError("فایل کنترل ورود بیش از حد بزرگ است", 413);
    const manifest = await request.json().catch(() => null);
    const batchId = cleanText(manifest?.batch_id, 80);
    const sourceName = cleanText(manifest?.source_file, 180);
    const sourceSha = cleanText(manifest?.source_sha256, 64).toLowerCase();
    const rowCount = Number(manifest?.curated_index_rows);
    const sourceSize = Number(manifest?.source_size_bytes);
    const sheets = Array.isArray(manifest?.sheets) ? manifest.sheets : [];
    const curatedJsonlSha=cleanText(manifest?.curated_jsonl_sha256,64).toLowerCase();
    if (!batchId || !sourceName.endsWith(".xlsx") || !/^[a-f0-9]{64}$/.test(sourceSha) || !/^[a-f0-9]{64}$/.test(curatedJsonlSha) || !Number.isInteger(rowCount) || rowCount<1 || rowCount>100000 || sourceSize < 1 || sourceSize > 15 * 1024 * 1024 || !sheets.length || sheets.length > 200) return jsonError("مشخصات بسته ورود معتبر نیست", 400);
    const normalizedSheets = sheets.map((sheet) => ({ name:cleanText(sheet?.name, 160), classification:cleanText(sheet?.classification, 40), rowCount:Number(sheet?.nonempty_rows) })).filter((sheet) => sheet.name && ["curated_index","raw_archive"].includes(sheet.classification) && Number.isInteger(sheet.rowCount) && sheet.rowCount >= 0);
    if (normalizedSheets.length !== sheets.length) return jsonError("فهرست شیت‌ها معتبر نیست", 400);
    const curatedSheetCount = normalizedSheets.filter((sheet) => sheet.classification === "curated_index").length;
    const rawSheetCount = normalizedSheets.filter((sheet) => sheet.classification === "raw_archive").length;
    const existing = await env.DB.prepare("SELECT id,source_sha256,curated_row_count FROM master_import_batches WHERE id=? OR source_sha256=? LIMIT 1").bind(batchId, sourceSha).first();
    if (existing && (String(existing.id) !== batchId || String(existing.source_sha256) !== sourceSha || Number(existing.curated_row_count) !== rowCount)) return jsonError("این شناسه ورود قبلاً با مشخصات متفاوت ثبت شده است", 409);
    const rulesJson = JSON.stringify({ ...(manifest?.rules || {}), source_size_bytes:sourceSize, curated_jsonl_sha256:curatedJsonlSha });
    const statements = [env.DB.prepare("INSERT INTO master_import_batches (id,source_name,source_sha256,status,curated_row_count,raw_sheet_count,curated_sheet_count,rules_json,created_by) VALUES (?,?,?,'در حال ورود',?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET source_name=excluded.source_name,status=CASE WHEN master_import_batches.status='واردشده و آماده بازبینی' THEN master_import_batches.status ELSE 'در حال ورود' END,raw_sheet_count=excluded.raw_sheet_count,curated_sheet_count=excluded.curated_sheet_count,rules_json=excluded.rules_json").bind(batchId, sourceName, sourceSha, rowCount, rawSheetCount, curatedSheetCount, rulesJson, profile.id)];
    for (const sheet of normalizedSheets) statements.push(env.DB.prepare("INSERT INTO master_import_sheet_stats (batch_id,sheet_name,classification,row_count) VALUES (?,?,?,?) ON CONFLICT(batch_id,sheet_name) DO UPDATE SET classification=excluded.classification,row_count=excluded.row_count").bind(batchId, sheet.name, sheet.classification, sheet.rowCount));
    await env.DB.batch(statements);
    await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "آغاز ورود کنترل‌شده فایل مادر", "master_import", batchId, JSON.stringify({ sourceName, sourceSha, rowCount })).run();
    return Response.json({ ok:true, batchId, expectedRows:rowCount });
  }
  if (url.pathname === "/api/master-data/import/source" && request.method === "POST") {
    if (!managerImport) return jsonError("بارگذاری فایل مادر فقط برای مدیران مجاز است", 403);
    if (Number(request.headers.get("content-length") || 0) > 16 * 1024 * 1024) return jsonError("حجم فایل مادر بیش از حد مجاز است", 413);
    const form = await request.formData().catch(() => null);
    const batchId = cleanText(form?.get("batchId"), 80);
    const file = form?.get("file");
    if (!batchId || !(file instanceof File)) return jsonError("شناسه بسته و فایل مادر الزامی است", 400);
    const batch = await env.DB.prepare("SELECT source_name,source_sha256,rules_json FROM master_import_batches WHERE id=?").bind(batchId).first();
    if (!batch) return jsonError("ابتدا فایل کنترل ورود را ثبت کنید", 404);
    let rules={}; try { rules=JSON.parse(String(batch.rules_json || "{}")); } catch {}
    if (file.name !== String(batch.source_name) || file.size !== Number(rules.source_size_bytes || 0) || file.size > 15 * 1024 * 1024) return jsonError("نام یا اندازه فایل مادر با بسته کنترل یکسان نیست", 400);
    const bytes = await file.arrayBuffer();
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((value) => value.toString(16).padStart(2,"0")).join("");
    if (digest !== String(batch.source_sha256)) return jsonError("هش فایل مادر با نسخه تأییدشده یکسان نیست", 400);
    const objectKey = `master-data/${batchId}/${digest}-${String(batch.source_name).replace(/[^a-zA-Z0-9._-]/g,"_")}`;
    await env.BUCKET.put(objectKey, bytes, { httpMetadata:{ contentType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }, customMetadata:{ batchId, sha256:digest, uploadedBy:profile.id } });
    await env.DB.prepare("UPDATE master_import_batches SET source_object_key=? WHERE id=?").bind(objectKey, batchId).run();
    return Response.json({ ok:true, sha256:digest });
  }
  if (url.pathname === "/api/master-data/import/curated-source" && request.method === "POST") {
    if (!managerImport) return jsonError("بارگذاری آرشیو JSONL فقط برای مدیران مجاز است", 403);
    if (Number(request.headers.get("content-length") || 0) > 9 * 1024 * 1024) return jsonError("حجم آرشیو JSONL بیش از حد مجاز است", 413);
    const form = await request.formData().catch(() => null);
    const batchId = cleanText(form?.get("batchId"), 80);
    const file = form?.get("file");
    if (!batchId || !(file instanceof File)) return jsonError("شناسه بسته و آرشیو JSONL الزامی است", 400);
    const batch = await env.DB.prepare("SELECT rules_json FROM master_import_batches WHERE id=?").bind(batchId).first();
    if (!batch) return jsonError("ابتدا فایل کنترل ورود را ثبت کنید", 404);
    let rules={}; try { rules=JSON.parse(String(batch.rules_json || "{}")); } catch {}
    const bytes = await file.arrayBuffer();
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((value) => value.toString(16).padStart(2,"0")).join("");
    if (digest !== String(rules.curated_jsonl_sha256 || "") || file.size > 8 * 1024 * 1024) return jsonError("هش یا اندازه آرشیو JSONL با بسته کنترل یکسان نیست", 400);
    const objectKey = `master-data/${batchId}/${digest}-curated-rows.jsonl`;
    await env.BUCKET.put(objectKey, bytes, { httpMetadata:{ contentType:"application/x-ndjson" }, customMetadata:{ batchId, sha256:digest, uploadedBy:profile.id } });
    rules.curated_object_key=objectKey; rules.curated_size_bytes=file.size;
    await env.DB.prepare("UPDATE master_import_batches SET rules_json=? WHERE id=?").bind(JSON.stringify(rules),batchId).run();
    return Response.json({ ok:true, sha256:digest, sizeBytes:file.size });
  }
  if (url.pathname === "/api/master-data/import/rows" && request.method === "POST") {
    if (!managerImport) return jsonError("ورود ردیف‌های مادر فقط برای مدیران مجاز است", 403);
    if (Number(request.headers.get("content-length") || 0) > 1024 * 1024) return jsonError("بسته ردیف‌ها بیش از حد بزرگ است", 413);
    const body = await request.json().catch(() => null);
    const batchId = cleanText(body?.batchId, 80);
    const rows = Array.isArray(body?.rows) ? body.rows : [];
    if (!batchId || !rows.length || rows.length > 75) return jsonError("بسته ردیف‌ها معتبر نیست", 400);
    const batch = await env.DB.prepare("SELECT id,status FROM master_import_batches WHERE id=?").bind(batchId).first();
    if (!batch) return jsonError("بسته ورود پیدا نشد", 404);
    const statements=[];
    for (const row of rows) {
      const sheet=cleanText(row?.sheet,160); const rowNumber=Number(row?.row_number); const sourceHash=cleanText(row?.source_hash,64).toLowerCase();
      if (cleanText(row?.batch_id,80)!==batchId || !sheet || !Number.isInteger(rowNumber) || rowNumber < 1 || !/^[a-f0-9]{64}$/.test(sourceHash) || !row?.payload || typeof row.payload !== "object" || Array.isArray(row.payload)) return jsonError("یکی از ردیف‌های بسته معتبر نیست", 400);
      const payloadJson=JSON.stringify(row.payload); if (payloadJson.length > 100000) return jsonError("یک ردیف بیش از حد بزرگ است", 413);
      statements.push(env.DB.prepare("INSERT INTO master_import_rows (batch_id,sheet_name,row_number,source_hash,record_state,payload_json) VALUES (?,?,?,?,?,?) ON CONFLICT(batch_id,sheet_name,row_number) DO UPDATE SET source_hash=excluded.source_hash,record_state=excluded.record_state,payload_json=excluded.payload_json").bind(batchId,sheet,rowNumber,sourceHash,masterRowState(payloadJson),payloadJson));
    }
    await env.DB.batch(statements);
    const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM master_import_rows WHERE batch_id=?").bind(batchId).first();
    return Response.json({ ok:true, imported:Number(count?.count || 0) });
  }
  if (url.pathname === "/api/master-data/import/relationships" && request.method === "POST") {
    if (!managerImport) return jsonError("ثبت پیوستگی فایل مادر فقط برای مدیران مجاز است", 403);
    if (Number(request.headers.get("content-length") || 0) > 1024 * 1024) return jsonError("بسته پیوستگی بیش از حد بزرگ است", 413);
    const body=await request.json().catch(() => null); const batchId=cleanText(body?.batchId,80); const kind=cleanText(body?.kind,32); const items=Array.isArray(body?.items)?body.items:[];
    if (!batchId || !["vehicles","events","parties","bankIdentifiers","booklet"].includes(kind) || !items.length || items.length>30) return jsonError("بسته پیوستگی معتبر نیست",400);
    if (!await env.DB.prepare("SELECT id FROM master_import_batches WHERE id=?").bind(batchId).first()) return jsonError("بسته ورود پیدا نشد",404);
    if (kind === "vehicles") {
      const current=(await env.DB.prepare("SELECT id,name,plate FROM vehicles").all()).results;
      const byId=new Map(current.map((vehicle)=>[String(vehicle.id),vehicle])); const byPlate=new Map(current.filter((vehicle)=>vehicle.plate).map((vehicle)=>[normalizeIdentity(vehicle.plate),vehicle]));
      let processed=0;
      for (const item of items) {
        const masterVehicleId=cleanText(item?.masterVehicleId,80); const sourceHash=cleanText(item?.sourceHash,64).toLowerCase(); const name=cleanText(item?.name,160); const plate=cleanText(item?.plate,80); const vehicleFileId=cleanText(item?.vehicleFileId,80)||null; const modelYear=Number(item?.modelYear)||null; const color=cleanText(item?.color,60)||null;
        if (!masterVehicleId || !name || !/^[a-f0-9]{64}$/.test(sourceHash)) return jsonError("یک شناسه خودرو در بسته معتبر نیست",400);
        const source=await env.DB.prepare("SELECT payload_json FROM master_import_rows WHERE batch_id=? AND sheet_name='13_VEHICLE_MASTER' AND source_hash=?").bind(batchId,sourceHash).first();
        if (!source) return jsonError("منبع یکی از خودروها در فایل مادر پیدا نشد",409);
        let canonical=null,matchStatus="نیازمند بازبینی",matchReason="پلاک کامل و قطعی در منبع موجود نیست";
        const plateMatch=plate ? byPlate.get(normalizeIdentity(plate)) : null; const idMatch=byId.get(masterVehicleId);
        if (plateMatch) { canonical=String(plateMatch.id); matchStatus="تطبیق قطعی پلاک"; matchReason="پلاک کامل با خودروی موجود یکسان است"; }
        else if (idMatch && (!plate || normalizeIdentity(idMatch.plate)===normalizeIdentity(plate))) { canonical=String(idMatch.id); matchStatus="تطبیق قطعی شناسه"; matchReason="شناسه و پلاک با خودروی موجود سازگار است"; }
        else if (isCompleteIranPlate(plate) && !idMatch) {
          const sold=/فروخته/.test(cleanText(item?.status,200));
          await env.DB.prepare("INSERT INTO vehicles (id,name,plate,model_year,color,lifecycle_stage,status,status_tone,current_location,sold) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(masterVehicleId,name,plate,modelYear,color,sold?"فروش":"آرشیو/بازبینی",sold?"فروخته‌شده — واردشده از فایل مادر":"واردشده از فایل مادر — نیازمند بازبینی",sold?"green":"amber","آرشیو فایل مادر",sold?1:0).run();
          canonical=masterVehicleId; matchStatus="ایجاد از پلاک کامل"; matchReason="رکورد واقعی با پلاک کامل و بدون تعارض ایجاد شد"; const created={id:canonical,name,plate};byId.set(canonical,created);byPlate.set(normalizeIdentity(plate),created);
        } else if (idMatch) { matchStatus="تعارض شناسه"; matchReason="شناسه موجود با پلاک فایل مادر سازگار نیست"; }
        await env.DB.prepare("INSERT INTO master_vehicle_registry (batch_id,master_vehicle_id,vehicle_file_id,name,plate,model_year,color,source_hash,canonical_vehicle_id,match_status,match_reason,payload_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(batch_id,master_vehicle_id) DO UPDATE SET vehicle_file_id=excluded.vehicle_file_id,name=excluded.name,plate=excluded.plate,model_year=excluded.model_year,color=excluded.color,source_hash=excluded.source_hash,canonical_vehicle_id=excluded.canonical_vehicle_id,match_status=excluded.match_status,match_reason=excluded.match_reason,payload_json=excluded.payload_json,updated_at=CURRENT_TIMESTAMP").bind(batchId,masterVehicleId,vehicleFileId,name,plate||null,modelYear,color,sourceHash,canonical,matchStatus,matchReason,String(source.payload_json)).run();
        processed++;
      }
      return Response.json({ok:true,processed});
    }
    if (kind === "parties") {
      const validGroups=new Set(["تأمین‌کننده قطعات و خدمات","پیمانکار فنی","فروشنده خودرو","خریدار خودرو","کارکنان داخلی","طرف حساب فایل مادر"]);
      const contactGroups=new Set(["تأمین‌کننده قطعات و خدمات","پیمانکار فنی","فروشنده خودرو","خریدار خودرو"]);
      let processed=0;
      for (const item of items) {
        const sourceHash=cleanText(item?.sourceHash,64).toLowerCase(); const sourceSheet=cleanText(item?.sheetName,160); const sourceRowNumber=Number(item?.rowNumber); const displayName=cleanText(item?.displayName,240); const normalizedName=normalizeIdentity(displayName); const entityGroup=cleanText(item?.entityGroup,80); const relationRole=cleanText(item?.relationRole,300)||null; const confidence=cleanText(item?.confidence,100)||"نیازمند بازبینی";
        if (!/^[a-f0-9]{64}$/.test(sourceHash) || !sourceSheet || !Number.isInteger(sourceRowNumber) || sourceRowNumber<1 || normalizedName.length<2 || !validGroups.has(entityGroup)) return jsonError("یکی از اشخاص فایل مادر معتبر نیست",400);
        const source=await env.DB.prepare("SELECT payload_json FROM master_import_rows WHERE batch_id=? AND sheet_name=? AND row_number=? AND source_hash=?").bind(batchId,sourceSheet,sourceRowNumber,sourceHash).first();
        if (!source) return jsonError("منبع یکی از اشخاص/تأمین‌کنندگان در فایل مادر پیدا نشد",409);
        const candidates=(await env.DB.prepare("SELECT id,display_name,entity_group FROM contact_entities WHERE active=1 AND entity_group=?").bind(entityGroup).all()).results.filter((row)=>normalizeIdentity(row.display_name)===normalizedName);
        let canonicalContactId=null,matchStatus="ثبت منبع؛ نیازمند بازبینی";
        if (candidates.length===1) { canonicalContactId=String(candidates[0].id); matchStatus="تطبیق قطعی نام و گروه"; }
        else if (candidates.length===0 && contactGroups.has(entityGroup)) {
          canonicalContactId=`master-contact-${(await sha256(`${entityGroup}|${normalizedName}`)).slice(0,32)}`;
          await env.DB.prepare("INSERT OR IGNORE INTO contact_entities (id,display_name,entity_group,identity_status,notes,active) VALUES (?,?,?,'واردشده از فایل مادر','ایجاد کنترل‌شده از دفتر جامع؛ هویت قبل از پرداخت بازبینی شود',1)").bind(canonicalContactId,displayName,entityGroup).run();
          matchStatus="ایجاد طرف حساب از نام و گروه یکتا";
        } else if (candidates.length>1) matchStatus="تعارض چند طرف حساب هم‌نام";
        const registryId=`master-party:${batchId}:${sourceHash.slice(0,18)}:${(await sha256(`${normalizedName}|${entityGroup}`)).slice(0,12)}`;
        await env.DB.prepare(`INSERT INTO master_party_registry (id,batch_id,source_hash,source_sheet,source_row_number,normalized_name,display_name,entity_group,relation_role,confidence,canonical_contact_id,match_status,payload_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(batch_id,source_hash,normalized_name,entity_group) DO UPDATE SET display_name=excluded.display_name,relation_role=excluded.relation_role,confidence=excluded.confidence,canonical_contact_id=excluded.canonical_contact_id,match_status=excluded.match_status,payload_json=excluded.payload_json,updated_at=CURRENT_TIMESTAMP`).bind(registryId,batchId,sourceHash,sourceSheet,sourceRowNumber,normalizedName,displayName,entityGroup,relationRole,confidence,canonicalContactId,matchStatus,String(source.payload_json)).run();
        processed++;
      }
      return Response.json({ok:true,processed});
    }
    if (kind === "bankIdentifiers") {
      let processed=0;
      for (const item of items) {
        const sourceHash=cleanText(item?.sourceHash,64).toLowerCase(); const sourceSheet=cleanText(item?.sheetName,160); const sourceRowNumber=Number(item?.rowNumber); const identifierType=cleanText(item?.identifierType,60)||"شناسه بانکی"; const identifierValue=cleanText(item?.identifierValue,220); const normalizedIdentifier=normalizeBankIdentifier(identifierValue); const ownerName=cleanText(item?.ownerName,240)||null;
        if (!/^[a-f0-9]{64}$/.test(sourceHash) || !sourceSheet || !Number.isInteger(sourceRowNumber) || sourceRowNumber<1 || normalizedIdentifier.length<5) return jsonError("یکی از شناسه‌های بانکی فایل مادر معتبر نیست",400);
        const source=await env.DB.prepare("SELECT payload_json FROM master_import_rows WHERE batch_id=? AND sheet_name=? AND row_number=? AND source_hash=?").bind(batchId,sourceSheet,sourceRowNumber,sourceHash).first();
        if (!source) return jsonError("منبع یکی از حساب‌ها/شباها در فایل مادر پیدا نشد",409);
        const directoryId=`bank-directory:${batchId}:${sourceHash.slice(0,20)}:${(await sha256(normalizedIdentifier)).slice(0,10)}`;
        await env.DB.prepare(`INSERT INTO bank_identifier_directory (id,batch_id,source_hash,source_sheet,source_row_number,identifier_type,identifier_value,normalized_identifier,bank_name,owner_name,owner_status,account_role,confidence,source_label,notes)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(batch_id,source_hash,normalized_identifier,owner_name) DO UPDATE SET identifier_type=excluded.identifier_type,identifier_value=excluded.identifier_value,bank_name=excluded.bank_name,owner_status=excluded.owner_status,account_role=excluded.account_role,confidence=excluded.confidence,source_label=excluded.source_label,notes=excluded.notes`).bind(directoryId,batchId,sourceHash,sourceSheet,sourceRowNumber,identifierType,identifierValue,normalizedIdentifier,cleanText(item?.bankName,120)||null,ownerName,cleanText(item?.ownerStatus,100)||"نیازمند بررسی",cleanText(item?.accountRole,160)||null,cleanText(item?.confidence,100)||"نیازمند بررسی",cleanText(item?.sourceLabel,240)||sourceSheet,cleanText(item?.notes,1200)||null).run();
        processed++;
      }
      return Response.json({ok:true,processed});
    }
    if (kind === "booklet") {
      let processed=0;
      for (const item of items) {
        const sourceHash=cleanText(item?.sourceHash,64).toLowerCase(); const sourceSheet=cleanText(item?.sheetName,160); const sourceRowNumber=Number(item?.rowNumber); const sectionType=cleanText(item?.sectionType,100); const title=cleanText(item?.title,300); const content=cleanText(item?.content,5000);
        if (!/^[a-f0-9]{64}$/.test(sourceHash) || !sourceSheet || !Number.isInteger(sourceRowNumber) || sourceRowNumber<1 || !sectionType || !title || !content) return jsonError("یکی از بخش‌های کتابچه دستیار معتبر نیست",400);
        if (!await env.DB.prepare("SELECT 1 FROM master_import_rows WHERE batch_id=? AND sheet_name=? AND row_number=? AND source_hash=?").bind(batchId,sourceSheet,sourceRowNumber,sourceHash).first()) return jsonError("منبع یکی از قواعد کتابچه در فایل مادر پیدا نشد",409);
        const bookletId=`voice-book:${batchId}:${sourceHash.slice(0,24)}:${(await sha256(sectionType)).slice(0,8)}`;
        await env.DB.prepare("INSERT INTO voice_assistant_booklet (id,batch_id,source_hash,source_sheet,source_row_number,section_type,title,content,confidence) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(batch_id,source_hash,section_type) DO UPDATE SET title=excluded.title,content=excluded.content,confidence=excluded.confidence").bind(bookletId,batchId,sourceHash,sourceSheet,sourceRowNumber,sectionType,title,content,cleanText(item?.confidence,100)||"قاعده منبع").run();
        processed++;
      }
      return Response.json({ok:true,processed});
    }
    const peopleRows=(await env.DB.prepare("SELECT id FROM people").all()).results; const availablePeople=new Set(peopleRows.map((row)=>String(row.id))); let processed=0;
    const allowedEventSheets=new Set(["02_MASTER_LEDGER","03_DOCUMENTS","04_DAILY_OPERATIONS","05_INVENTORY","06_PAYMENTS_BAL","09_OPEN_ISSUES","14_VEHICLE_DEALS","16_BANK_DEAL_MATCHING","17_BARTER_SETTLEMENTS","18_VEHICLE_COSTS","26_BANK_TRANSACTIONS_RAW","29_BANK_RECONCILIATION","30_CONTRACT_PAYMENT_SCHEDULE","31_SETTLEMENT_GROUPS","34_HAMIVANDI_ALL_PAYMENTS","36_HAMIVANDI_REFUNDS","38_HAMIVANDI_VEHICLE_ALLOCATION","C11_ENGINEER_FORM_LOG","C11_THIRD_PARTY_EVENTS","C11_AKBAR_PAYMENTS","C11_CHECK_REGISTER","C12_REZA207_PAY","C12_253_FARAMARZ"]);
    for (const item of items) {
      const sourceHash=cleanText(item?.sourceHash,64).toLowerCase(); const sourceSheet=cleanText(item?.sheetName,160)||"02_MASTER_LEDGER"; const rowNumber=Number(item?.rowNumber); const description=cleanText(item?.description,4000); const eventType=cleanText(item?.eventType,160)||"رویداد فایل مادر"; const sourceRecordId=cleanText(item?.sourceRecordId,100)||null; const occurredOn=cleanText(item?.occurredOn,40)||null; const masterVehicleId=cleanText(item?.masterVehicleId,80)||null; const amountRial=Number.isSafeInteger(Number(item?.amountRial))&&Number(item.amountRial)>=0?Number(item.amountRial):null;
      if (!allowedEventSheets.has(sourceSheet) || !/^[a-f0-9]{64}$/.test(sourceHash) || !Number.isInteger(rowNumber) || rowNumber<1 || !description) return jsonError("یکی از رویدادهای پیوستگی معتبر نیست",400);
      const source=await env.DB.prepare("SELECT payload_json FROM master_import_rows WHERE batch_id=? AND sheet_name=? AND row_number=? AND source_hash=?").bind(batchId,sourceSheet,rowNumber,sourceHash).first();
      if (!source) return jsonError("منبع یکی از رویدادها در دفتر مادر پیدا نشد",409);
      const registry=masterVehicleId?await env.DB.prepare("SELECT canonical_vehicle_id FROM master_vehicle_registry WHERE batch_id=? AND master_vehicle_id=?").bind(batchId,masterVehicleId).first():null;
      const eventId=`master-event:${batchId}:${sourceHash.slice(0,24)}`; const recordState=masterRowState(source.payload_json);
      await env.DB.prepare("INSERT INTO master_operational_events (id,batch_id,source_hash,source_sheet,source_row_number,source_record_id,occurred_on,event_type,description,amount_rial,record_state,master_vehicle_id,canonical_vehicle_id,payload_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(batch_id,source_hash) DO UPDATE SET source_sheet=excluded.source_sheet,source_row_number=excluded.source_row_number,source_record_id=excluded.source_record_id,occurred_on=excluded.occurred_on,event_type=excluded.event_type,description=excluded.description,amount_rial=excluded.amount_rial,record_state=excluded.record_state,master_vehicle_id=excluded.master_vehicle_id,canonical_vehicle_id=excluded.canonical_vehicle_id,payload_json=excluded.payload_json,updated_at=CURRENT_TIMESTAMP").bind(eventId,batchId,sourceHash,sourceSheet,rowNumber,sourceRecordId,occurredOn,eventType,description,amountRial,recordState,masterVehicleId,registry?.canonical_vehicle_id||null,String(source.payload_json)).run();
      for (const person of (Array.isArray(item?.people)?item.people:[])) { const personId=cleanText(person?.personId,30); if (!availablePeople.has(personId) || !FULL_NAMES[personId]) return jsonError("شخص پیوندشده در سامانه معتبر نیست",400); await env.DB.prepare("INSERT INTO master_event_people (event_id,person_id,person_name,relation_role,match_state) VALUES (?,?,?,?,?) ON CONFLICT(event_id,person_id,relation_role) DO UPDATE SET person_name=excluded.person_name,match_state=excluded.match_state").bind(eventId,personId,FULL_NAMES[personId],"مجری/پیگیری","قطعی از عبارت انجام‌دهنده/پیگیری").run(); }
      for (const part of (Array.isArray(item?.parts)?item.parts:[]).slice(0,10)) { const itemName=cleanText(part?.itemName,300); const movementType=cleanText(part?.movementType,40); const quantity=Number(part?.quantity); const unit=cleanText(part?.unit,30)||null; if (!itemName || !["مصرف","تحویل","ورود"].includes(movementType)) return jsonError("پیوند قطعه معتبر نیست",400); await env.DB.prepare("INSERT INTO master_event_parts (event_id,item_name,quantity,unit,movement_type,match_state) VALUES (?,?,?,?,?,'قطعی از شرح منبع') ON CONFLICT(event_id,item_name,movement_type) DO UPDATE SET quantity=excluded.quantity,unit=excluded.unit").bind(eventId,itemName,Number.isFinite(quantity)&&quantity>0?quantity:null,unit,movementType).run(); }
      processed++;
    }
    return Response.json({ok:true,processed});
  }
  if (url.pathname === "/api/master-data/import/relationships/finalize" && request.method === "POST") {
    if (!managerImport) return jsonError("تکمیل پیوستگی فایل مادر فقط برای مدیران مجاز است",403);
    const body=await request.json().catch(() => ({})); const batchId=cleanText(body?.batchId,80); const expected=body?.expected||{};
    const counts=await env.DB.prepare("SELECT (SELECT COUNT(*) FROM master_vehicle_registry WHERE batch_id=?) AS vehicles,(SELECT COUNT(*) FROM master_operational_events WHERE batch_id=?) AS events,(SELECT COUNT(*) FROM master_event_people p JOIN master_operational_events e ON e.id=p.event_id WHERE e.batch_id=?) AS people,(SELECT COUNT(*) FROM master_event_parts p JOIN master_operational_events e ON e.id=p.event_id WHERE e.batch_id=?) AS parts,(SELECT COUNT(*) FROM master_party_registry WHERE batch_id=?) AS parties,(SELECT COUNT(*) FROM bank_identifier_directory WHERE batch_id=?) AS bankIdentifiers,(SELECT COUNT(*) FROM voice_assistant_booklet WHERE batch_id=?) AS booklet").bind(batchId,batchId,batchId,batchId,batchId,batchId,batchId).first();
    for (const key of ["vehicles","events","people","parts","parties","bankIdentifiers","booklet"]) if (Number(counts?.[key])!==Number(expected?.[key])) return jsonError(`کنترل پیوستگی ${key} ناموفق است`,409);
    const sample=await env.DB.prepare("SELECT r.canonical_vehicle_id,(SELECT COUNT(*) FROM master_operational_events e WHERE e.batch_id=r.batch_id AND e.master_vehicle_id=r.master_vehicle_id) AS events,(SELECT COUNT(*) FROM master_event_parts p JOIN master_operational_events e ON e.id=p.event_id WHERE e.batch_id=r.batch_id AND e.master_vehicle_id=r.master_vehicle_id) AS parts FROM master_vehicle_registry r WHERE r.batch_id=? AND r.master_vehicle_id='VEH-31666'").bind(batchId).first();
    if (sample && (!sample.canonical_vehicle_id || Number(sample.events)<1 || Number(sample.parts)<1)) return jsonError("کنترل نمونه خودروی 31666 و مصرف قطعات آن ناموفق است",409);
    await env.DB.batch([
      env.DB.prepare(`INSERT OR IGNORE INTO master_review_cases (id,batch_id,source_hash,source_entity_type,source_entity_id,category,subject,summary,priority)
        SELECT 'review:vehicle:'||batch_id||':'||substr(source_hash,1,20),batch_id,source_hash,'vehicle_registry',master_vehicle_id,'هویت خودرو',name||' · '||COALESCE(plate,'بدون پلاک'),COALESCE(match_reason,'تطبیق خودرو نیازمند تصمیم است'),'مهم'
        FROM master_vehicle_registry WHERE batch_id=? AND match_status NOT IN ('تطبیق قطعی پلاک','تطبیق قطعی شناسه','ایجاد از پلاک کامل')`).bind(batchId),
      env.DB.prepare(`INSERT OR IGNORE INTO master_review_cases (id,batch_id,source_hash,source_entity_type,source_entity_id,category,subject,summary,priority)
        SELECT 'review:event:'||batch_id||':'||substr(source_hash,1,20),batch_id,source_hash,'event',id,
          CASE WHEN amount_rial IS NOT NULL OR event_type LIKE '%پرداخت%' OR event_type LIKE '%خرید%' OR event_type LIKE '%فروش%' THEN 'مالی/بانکی'
               WHEN event_type LIKE '%قطعه%' OR event_type LIKE '%انبار%' OR description LIKE '%مصرف%' THEN 'قطعه/انبار'
               WHEN canonical_vehicle_id IS NULL AND master_vehicle_id IS NOT NULL THEN 'هویت خودرو'
               ELSE 'رویداد عملیاتی' END,
          COALESCE(source_record_id,event_type),description,
          CASE WHEN canonical_vehicle_id IS NULL AND master_vehicle_id IS NOT NULL THEN 'مهم' WHEN amount_rial IS NOT NULL THEN 'مهم' ELSE 'عادی' END
        FROM master_operational_events WHERE batch_id=? AND (record_state='نیازمند بازبینی' OR amount_rial IS NOT NULL OR (master_vehicle_id IS NOT NULL AND canonical_vehicle_id IS NULL))`).bind(batchId),
      env.DB.prepare(`INSERT OR IGNORE INTO master_review_cases (id,batch_id,source_hash,source_entity_type,source_entity_id,category,subject,summary,priority)
        SELECT 'review:duplicate:'||batch_id||':'||substr(source_hash,1,20),batch_id,source_hash,'event',id,'تکرار/همپوشانی',COALESCE(source_record_id,event_type),description,'مهم'
        FROM master_operational_events WHERE batch_id=? AND (payload_json LIKE '%ریسک دوباره‌شماری%' OR payload_json LIKE '%تکرار%')`).bind(batchId),
      env.DB.prepare(`INSERT OR IGNORE INTO master_review_cases (id,batch_id,source_hash,source_entity_type,source_entity_id,category,subject,summary,priority)
        SELECT 'review:party:'||batch_id||':'||substr(source_hash,1,20),batch_id,source_hash,'party_registry',id,'هویت شخص/تأمین‌کننده',display_name,match_status,'عادی'
        FROM master_party_registry WHERE batch_id=? AND canonical_contact_id IS NULL`).bind(batchId),
      env.DB.prepare(`INSERT OR IGNORE INTO master_review_cases (id,batch_id,source_hash,source_entity_type,source_entity_id,category,subject,summary,priority)
        SELECT 'review:bank-owner:'||d.batch_id||':'||substr(d.source_hash,1,20),d.batch_id,d.source_hash,'bank_identifier',d.id,'مالک حساب/شبا',d.identifier_value,'برای این شناسه بیش از یک نام مالک در دفترچه وجود دارد؛ اتصال خودکار متوقف شد','مهم'
        FROM bank_identifier_directory d JOIN (
          SELECT batch_id,normalized_identifier FROM bank_identifier_directory WHERE batch_id=? GROUP BY batch_id,normalized_identifier HAVING COUNT(DISTINCT COALESCE(owner_name,''))>1
        ) c ON c.batch_id=d.batch_id AND c.normalized_identifier=d.normalized_identifier`).bind(batchId),
    ]);
    const [vehicleLexicon,partyLexicon,partLexicon]=await Promise.all([
      env.DB.prepare("SELECT source_hash,master_vehicle_id,vehicle_file_id,name,plate,canonical_vehicle_id,match_status FROM master_vehicle_registry WHERE batch_id=?").bind(batchId).all(),
      env.DB.prepare("SELECT source_hash,display_name,entity_group,canonical_contact_id,confidence FROM master_party_registry WHERE batch_id=?").bind(batchId).all(),
      env.DB.prepare("SELECT DISTINCT e.source_hash,p.item_name,p.match_state FROM master_event_parts p JOIN master_operational_events e ON e.id=p.event_id WHERE e.batch_id=?").bind(batchId).all(),
    ]);
    const phrases=[];
    for (const row of vehicleLexicon.results) for (const phrase of [row.master_vehicle_id,row.vehicle_file_id,row.name,row.plate]) if (normalizeIdentity(phrase).length>=2) phrases.push({display:String(phrase),type:"vehicle",entityId:row.canonical_vehicle_id||null,confidence:row.match_status,sourceHash:row.source_hash});
    for (const row of partyLexicon.results) if (normalizeIdentity(row.display_name).length>=2) phrases.push({display:String(row.display_name),type:["تأمین‌کننده قطعات و خدمات","پیمانکار فنی","فروشنده خودرو"].includes(String(row.entity_group))?"supplier":"person",entityId:row.canonical_contact_id||null,confidence:row.confidence,sourceHash:row.source_hash});
    for (const row of partLexicon.results) if (normalizeIdentity(row.item_name).length>=2) phrases.push({display:String(row.item_name),type:"part",entityId:null,confidence:row.match_state,sourceHash:row.source_hash});
    const uniquePhrases=[...new Map(phrases.map((item)=>[`${normalizeIdentity(item.display)}|${item.type}|${item.entityId||""}`,item])).values()];
    const lexiconStatements=[];
    for (const item of uniquePhrases) {
      const normalized=normalizeIdentity(item.display); const lexiconId=`voice-lex:${batchId}:${(await sha256(`${normalized}|${item.type}|${item.entityId||""}`)).slice(0,32)}`;
      lexiconStatements.push(env.DB.prepare("INSERT OR IGNORE INTO voice_master_lexicon (id,batch_id,phrase_normalized,phrase_display,entity_type,entity_id,confidence,source_hash) VALUES (?,?,?,?,?,?,?,?)").bind(lexiconId,batchId,normalized,cleanText(item.display,300),item.type,item.entityId,cleanText(item.confidence,100)||"منبع فایل مادر",item.sourceHash));
    }
    for (let offset=0;offset<lexiconStatements.length;offset+=50) await env.DB.batch(lexiconStatements.slice(offset,offset+50));
    const lexiconCount=Number((await env.DB.prepare("SELECT COUNT(*) AS count FROM voice_master_lexicon WHERE batch_id=?").bind(batchId).first())?.count||0);
    if (!lexiconCount) return jsonError("ساخت واژه‌نامه دستیار صوتی از فایل مادر ناموفق است",409);
    await env.DB.prepare(`INSERT INTO master_row_dispositions (batch_id,source_hash,source_sheet,source_row_number,domain,record_state,disposition,relationship_count,explanation)
      SELECT r.batch_id,r.source_hash,r.sheet_name,r.row_number,
        CASE
          WHEN r.sheet_name LIKE '%BANK%' OR r.sheet_name IN ('06_PAYMENTS_BAL','28_INTERNAL_TRANSFERS','29_BANK_RECONCILIATION','34_HAMIVANDI_ALL_PAYMENTS','36_HAMIVANDI_REFUNDS','C11_AKBAR_PAYMENTS','C12_REZA207_PAY') THEN 'بانک و تسویه'
          WHEN r.sheet_name LIKE '%VEHICLE%' OR r.sheet_name IN ('07_VEHICLES','14_VEHICLE_DEALS','18_VEHICLE_COSTS','19_VEHICLE_PROFIT_LOSS','C11_VEHICLE_EXPIRY_CONTROL') THEN 'خودرو'
          WHEN r.sheet_name IN ('05_INVENTORY') THEN 'قطعه و انبار'
          WHEN r.sheet_name LIKE '%PARTIES%' OR r.sheet_name IN ('08_PARTIES','15_DEAL_PARTIES','20_PARTY_BALANCES','39_HAMIVANDI_PARTY_BALANCES') THEN 'اشخاص و تأمین‌کنندگان'
          WHEN r.sheet_name LIKE '%RULE%' OR r.sheet_name LIKE 'README%' OR r.sheet_name IN ('00_README','01_CONTROL','10_RULES','11_SOURCE_CONTROLS','32_CHAT_DECISIONS') THEN 'قاعده و کنترل'
          WHEN r.sheet_name LIKE '%FOLLOWUP%' OR r.sheet_name LIKE '%OPEN%' OR r.sheet_name LIKE '%DELTA%' THEN 'موارد باز'
          ELSE 'عملیات و اسناد' END,
        r.record_state,
        CASE
          WHEN EXISTS (SELECT 1 FROM master_relationship_edges_v20 e WHERE e.batch_id=r.batch_id AND e.source_hash=r.source_hash) THEN 'مرتبط/قابل استفاده'
          WHEN r.sheet_name LIKE '%RULE%' OR r.sheet_name LIKE 'README%' OR r.sheet_name IN ('00_README','01_CONTROL','10_RULES','11_SOURCE_CONTROLS','12_SOURCE_INDEX','14_CHAT7_CONTROL','21_VAT_CONTROL','22_TAX_CONTROL','25_CHAT8_CONTROL','32_CHAT_DECISIONS') THEN 'کنترل/کتابچه'
          WHEN r.record_state='نیازمند بازبینی' OR r.sheet_name LIKE '%FOLLOWUP%' OR r.sheet_name LIKE '%OPEN%' OR r.sheet_name LIKE '%DELTA%' THEN 'صف بازبینی'
          ELSE 'آرشیو ساختاریافته' END,
        (SELECT COUNT(*) FROM master_relationship_edges_v20 e WHERE e.batch_id=r.batch_id AND e.source_hash=r.source_hash),
        CASE
          WHEN EXISTS (SELECT 1 FROM master_relationship_edges_v20 e WHERE e.batch_id=r.batch_id AND e.source_hash=r.source_hash) THEN 'حداقل یک اتصال قابل رهگیری به خودرو، فرد، قطعه، طرف حساب یا شناسه بانکی دارد'
          WHEN r.record_state='نیازمند بازبینی' THEN 'منبع حفظ شده و برای تصمیم انسانی در صف بازبینی است؛ وارد حساب قطعی نمی‌شود'
          ELSE 'ردیف ساختاریافته و قابل جست‌وجو حفظ شده و در جمع قطعی خودکار وارد نمی‌شود' END
      FROM master_import_rows r WHERE r.batch_id=?
      ON CONFLICT(batch_id,source_hash) DO UPDATE SET domain=excluded.domain,record_state=excluded.record_state,disposition=excluded.disposition,relationship_count=excluded.relationship_count,explanation=excluded.explanation`).bind(batchId).run();
    await env.DB.prepare(`INSERT OR IGNORE INTO master_review_cases (id,batch_id,source_hash,source_entity_type,source_entity_id,category,subject,summary,priority)
      SELECT 'review:row:'||d.batch_id||':'||substr(d.source_hash,1,24),d.batch_id,d.source_hash,'master_row',d.source_sheet||':'||d.source_row_number,'ردیف مبهم مادر',d.source_sheet||' · ردیف '||d.source_row_number,d.explanation,'عادی'
      FROM master_row_dispositions d WHERE d.batch_id=? AND d.disposition='صف بازبینی'`).bind(batchId).run();
    const dispositionCount=Number((await env.DB.prepare("SELECT COUNT(*) AS count FROM master_row_dispositions WHERE batch_id=?").bind(batchId).first())?.count||0);
    const importedRowCount=Number((await env.DB.prepare("SELECT COUNT(*) AS count FROM master_import_rows WHERE batch_id=?").bind(batchId).first())?.count||0);
    if (!importedRowCount || dispositionCount!==importedRowCount) return jsonError("طبقه‌بندی همه ردیف‌های فایل مادر کامل نیست",409);
    const batch=await env.DB.prepare("SELECT rules_json FROM master_import_batches WHERE id=?").bind(batchId).first(); let rules={};try{rules=JSON.parse(String(batch?.rules_json||"{}"))}catch{} rules.relationship_projection={completed:true,...Object.fromEntries(["vehicles","events","people","parts","parties","bankIdentifiers","booklet"].map((key)=>[key,Number(counts[key])])),lexicon:lexiconCount};
    rules.relationship_projection.dispositions=dispositionCount;
    await env.DB.prepare("UPDATE master_import_batches SET rules_json=? WHERE id=?").bind(JSON.stringify(rules),batchId).run();
    return Response.json({ok:true,counts:{...counts,lexicon:lexiconCount},sample31666:sample||null});
  }
  if (url.pathname === "/api/master-data/import/finalize" && request.method === "POST") {
    if (!managerImport) return jsonError("تکمیل ورود فایل مادر فقط برای مدیران مجاز است", 403);
    const body = await request.json().catch(() => ({})); const batchId=cleanText(body?.batchId,80);
    const batch=await env.DB.prepare("SELECT source_object_key,curated_row_count FROM master_import_batches WHERE id=?").bind(batchId).first();
    if (!batch?.source_object_key || !(await env.BUCKET.head(String(batch.source_object_key)))) return jsonError("فایل مادر هنوز در فضای خصوصی ثبت نشده است",409);
    const fullBatch=await env.DB.prepare("SELECT rules_json FROM master_import_batches WHERE id=?").bind(batchId).first(); let importRules={};try{importRules=JSON.parse(String(fullBatch?.rules_json||"{}"))}catch{}
    if (!importRules?.curated_object_key || !(await env.BUCKET.head(String(importRules.curated_object_key)))) return jsonError("آرشیو JSONL استخراج‌شده هنوز در فضای خصوصی ثبت نشده است",409);
    if (!importRules?.relationship_projection?.completed) return jsonError("پیوستگی خودرو، فرد، قطعه، تأمین‌کننده، بانک و کتابچه دستیار هنوز کنترل نهایی نشده است",409);
    const counts=await env.DB.prepare("SELECT COUNT(*) AS row_count,COUNT(DISTINCT source_hash) AS hash_count,COUNT(DISTINCT sheet_name) AS sheet_count FROM master_import_rows WHERE batch_id=?").bind(batchId).first();
    if (Number(counts?.row_count)!==Number(batch.curated_row_count) || Number(counts?.hash_count)!==Number(batch.curated_row_count)) return jsonError(`ورود ناقص است: ${Number(counts?.row_count||0)} از ${Number(batch.curated_row_count)} ردیف`,409);
    const curatedSheets=Number((await env.DB.prepare("SELECT COUNT(*) AS count FROM master_import_sheet_stats WHERE batch_id=? AND classification='curated_index'").bind(batchId).first())?.count||0);
    if (Number(counts?.sheet_count)!==curatedSheets) return jsonError(`پوشش شیت‌ها ناقص است: ${Number(counts?.sheet_count||0)} از ${curatedSheets} شیت ساختاریافته`,409);
    await env.DB.batch([env.DB.prepare("UPDATE master_import_batches SET status='واردشده و آماده بازبینی',completed_at=CURRENT_TIMESTAMP WHERE id=?").bind(batchId),env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName,"تکمیل ورود کنترل‌شده فایل مادر","master_import",batchId,JSON.stringify({ rowCount:Number(counts.row_count), sourceStored:true }))]);
    return Response.json({ ok:true, imported:Number(counts.row_count), status:"واردشده و آماده بازبینی" });
  }
  if (url.pathname === "/api/master-data/import/evidence" && request.method === "GET") {
    if (!managerImport) return jsonError("گواه ورود فایل مادر فقط برای مدیران مجاز است",403);
    const batchId=cleanText(url.searchParams.get("batchId"),80);
    const batch=await env.DB.prepare("SELECT id,source_name,source_sha256,source_object_key,status,curated_row_count,raw_sheet_count,curated_sheet_count,rules_json,created_at,completed_at FROM master_import_batches WHERE id=?").bind(batchId).first();
    if (!batch) return jsonError("بسته ورود پیدا نشد",404);
    let rules={};try{rules=JSON.parse(String(batch.rules_json||"{}"))}catch{}
    const counts=await env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM master_import_rows WHERE batch_id=?) AS rows,
      (SELECT COUNT(DISTINCT source_hash) FROM master_import_rows WHERE batch_id=?) AS unique_hashes,
      (SELECT COUNT(DISTINCT sheet_name) FROM master_import_rows WHERE batch_id=?) AS indexed_sheets,
      (SELECT COUNT(*) FROM master_vehicle_registry WHERE batch_id=?) AS vehicles,
      (SELECT COUNT(*) FROM master_operational_events WHERE batch_id=?) AS events,
      (SELECT COUNT(*) FROM master_event_people p JOIN master_operational_events e ON e.id=p.event_id WHERE e.batch_id=?) AS people,
      (SELECT COUNT(*) FROM master_event_parts p JOIN master_operational_events e ON e.id=p.event_id WHERE e.batch_id=?) AS parts,
      (SELECT COUNT(*) FROM master_party_registry WHERE batch_id=?) AS parties,
      (SELECT COUNT(*) FROM master_party_registry WHERE batch_id=? AND entity_group IN ('تأمین‌کننده قطعات و خدمات','پیمانکار فنی','فروشنده خودرو')) AS suppliers,
      (SELECT COUNT(*) FROM bank_identifier_directory WHERE batch_id=?) AS bank_identifiers,
      (SELECT COUNT(*) FROM voice_assistant_booklet WHERE batch_id=?) AS booklet,
      (SELECT COUNT(*) FROM voice_master_lexicon WHERE batch_id=?) AS lexicon,
      (SELECT COUNT(*) FROM master_row_dispositions WHERE batch_id=?) AS dispositions,
      (SELECT COUNT(*) FROM master_row_dispositions WHERE batch_id=? AND disposition='صف بازبینی') AS review_queue,
      (SELECT COUNT(*) FROM master_review_cases WHERE batch_id=? AND status='باز') AS open_reviews`).bind(batchId,batchId,batchId,batchId,batchId,batchId,batchId,batchId,batchId,batchId,batchId,batchId,batchId,batchId,batchId).first();
    const sample31666=await env.DB.prepare("SELECT r.master_vehicle_id,r.canonical_vehicle_id,r.match_status,(SELECT COUNT(*) FROM master_operational_events e WHERE e.batch_id=r.batch_id AND e.master_vehicle_id=r.master_vehicle_id) AS events,(SELECT COUNT(*) FROM master_event_parts p JOIN master_operational_events e ON e.id=p.event_id WHERE e.batch_id=r.batch_id AND e.master_vehicle_id=r.master_vehicle_id) AS parts FROM master_vehicle_registry r WHERE r.batch_id=? AND r.master_vehicle_id='VEH-31666'").bind(batchId).first();
    const sourceStored=Boolean(batch.source_object_key && await env.BUCKET.head(String(batch.source_object_key)));
    const curatedStored=Boolean(rules.curated_object_key && await env.BUCKET.head(String(rules.curated_object_key)));
    const gatePassed=batch.status==='واردشده و آماده بازبینی' && sourceStored && curatedStored && Number(counts.rows)===Number(batch.curated_row_count) && Number(counts.unique_hashes)===Number(batch.curated_row_count) && Number(counts.indexed_sheets)===Number(batch.curated_sheet_count) && Number(counts.dispositions)===Number(batch.curated_row_count) && Number(counts.events)>0 && Number(counts.parties)>0 && Number(counts.bank_identifiers)>0 && Number(counts.booklet)>0 && Number(counts.lexicon)>0 && Number(sample31666?.events)>0 && Number(sample31666?.parts)>0;
    return Response.json({gatePassed,batch:{id:batch.id,sourceName:batch.source_name,sourceSha256:batch.source_sha256,status:batch.status,expectedRows:Number(batch.curated_row_count),rawSheets:Number(batch.raw_sheet_count),curatedSheets:Number(batch.curated_sheet_count),createdAt:batch.created_at,completedAt:batch.completed_at},storage:{sourceStored,curatedStored,sourceObjectKey:batch.source_object_key,curatedObjectKey:rules.curated_object_key||null,curatedSha256:rules.curated_jsonl_sha256||null,curatedSizeBytes:Number(rules.curated_size_bytes||0)},counts,sample31666},{headers:{"cache-control":"private, no-store"}});
  }
  if (request.method !== "GET") return jsonError("روش درخواست آرشیو مادر مجاز نیست", 405);
  if (url.pathname === "/api/master-data/bootstrap") {
    const batch = await env.DB.prepare("SELECT id,source_name,source_sha256,status,curated_row_count,raw_sheet_count,curated_sheet_count,created_at,completed_at FROM master_import_batches ORDER BY created_at DESC LIMIT 1").first();
    if (!batch) return Response.json({ batch:null, sheets:[] });
    const sheets = await env.DB.prepare("SELECT sheet_name,classification,row_count FROM master_import_sheet_stats WHERE batch_id=? ORDER BY classification,sheet_name").bind(batch.id).all();
    return Response.json({ batch, sheets:sheets.results }, { headers:{ "cache-control":"no-store" } });
  }
  if (url.pathname === "/api/master-data/rows") {
    const batch = await env.DB.prepare("SELECT id FROM master_import_batches ORDER BY created_at DESC LIMIT 1").first();
    if (!batch) return Response.json({ rows:[] });
    const sheet = cleanText(url.searchParams.get("sheet"), 160);
    const requestedState = cleanText(url.searchParams.get("state"), 40);
    const query = cleanText(url.searchParams.get("q"), 240);
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 80)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const conditions = ["batch_id=?"];
    const args = [batch.id];
    if (sheet) { conditions.push("sheet_name=?"); args.push(sheet); }
    if (requestedState) { conditions.push("record_state=?"); args.push(requestedState); }
    if (query) { conditions.push("payload_json LIKE ? ESCAPE '\\\\'"); args.push(`%${query.replace(/[\\%_]/g, "\\$&")}%`); }
    args.push(limit, offset);
    const rows = await env.DB.prepare(`SELECT sheet_name,row_number,source_hash,record_state,payload_json FROM master_import_rows WHERE ${conditions.join(" AND ")} ORDER BY sheet_name,row_number LIMIT ? OFFSET ?`).bind(...args).all();
    return Response.json({ rows:rows.results.map((row) => { let payload={}; try { payload=JSON.parse(String(row.payload_json || "{}")); } catch {} return { ...row, payload, payload_json:undefined, record_state:row.record_state || masterRowState(row.payload_json) }; }) }, { headers:{ "cache-control":"no-store" } });
  }
  if (url.pathname.startsWith("/api/master-data/source/")) {
    const batchId = decodeURIComponent(url.pathname.slice("/api/master-data/source/".length));
    const batch = await env.DB.prepare("SELECT source_name,source_object_key FROM master_import_batches WHERE id=?").bind(batchId).first();
    if (!batch?.source_object_key) return jsonError("فایل مادر برای این نسخه در دسترس نیست", 404);
    const object = await env.BUCKET.get(String(batch.source_object_key));
    if (!object) return jsonError("فایل مادر در فضای خصوصی پیدا نشد", 404);
    const headers = new Headers(); object.writeHttpMetadata(headers); headers.set("content-type","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); headers.set("content-disposition",`attachment; filename*=UTF-8''${encodeURIComponent(String(batch.source_name))}`); headers.set("cache-control","private, no-store"); return new Response(object.body,{headers});
  }
  return jsonError("مسیر آرشیو مادر پیدا نشد", 404);
}

async function handleMasterReview(request, env, profile) {
  const url=new URL(request.url);
  if (!url.pathname.startsWith("/api/master-review/")) return null;
  if (!profile.canFinance) return jsonError("مرکز بازبینی فقط برای مدیریت و نقش مالی مجاز است",403);
  if (url.pathname==="/api/master-review/bootstrap" && request.method==="GET") {
    const [counts,vehicles,people,items]=await Promise.all([
      env.DB.prepare("SELECT status,category,COUNT(*) AS count FROM master_review_cases GROUP BY status,category ORDER BY status,category").all(),
      env.DB.prepare("SELECT id,name,plate,status FROM vehicles ORDER BY sold,name,plate LIMIT 1000").all(),
      env.DB.prepare("SELECT id,full_name,role FROM people WHERE active=1 ORDER BY full_name").all(),
      env.DB.prepare("SELECT id,name,unit,quantity FROM inventory_items ORDER BY name LIMIT 1000").all(),
    ]);
    return Response.json({counts:counts.results,vehicles:vehicles.results,people:people.results,items:items.results,canReviewAll:profile.isManager,financeOnly:profile.id==="zahra"},{headers:{"cache-control":"private, no-store"}});
  }
  if (url.pathname==="/api/master-review/cases" && request.method==="GET") {
    const category=cleanText(url.searchParams.get("category"),60); const status=cleanText(url.searchParams.get("status"),40); const query=cleanText(url.searchParams.get("q"),240); const assigned=cleanText(url.searchParams.get("assigned"),30); const limit=Math.min(100,Math.max(1,Number(url.searchParams.get("limit")||50))); const offset=Math.max(0,Number(url.searchParams.get("offset")||0));
    const where=["1=1"],args=[]; if(category){where.push("c.category=?");args.push(category)} if(status){where.push("c.status=?");args.push(status)} if(assigned){where.push("c.assigned_to=?");args.push(assigned)} if(query){where.push("(c.subject LIKE ? ESCAPE '\\\\' OR c.summary LIKE ? ESCAPE '\\\\' OR c.source_hash LIKE ?)");const safe=`%${query.replace(/[\\%_]/g,"\\$&")}%`;args.push(safe,safe,`%${query}%`)} args.push(limit,offset);
    const rows=await env.DB.prepare(`SELECT c.*,e.occurred_on,e.event_type,e.amount_rial,e.record_state,e.master_vehicle_id,e.canonical_vehicle_id,
      r.name AS registry_name,r.plate AS registry_plate,r.match_status,r.match_reason,p.full_name AS assigned_name
      FROM master_review_cases c
      LEFT JOIN master_operational_events e ON c.source_entity_type='event' AND e.id=c.source_entity_id
      LEFT JOIN master_vehicle_registry r ON c.source_entity_type='vehicle_registry' AND r.batch_id=c.batch_id AND r.master_vehicle_id=c.source_entity_id
      LEFT JOIN people p ON p.id=c.assigned_to
      WHERE ${where.join(" AND ")}
      ORDER BY CASE c.status WHEN 'باز' THEN 0 WHEN 'در حال بررسی' THEN 1 WHEN 'تأیید مدرک' THEN 2 WHEN 'حل‌شده' THEN 3 ELSE 4 END,CASE c.priority WHEN 'فوری' THEN 0 WHEN 'مهم' THEN 1 ELSE 2 END,c.updated_at DESC LIMIT ? OFFSET ?`).bind(...args).all();
    return Response.json({cases:rows.results.map((row)=>{let resolution={};try{resolution=JSON.parse(String(row.resolution_json||"{}"))}catch{}return{...row,resolution,resolution_json:undefined}})},{headers:{"cache-control":"private, no-store"}});
  }
  const match=url.pathname.match(/^\/api\/master-review\/cases\/([^/]+)$/);
  if (match && request.method==="GET") {
    const id=decodeURIComponent(match[1]); const item=await env.DB.prepare("SELECT * FROM master_review_cases WHERE id=?").bind(id).first(); if(!item)return jsonError("پرونده بازبینی پیدا نشد",404); const decisions=await env.DB.prepare("SELECT actor_name,action,note,after_json,created_at FROM master_review_decisions WHERE case_id=? ORDER BY created_at DESC").bind(id).all(); return Response.json({case:item,decisions:decisions.results},{headers:{"cache-control":"private, no-store"}});
  }
  if (match && request.method==="PATCH") {
    const id=decodeURIComponent(match[1]); const input=await request.json().catch(() => ({})); const action=cleanText(input?.action,40); const expectedVersion=Number(input?.version); const note=cleanText(input?.note,1200)||null;
    const before=await env.DB.prepare("SELECT * FROM master_review_cases WHERE id=?").bind(id).first(); if(!before)return jsonError("پرونده بازبینی پیدا نشد",404); if(!profile.isManager && !(profile.id==="zahra"&&before.category==="مالی/بانکی"))return jsonError("این دسته فقط توسط مدیر قابل تصمیم‌گیری است",403); if(!Number.isInteger(expectedVersion)||expectedVersion!==Number(before.version))return jsonError("این پرونده هم‌زمان تغییر کرده است؛ تازه‌سازی کنید",409);
    const claim=await env.DB.prepare("UPDATE master_review_cases SET status='در حال بررسی',version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?").bind(id,expectedVersion).run(); if(Number(claim?.meta?.changes??claim?.changes??0)!==1)return jsonError("این پرونده هم‌زمان تغییر کرده است؛ تازه‌سازی کنید",409);
    let finalStatus=String(before.status),resolution={};
    try {
      const ensureReviewEvent=async()=>{
        if(before.source_entity_type==="event")return String(before.source_entity_id);
        if(before.source_entity_type!=="master_row")throw new Error("این پرونده قابلیت ساخت اتصال عملیاتی ندارد");
        const source=await env.DB.prepare("SELECT sheet_name,row_number,payload_json,record_state FROM master_import_rows WHERE batch_id=? AND source_hash=?").bind(before.batch_id,before.source_hash).first();
        if(!source)throw new Error("ردیف منبع فایل مادر پیدا نشد");
        const eventId=`review-event:${before.batch_id}:${String(before.source_hash).slice(0,24)}`;
        await env.DB.prepare("INSERT OR IGNORE INTO master_operational_events (id,batch_id,source_hash,source_sheet,source_row_number,event_type,description,record_state,payload_json) VALUES (?,?,?,?,?,'رویداد ساخته‌شده از بازبینی',?,?,?)").bind(eventId,before.batch_id,before.source_hash,source.sheet_name,source.row_number,cleanText(`${before.subject} — ${before.summary}`,4000),source.record_state,String(source.payload_json)).run();
        return eventId;
      };
      if(action==="assign") { const target=cleanText(input?.assignedTo,30); if(!["pejman","mobin","zahra"].includes(target))throw new Error("مسئول بررسی معتبر نیست"); await env.DB.prepare("UPDATE master_review_cases SET assigned_to=? WHERE id=?").bind(target,id).run(); finalStatus="در حال بررسی";resolution={assignedTo:target}; }
      else if(action==="link_vehicle") { if(!profile.isManager)throw new Error("اتصال خودرو فقط توسط مدیر مجاز است"); const vehicleId=cleanText(input?.vehicleId,80); if(!await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first())throw new Error("خودروی انتخاب‌شده پیدا نشد"); if(["event","master_row"].includes(before.source_entity_type)){const eventId=await ensureReviewEvent();await env.DB.prepare("UPDATE master_operational_events SET canonical_vehicle_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(vehicleId,eventId).run();} else if(before.source_entity_type==="vehicle_registry"){await env.DB.batch([env.DB.prepare("UPDATE master_vehicle_registry SET canonical_vehicle_id=?,match_status='تأیید دستی مدیر',match_reason=?,updated_at=CURRENT_TIMESTAMP WHERE batch_id=? AND master_vehicle_id=?").bind(vehicleId,note||"اتصال دستی در مرکز بازبینی",before.batch_id,before.source_entity_id),env.DB.prepare("UPDATE master_operational_events SET canonical_vehicle_id=?,updated_at=CURRENT_TIMESTAMP WHERE batch_id=? AND master_vehicle_id=?").bind(vehicleId,before.batch_id,before.source_entity_id)])}else throw new Error("این پرونده قابلیت اتصال خودرو ندارد"); finalStatus="حل‌شده";resolution={vehicleId,meaning:"اتصال هویت؛ بدون قطعی‌سازی مبلغ"}; }
      else if(action==="link_person") { if(!profile.isManager||!["event","master_row"].includes(before.source_entity_type))throw new Error("اتصال مجری برای این پرونده مجاز نیست"); const personId=cleanText(input?.personId,30); if(!KNOWN_USERS.has(personId)||!await env.DB.prepare("SELECT id FROM people WHERE id=?").bind(personId).first())throw new Error("شخص انتخاب‌شده معتبر نیست"); const eventId=await ensureReviewEvent();await env.DB.prepare("INSERT INTO master_event_people (event_id,person_id,person_name,relation_role,match_state) VALUES (?,?,?,?,?) ON CONFLICT(event_id,person_id,relation_role) DO UPDATE SET match_state=excluded.match_state").bind(eventId,personId,FULL_NAMES[personId],"مجری/پیگیری","تأیید دستی مدیر").run(); finalStatus="حل‌شده";resolution={personId,relationRole:"مجری/پیگیری"}; }
      else if(action==="link_part") { if(!profile.isManager||!["event","master_row"].includes(before.source_entity_type))throw new Error("اتصال قطعه برای این پرونده مجاز نیست"); let itemName=cleanText(input?.itemName,300),unit=cleanText(input?.unit,30)||null; const itemId=Number(input?.itemId); if(Number.isInteger(itemId)&&itemId>0){const item=await env.DB.prepare("SELECT name,unit FROM inventory_items WHERE id=?").bind(itemId).first();if(!item)throw new Error("قلم انبار پیدا نشد");itemName=String(item.name);unit=String(item.unit)} const quantity=Number(input?.quantity);const movementType=cleanText(input?.movementType,40);if(!itemName||!Number.isFinite(quantity)||quantity<=0||!["مصرف","تحویل","ورود"].includes(movementType))throw new Error("قطعه، تعداد و نوع گردش معتبر الزامی است");const eventId=await ensureReviewEvent();await env.DB.prepare("INSERT INTO master_event_parts (event_id,item_name,quantity,unit,movement_type,match_state) VALUES (?,?,?,?,?,'تأیید دستی مدیر') ON CONFLICT(event_id,item_name,movement_type) DO UPDATE SET quantity=excluded.quantity,unit=excluded.unit,match_state=excluded.match_state").bind(eventId,itemName,quantity,unit,movementType).run();finalStatus="حل‌شده";resolution={itemId:Number.isInteger(itemId)?itemId:null,itemName,quantity,unit,movementType,liveStockChanged:false}; }
      else if(action==="confirm_evidence") { finalStatus="تأیید مدرک";resolution={evidenceConfirmed:true,canonicalBankTransactionCreated:false,liveInventoryChanged:false}; }
      else if(action==="duplicate") { const duplicateOf=cleanText(input?.duplicateOf,120);if(!duplicateOf||duplicateOf===id||!await env.DB.prepare("SELECT id FROM master_review_cases WHERE id=?").bind(duplicateOf).first())throw new Error("پرونده مرجع تکرار معتبر نیست");finalStatus="تکراری";resolution={duplicateOf}; }
      else if(action==="reject") { if(!note)throw new Error("دلیل رد الزامی است");finalStatus="ردشده";resolution={rejected:true}; }
      else if(action==="reopen") { finalStatus="باز";resolution={reopened:true}; }
      else throw new Error("اقدام بازبینی معتبر نیست");
      await env.DB.prepare("UPDATE master_review_cases SET status=?,resolution_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?").bind(finalStatus,JSON.stringify(resolution),id,expectedVersion+1).run();
      await env.DB.prepare("UPDATE master_row_dispositions SET relationship_count=(SELECT COUNT(*) FROM master_relationship_edges_v20 e WHERE e.batch_id=master_row_dispositions.batch_id AND e.source_hash=master_row_dispositions.source_hash),disposition=CASE WHEN EXISTS (SELECT 1 FROM master_relationship_edges_v20 e WHERE e.batch_id=master_row_dispositions.batch_id AND e.source_hash=master_row_dispositions.source_hash) THEN 'مرتبط/قابل استفاده' ELSE disposition END WHERE batch_id=? AND source_hash=?").bind(before.batch_id,before.source_hash).run();
      const after=await env.DB.prepare("SELECT * FROM master_review_cases WHERE id=?").bind(id).first();
      await env.DB.batch([env.DB.prepare("INSERT INTO master_review_decisions (id,case_id,actor_id,actor_name,action,note,before_json,after_json) VALUES (?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),id,profile.id,profile.fullName,action,note,JSON.stringify(before),JSON.stringify(after)),env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName,`تصمیم مرکز بازبینی: ${action}`,"master_review_case",id,JSON.stringify(before),JSON.stringify(after))]);
      return Response.json({ok:true,case:after});
    } catch(error) { await env.DB.prepare("UPDATE master_review_cases SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?").bind(String(before.status),id,expectedVersion+1).run().catch(()=>{}); return jsonError(cleanText(error?.message,300)||"ثبت تصمیم ناموفق بود",400); }
  }
  return jsonError("مسیر مرکز بازبینی پیدا نشد",404);
}

async function handleMasterInventory(request, env, ctx, profile) {
  const url=new URL(request.url);
  if (url.pathname!=="/api/operations/bootstrap" || request.method!=="GET" || !OPERATIONS.has(profile.id)) return null;
  const response=await legacyWorker.fetch(request,env,ctx); if (!response.ok) return response;
  const data=await response.json();
  data.profile={...(data.profile||{}),canRegisterVehicle:Boolean(profile.canRegisterVehicle)};
  const rows=await env.DB.prepare(`SELECT p.event_id,p.item_name,p.quantity,p.unit,p.movement_type,
    e.canonical_vehicle_id AS vehicle_id,v.name AS vehicle_name,e.occurred_on,p.match_state
    FROM master_event_parts p JOIN master_operational_events e ON e.id=p.event_id
    LEFT JOIN vehicles v ON v.id=e.canonical_vehicle_id
    WHERE e.canonical_vehicle_id IS NOT NULL
    ORDER BY e.occurred_on DESC,p.item_name LIMIT 500`).all();
  data.historicalInventoryMovements=rows.results;
  return Response.json(data,{headers:{"cache-control":"private, no-store"}});
}

async function handleMedia(request, env, profile) {
  const url = new URL(request.url);
  if (url.pathname === "/api/attachments" && request.method === "POST") {
    if (request.headers.get("x-parsacar-upload") !== "vehicle-media") return null;
    const probe = request.clone();
    const form = await probe.formData();
    const entityType = cleanText(form.get("entityType"), 60);
    if (!["vehicle_media", "vehicle_intake_media"].includes(entityType)) return null;
    if (!profile.canManageTasks && !(profile.canRegisterVehicle && entityType === "vehicle_intake_media")) return jsonError("اجازه افزودن رسانه خودرو ندارید", 403);
    if (Number(request.headers.get("content-length") || 0) > 85 * 1024 * 1024) return jsonError("حجم درخواست بیش از حد مجاز است", 413);
    const file = form.get("file");
    const vehicleId = cleanText(form.get("vehicleId") || form.get("entityId"), 40);
    if (!(file instanceof File) || !vehicleId) return jsonError("فایل و شناسه خودرو الزامی است", 400);
    const vehicle = await env.DB.prepare("SELECT id,current_responsible FROM vehicles WHERE id=?").bind(vehicleId).first();
    if (!vehicle) return jsonError("خودرو پیدا نشد", 404);
    if (!profile.canManageTasks && String(vehicle.current_responsible || "") !== profile.fullName) return jsonError("فقط تصاویر خودروی ثبت‌شده توسط خودتان قابل افزودن است", 403);
    const contentType = String(file.type || "").toLowerCase();
    const imageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
    const videoTypes = new Set(["video/mp4", "video/webm", "video/quicktime"]);
    const isImage = imageTypes.has(contentType);
    const isVideo = videoTypes.has(contentType);
    if (!isImage && !isVideo) return jsonError("فقط عکس JPEG/PNG/WebP/HEIC یا فیلم MP4/WebM/MOV مجاز است", 400);
    const limit = isVideo ? 80 * 1024 * 1024 : 15 * 1024 * 1024;
    if (file.size > limit) return jsonError(isVideo ? "حداکثر حجم فیلم ۸۰ مگابایت است" : "حداکثر حجم عکس ۱۵ مگابایت است", 400);
    const id = crypto.randomUUID();
    const safeName = (file.name || "media").replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 120) || "media";
    const objectKey = `vehicle-media/${vehicleId}/${id}-${safeName}`;
    await env.BUCKET.put(objectKey, file.stream(), { httpMetadata: { contentType }, customMetadata: { uploadedBy: profile.id, vehicleId, purpose: entityType } });
    await env.DB.prepare("INSERT INTO attachments (id,entity_type,entity_id,vehicle_id,object_key,file_name,content_type,size_bytes,uploaded_by) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(id, entityType, vehicleId, vehicleId, objectKey, file.name || safeName, contentType, file.size, profile.fullName).run();
    await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "افزودن عکس/فیلم بدنه خودرو", "vehicle", vehicleId, JSON.stringify({ attachmentId: id, contentType, sizeBytes: file.size })).run();
    return Response.json({ attachment: { id, fileName: file.name, contentType, sizeBytes: file.size, vehicleId } }, { status: 201 });
  }

  const mediaMatch = url.pathname.match(/^\/api\/vehicles\/([^/]+)\/media$/);
  if (mediaMatch && request.method === "GET") {
    const vehicleId = decodeURIComponent(mediaMatch[1]);
    if (!await canAccessVehicle(env, profile, vehicleId)) return jsonError("دسترسی به رسانه این خودرو مجاز نیست", 403);
    const rows = await env.DB.prepare("SELECT id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE vehicle_id=? AND entity_type IN ('vehicle_media','vehicle_intake_media') ORDER BY created_at DESC").bind(vehicleId).all();
    return Response.json({ media: rows.results });
  }

  if (url.pathname.startsWith("/api/files/") && request.method === "GET") {
    const id = decodeURIComponent(url.pathname.slice(11));
    const meta = await env.DB.prepare("SELECT object_key,file_name,content_type,entity_type,entity_id,vehicle_id FROM attachments WHERE id=?").bind(id).first();
    if (!meta || !["vehicle_media", "vehicle_intake_media"].includes(String(meta.entity_type))) return null;
    if (!meta.vehicle_id || !await canAccessVehicle(env, profile, String(meta.vehicle_id))) return jsonError("دسترسی به این رسانه مجاز نیست", 403);
    const object = await env.BUCKET.get(String(meta.object_key));
    if (!object) return new Response("فایل پیدا نشد", { status: 404 });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("content-type", String(meta.content_type));
    headers.set("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(String(meta.file_name))}`);
    headers.set("cache-control", "private, no-store");
    headers.set("x-content-type-options", "nosniff");
    return new Response(object.body, { headers });
  }
  return null;
}

function assistantTaskDraft(message, profile) {
  if (!profile.canManageTasks) return null;
  const normalized = normalizeText(message);
  if (!/(وظیفه|کار|پیگیری)/.test(normalized)) return null;
  const assignee = Object.entries(FULL_NAMES).find(([, name]) => normalized.includes(normalizeText(name).split(" ")[0]));
  if (!assignee) return null;
	if (!GENERAL_TASK_USERS.has(assignee[0])) return null;
  if (profile.id === "alireza" && !["amir", "dariush"].includes(assignee[0])) return null;
  const dueAt = normalized.includes("فردا") ? "فردا" : normalized.includes("امروز") ? "امروز" : null;
  return {
    actionType: "task",
    title: cleanText(normalized.replace(/^(لطفا|لطفاً)\s*/, ""), 200),
    payload: { title: cleanText(normalized, 200), description: cleanText(message, 1800), assignee: assignee[1], dueAt, priority: normalized.includes("فوری") ? "فوری" : normalized.includes("مهم") ? "مهم" : "عادی" },
    confidence: "قوی",
  };
}

async function handleAssistant(request, env, ctx, profile) {
  const url = new URL(request.url);
  if (url.pathname === "/api/assistant" && request.method === "POST") {
    if (!profile.canOperate && !EMPLOYEES.has(profile.id)) return jsonError("دستیار برای این نقش فعال نیست", 403);
    const legacyRequest = request.clone();
    const message = cleanText((await request.json()).message, 1200);
    if (!message) return jsonError("سؤال یا دستور را بنویسید", 400);
    const proposal = assistantTaskDraft(message, profile);
    if (proposal) {
      const id = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO action_drafts (id,created_by,source_type,action_type,title,payload_json,confidence) VALUES (?,?,'دستیار پارساکار',?,?,?,?)")
        .bind(id, profile.id, proposal.actionType, proposal.title, JSON.stringify(proposal.payload), proposal.confidence).run();
      return Response.json({
        answer: `پیشنهاد «${proposal.title}» برای ${proposal.payload.assignee} آماده شد. تا وقتی دکمه تأیید را نزنید هیچ رکوردی ثبت نمی‌شود.`,
        actions: [{ id, actionType: proposal.actionType, title: proposal.title, summary: `مسئول: ${proposal.payload.assignee}${proposal.payload.dueAt ? ` · موعد: ${proposal.payload.dueAt}` : ""}`, status: "پیش‌نویس", requiresConfirmation: true }],
      });
    }
    const legacyResponse = await legacyWorker.fetch(legacyRequest, env, ctx);
    if (!legacyResponse.ok) return legacyResponse;
    const data = await legacyResponse.clone().json().catch(() => ({}));
    const actions = [];
    const normalized = normalizeText(message);
    if (/(خرید|خودرو|ماشین|پلاک)/.test(normalized) && profile.canManageTasks) actions.push({ actionType: "navigate", title: "باز کردن ثبت خودرو", href: "/operations-v18#intake", requiresConfirmation: false });
    if (/(هزینه|پرداخت|دریافت|بانک|مالی)/.test(normalized) && profile.canFinance) actions.push({ actionType: "navigate", title: "باز کردن ثبت مالی", href: "/finance-v18#new", requiresConfirmation: false });
    return Response.json({ ...data, actions });
  }

  const confirmMatch = url.pathname.match(/^\/api\/assistant\/drafts\/([^/]+)\/confirm$/);
  if (confirmMatch && request.method === "POST") {
    const id = decodeURIComponent(confirmMatch[1]);
    const draft = await env.DB.prepare("SELECT * FROM action_drafts WHERE id=?").bind(id).first();
    if (!draft) return jsonError("پیشنهاد پیدا نشد", 404);
    if (String(draft.created_by) !== profile.id && !profile.isManager) return jsonError("تأیید این پیشنهاد برای شما مجاز نیست", 403);
    if (!profile.canManageTasks) return jsonError("اجازه ثبت این عملیات را ندارید", 403);
    if (String(draft.status) === "تأییدشده") return Response.json({ ok: true, status: "تأییدشده", entityType: draft.created_entity_type, entityId: draft.created_entity_id });
    if (String(draft.status) !== "پیش‌نویس") return jsonError("این پیشنهاد دیگر قابل تأیید نیست", 409);
    if (String(draft.action_type) !== "task") return jsonError("نوع پیشنهاد قابل اجرا نیست", 409);
    const payload = JSON.parse(String(draft.payload_json || "{}"));
    const title = cleanText(payload.title, 200);
    const description = cleanText(payload.description, 2000);
    const assignee = cleanText(payload.assignee, 120);
    if (!title || !description || !assignee) return jsonError("اطلاعات پیشنهاد کامل نیست", 409);
	const assigneeId = await userIdForFullName(env.DB, assignee);
	if (!assigneeId || !GENERAL_TASK_USERS.has(assigneeId)) return jsonError("مسئول انتخاب‌شده میز وظیفه عمومی فعال ندارد", 409);
    if (profile.id === "alireza" && ![FULL_NAMES.amir, FULL_NAMES.dariush].includes(assignee)) return jsonError("علیرضا فقط می‌تواند برای امیر یا داریوش وظیفه تعریف کند", 403);
    const claim = await env.DB.prepare("UPDATE action_drafts SET status='در حال ثبت',updated_at=CURRENT_TIMESTAMP WHERE id=? AND (status='پیش‌نویس' OR (status='در حال ثبت' AND updated_at<datetime('now','-5 minutes') AND created_entity_id IS NULL))").bind(id).run();
    if (Number(claim?.meta?.changes ?? claim?.changes ?? 0) !== 1) {
      const latest = await env.DB.prepare("SELECT status,created_entity_type,created_entity_id FROM action_drafts WHERE id=?").bind(id).first();
      if (latest?.status === "تأییدشده") return Response.json({ ok: true, status: "تأییدشده", entityType: latest.created_entity_type, entityId: latest.created_entity_id });
      return jsonError("این پیشنهاد هم‌اکنون در حال ثبت است؛ دوباره تأیید نمی‌شود", 409);
    }
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO tasks (title,description,assignee,created_by,due_at,priority,tone,status) VALUES (?,?,?,?,?,?,?,'جدید')").bind(title, description, assignee, profile.fullName, cleanText(payload.dueAt, 80) || null, cleanText(payload.priority, 20) || "عادی", payload.priority === "فوری" ? "danger" : payload.priority === "مهم" ? "warning" : "neutral"),
        env.DB.prepare("UPDATE action_drafts SET status='تأییدشده',confirmed_by=?,confirmed_at=CURRENT_TIMESTAMP,created_entity_type='task',created_entity_id=CAST(last_insert_rowid() AS TEXT),updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='در حال ثبت'").bind(profile.id, id),
        env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) SELECT ?,?,'task',created_entity_id,? FROM action_drafts WHERE id=? AND status='تأییدشده'").bind(profile.fullName, "تأیید پیشنهاد عملیاتی دستیار", JSON.stringify({ title, description, assignee, dueAt: payload.dueAt || null, priority: payload.priority || "عادی", draftId: id }), id),
      ]);
    } catch (error) {
      await env.DB.prepare("UPDATE action_drafts SET status='پیش‌نویس',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='در حال ثبت' AND created_entity_id IS NULL").bind(id).run().catch(() => {});
      throw error;
    }
    const confirmed = await env.DB.prepare("SELECT created_entity_id FROM action_drafts WHERE id=? AND status='تأییدشده'").bind(id).first();
    if (!confirmed?.created_entity_id) throw new Error("ASSISTANT_CONFIRMATION_NOT_FINALIZED");
    const task = await env.DB.prepare("SELECT id,title,description,assignee,priority FROM tasks WHERE id=?").bind(confirmed.created_entity_id).first();
    if (!task) throw new Error("ASSISTANT_TASK_NOT_FOUND_AFTER_CONFIRMATION");
    if (assigneeId) await createNotification(env, ctx, assigneeId, profile.id, "وظیفه جدید", title, description, taskInboxFor(assigneeId), "task", task.id, payload.priority === "فوری" ? "high" : "normal");
    return Response.json({ ok: true, status: "تأییدشده", entityType: "task", entityId: String(task.id) });
  }
  return null;
}

async function wrapEventCreatingRequest(request, env, ctx, profile) {
  const url = new URL(request.url);
  const voiceConfirm = request.method === "POST" && /^\/api\/voice-proposals\/[^/]+\/confirm$/.test(url.pathname);
  const taskUpdate = request.method === "PATCH" && url.pathname === "/api/tasks";
  const eventRoute = (request.method === "POST" && (["/api/tasks", "/api/vehicles", "/api/vehicle-intakes", "/api/finance/transactions", "/api/reports"].includes(url.pathname) || voiceConfirm)) || taskUpdate;
  if (!eventRoute) return null;
  const payload = await request.clone().json().catch(() => ({}));
  let bankFingerprint = null;
  if (url.pathname === "/api/finance/transactions" && cleanText(payload.bankStatus, 50) === "قطعی طبق بانک") {
    const canonical = [cleanText(payload.sourceAccount, 160), cleanText(payload.destinationAccount, 160), cleanText(payload.occurredAt, 40), String(numberOrNull(payload.amountRial)), cleanText(payload.trackingRef, 160)].join("|");
    bankFingerprint = await sha256(canonical);
    if (await env.DB.prepare("SELECT finance_transaction_id FROM bank_transaction_fingerprints WHERE fingerprint=?").bind(bankFingerprint).first()) return jsonError("این ردیف بانکی قبلاً ثبت شده است", 409);
  }
  const response = await legacyWorker.fetch(request, env, ctx);
  if (!response.ok) return response;
  const data = await response.clone().json().catch(() => ({}));
  if (url.pathname === "/api/tasks" && data.task) {
    const assigneeId = await userIdForFullName(env.DB, String(data.task.assignee));
	if (assigneeId && assigneeId !== profile.id) await createNotification(env, ctx, assigneeId, profile.id, taskUpdate ? "تغییر وضعیت وظیفه" : "وظیفه جدید", String(data.task.title), taskUpdate ? `وضعیت: ${String(data.task.status)}` : String(data.task.description || "وظیفه جدید برای شما ثبت شد."), taskInboxFor(assigneeId), "task", data.task.id, data.task.priority === "فوری" ? "high" : "normal");
	const collaboratorId = data.task.collaborator ? await userIdForFullName(env.DB, String(data.task.collaborator)) : null;
	if (collaboratorId && collaboratorId !== assigneeId && collaboratorId !== profile.id) await createNotification(env, ctx, collaboratorId, profile.id, taskUpdate ? "تغییر وضعیت وظیفه" : "همکاری در وظیفه جدید", String(data.task.title), taskUpdate ? `وضعیت: ${String(data.task.status)}` : `مسئول: ${String(data.task.assignee)} · ${String(data.task.description || "وظیفه جدید")}`, taskInboxFor(collaboratorId), "task", data.task.id, data.task.priority === "فوری" ? "high" : "normal");
	if (taskUpdate && EMPLOYEES.has(profile.id) && ["متوقف", "منتظر قطعه/هزینه/تأیید", "انجام‌شده و منتظر بررسی"].includes(String(data.task.status))) {
	  await Promise.all(["pejman", "mobin"].map((target) => createNotification(env, ctx, target, profile.id, "پیشرفت وظیفه", String(data.task.title), `${profile.fullName} · ${String(data.task.status)}`, "/manager-v18#tasks", "task", data.task.id, String(data.task.status) === "متوقف" ? "high" : "normal")));
	}
  }
  if (url.pathname === "/api/vehicles" && data.vehicle && profile.id !== "mobin") {
    await createNotification(env, ctx, "mobin", profile.id, "خودروی جدید", `${data.vehicle.name} ثبت شد`, `پلاک ${data.vehicle.plate} · شناسه ${data.vehicle.id}`, "/manager-v18#vehicles", "vehicle", data.vehicle.id, "high");
  }
  if (url.pathname === "/api/vehicle-intakes" && payload.createVehicle === true && data.vehicleCreated && profile.id !== "mobin") {
    await createNotification(env, ctx, "mobin", profile.id, "خودروی جدید", `${cleanText(payload.vehicleName, 120)} وارد کارتابل شد`, `پلاک ${cleanText(payload.plate, 40)} · پرونده ورود نیازمند بررسی است.`, "/manager-v18#vehicles", "vehicle", cleanText(payload.vehicleId, 40), "high");
  }
  if (url.pathname === "/api/finance/transactions" && data.transaction) {
    const transactionId = data.transaction.id;
    const details = {
      economicPurpose: cleanText(payload.economicPurpose, 300) || null,
      serviceCategory: cleanText(payload.serviceCategory, 120) || null,
      settlementPeriod: cleanText(payload.settlementPeriod, 120) || null,
      paymentMethod: cleanText(payload.paymentMethod, 80) || null,
      documentStatus: cleanText(payload.documentStatus, 80) || (payload.files?.length ? "دارای سند" : "بدون سند"),
      supplierMessageRef: cleanText(payload.supplierMessageRef, 300) || null,
      sepidarAccountCode: cleanText(payload.sepidarAccountCode, 80) || null,
      sepidarPartyCode: cleanText(payload.sepidarPartyCode, 80) || null,
      rawDescription: cleanText(payload.rawDescription || payload.description, 2000) || null,
    };
    await env.DB.batch([
      env.DB.prepare("INSERT INTO finance_transaction_details (transaction_id,economic_purpose,service_category,settlement_period,payment_method,document_status,supplier_message_ref,sepidar_account_code,sepidar_party_code,raw_description) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(transaction_id) DO UPDATE SET economic_purpose=excluded.economic_purpose,service_category=excluded.service_category,settlement_period=excluded.settlement_period,payment_method=excluded.payment_method,document_status=excluded.document_status,supplier_message_ref=excluded.supplier_message_ref,sepidar_account_code=excluded.sepidar_account_code,sepidar_party_code=excluded.sepidar_party_code,raw_description=excluded.raw_description,updated_at=CURRENT_TIMESTAMP").bind(transactionId, details.economicPurpose, details.serviceCategory, details.settlementPeriod, details.paymentMethod, details.documentStatus, details.supplierMessageRef, details.sepidarAccountCode, details.sepidarPartyCode, details.rawDescription),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "ثبت جزئیات کنترلی تراکنش مالی", "finance_transaction", String(transactionId), JSON.stringify(details)),
    ]);
    if (bankFingerprint) await env.DB.prepare("INSERT INTO bank_transaction_fingerprints (fingerprint,finance_transaction_id,source_account,destination_account,occurred_at,amount_rial,tracking_ref) VALUES (?,?,?,?,?,?,?)")
      .bind(bankFingerprint, transactionId, cleanText(payload.sourceAccount, 160) || null, cleanText(payload.destinationAccount, 160) || null, cleanText(payload.occurredAt, 40), numberOrNull(payload.amountRial), cleanText(payload.trackingRef, 160) || null).run();
    if (profile.id !== "zahra") await createNotification(env, ctx, "zahra", profile.id, "ثبت مالی جدید", `تراکنش #${transactionId} توسط ${profile.fullName} ثبت شد`, `${data.transaction.transaction_type} · ${details.economicPurpose || "هدف اقتصادی نیازمند تکمیل"}`, "/finance-v18#transactions", "finance_transaction", transactionId, "normal");
  }
  if (url.pathname === "/api/reports" && data.report) {
    const formId = `legacy-daily-${data.report.id}`;
    const payloadJson = JSON.stringify({ workDone: String(data.report.raw_text || payload.rawText || ""), legacyReportId: data.report.id });
    await env.DB.prepare("INSERT OR IGNORE INTO business_forms (id,form_type,entry_date,vehicle_id,title,payload_json,status,source_type,created_by_user_id,created_by,created_at,updated_at) VALUES (?,'daily_almanac',?,?,?,?,'ثبت‌شده','فرم گزارش قبلی',?,?,COALESCE(?,CURRENT_TIMESTAMP),CURRENT_TIMESTAMP)")
      .bind(formId, data.report.report_date || payload.reportDate || tehranParts().date, data.report.vehicle_id || payload.vehicleId || null, FORM_DEFINITIONS.daily_almanac.label, payloadJson, profile.id, profile.fullName, data.report.created_at || null).run();
  }
  if (voiceConfirm && data.entityType === "task" && data.entityId) {
    const task = await env.DB.prepare("SELECT id,title,description,assignee,priority FROM tasks WHERE id=?").bind(data.entityId).first();
    const assigneeId = task ? await userIdForFullName(env.DB, String(task.assignee)) : null;
    if (task && assigneeId) await createNotification(env, ctx, assigneeId, profile.id, "وظیفه جدید", String(task.title), String(task.description || "وظیفه از صدای مدیر ثبت شد."), taskInboxFor(assigneeId), "task", task.id, task.priority === "فوری" ? "high" : "normal");
  }
  if (voiceConfirm && data.entityType === "vehicle" && data.entityId && profile.id !== "mobin") {
    const vehicle = await env.DB.prepare("SELECT id,name,plate FROM vehicles WHERE id=?").bind(data.entityId).first();
    if (vehicle) await createNotification(env, ctx, "mobin", profile.id, "خودروی جدید", `${vehicle.name} از صدای مدیر ثبت شد`, `پلاک ${vehicle.plate} · شناسه ${vehicle.id}`, "/manager-v18#vehicles", "vehicle", vehicle.id, "high");
  }
  if (voiceConfirm && data.entityType === "daily_report" && data.entityId) {
    const report = await env.DB.prepare("SELECT id,reporter,vehicle_id,raw_text,report_date,status,created_at,updated_at FROM daily_reports WHERE id=?").bind(data.entityId).first();
    if (report) {
      const formId = `legacy-daily-${report.id}`;
      await env.DB.prepare("INSERT OR IGNORE INTO business_forms (id,form_type,entry_date,vehicle_id,title,payload_json,status,source_type,created_by_user_id,created_by,created_at,updated_at) VALUES (?,'daily_almanac',?,?,?,?,?,'صدای مدیر',?,?,?,?)")
        .bind(formId, report.report_date, report.vehicle_id || null, FORM_DEFINITIONS.daily_almanac.label, JSON.stringify({ workDone: report.raw_text, legacyReportId: report.id }), report.status || "ثبت‌شده", profile.id, report.reporter || profile.fullName, report.created_at, report.updated_at).run();
    }
  }
  return response;
}

async function enrichVoiceDraftsFromMaster(db, transcript, drafts) {
  const normalizedTranscript = normalizeIdentity(transcript);
  if (!normalizedTranscript) return { drafts, matches:[] };
  const rows = await db.prepare(`SELECT phrase_normalized,phrase_display,entity_type,entity_id,confidence
    FROM voice_master_lexicon
    WHERE batch_id=(SELECT id FROM master_import_batches WHERE status='واردشده و آماده بازبینی' ORDER BY completed_at DESC LIMIT 1)
    ORDER BY length(phrase_normalized) DESC LIMIT 2000`).all();
  const matches = rows.results.filter((row) => {
    const phrase = normalizeIdentity(row.phrase_normalized);
    return phrase.length >= 2 && normalizedTranscript.includes(phrase);
  });
  const best = (type) => matches.filter((row) => row.entity_type === type).sort((a,b) => String(b.phrase_normalized).length-String(a.phrase_normalized).length);
  const vehicles = best("vehicle");
  const people = best("person");
  const suppliers = best("supplier");
  const parts = best("part");
  const distinct = (items) => [...new Set(items.map((item) => String(item.entity_id || item.phrase_display)))];
  const ambiguousVehicles = distinct(vehicles).length > 1;
  return {
    drafts: drafts.map((draft) => {
      const next = { ...draft, payload:{ ...(draft.payload || {}) }, questions:[...(draft.questions || [])], masterMatches:[] };
      if (!next.vehicleId && vehicles.length && !ambiguousVehicles && vehicles[0].entity_id) {
        next.vehicleId = String(vehicles[0].entity_id);
        next.masterMatches.push({ type:"vehicle", label:vehicles[0].phrase_display, confidence:vehicles[0].confidence });
      } else if (!next.vehicleId && ambiguousVehicles) next.questions.push("بیش از یک خودروی فایل مادر در متن دیده شد؛ خودرو را انتخاب کنید");
      if (draft.formType === "daily_almanac" && !next.payload.performedBy && distinct(people).length === 1) {
        next.payload.performedBy = String(people[0].phrase_display);
        next.masterMatches.push({ type:"person", label:people[0].phrase_display, confidence:people[0].confidence });
      }
      if (draft.formType === "supplier_invoice" && !next.payload.supplierName && distinct(suppliers).length === 1) {
        next.payload.supplierName = String(suppliers[0].phrase_display);
        next.masterMatches.push({ type:"supplier", label:suppliers[0].phrase_display, confidence:suppliers[0].confidence });
      }
      if (draft.formType === "parts_movement" && !next.payload.itemName && distinct(parts).length === 1) {
        next.payload.itemName = String(parts[0].phrase_display);
        next.masterMatches.push({ type:"part", label:parts[0].phrase_display, confidence:parts[0].confidence });
      }
      next.questions = [...new Set(next.questions)];
      return next;
    }),
    matches: matches.slice(0,20).map((row) => ({ type:row.entity_type, label:row.phrase_display, entityId:row.entity_id, confidence:row.confidence })),
  };
}

async function handleIntegrityTest(request, env, profile) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/integrity-test/")) return null;
  if (!profile.isManager) return jsonError("آرشیو آزمون یکپارچگی فقط برای مدیران مجاز است", 403);
  if (url.pathname !== "/api/integrity-test/archive" || request.method !== "GET") return jsonError("مسیر آزمون یکپارچگی پیدا نشد", 404);
  const scenarioId = cleanText(url.searchParams.get("scenario") || "E2E-5CAR-20260812", 80);
  const [scenario, vehicles, events, documents, costs, bankSummary, bankTransactions, inventory, performance, checks, gates] = await Promise.all([
    env.DB.prepare("SELECT * FROM integrity_test_scenarios WHERE id=? AND is_synthetic=1").bind(scenarioId).first(),
    env.DB.prepare("SELECT * FROM integrity_test_vehicle_profit_v20 WHERE scenario_id=? ORDER BY vehicle_id").bind(scenarioId).all(),
    env.DB.prepare("SELECT * FROM integrity_test_vehicle_events WHERE scenario_id=? ORDER BY vehicle_id,sequence_no").bind(scenarioId).all(),
    env.DB.prepare("SELECT * FROM integrity_test_documents WHERE scenario_id=? ORDER BY vehicle_id,id").bind(scenarioId).all(),
    env.DB.prepare("SELECT * FROM integrity_test_costs WHERE scenario_id=? ORDER BY vehicle_id,id").bind(scenarioId).all(),
    env.DB.prepare("SELECT * FROM integrity_test_bank_summary_v20 WHERE scenario_id=?").bind(scenarioId).first(),
    env.DB.prepare("SELECT * FROM integrity_test_bank_transactions WHERE scenario_id=? ORDER BY occurred_at,id").bind(scenarioId).all(),
    env.DB.prepare(`SELECT i.id,i.name,i.unit,i.opening_quantity,w.display_name AS warehouse_name,
      i.opening_quantity+COALESCE(SUM(m.quantity_delta),0) AS closing_quantity,
      COUNT(m.id) AS movement_count
      FROM integrity_test_inventory_items i
      JOIN integrity_test_warehouses w ON w.scenario_id=i.scenario_id AND w.id=i.warehouse_id
      LEFT JOIN integrity_test_inventory_movements m ON m.scenario_id=i.scenario_id AND m.item_id=i.id
      WHERE i.scenario_id=? GROUP BY i.scenario_id,i.id ORDER BY i.id`).bind(scenarioId).all(),
    env.DB.prepare(`SELECT p.full_name,p.role,s.* FROM integrity_test_staff_performance s
      JOIN integrity_test_people p ON p.scenario_id=s.scenario_id AND p.id=s.person_id
      WHERE s.scenario_id=? ORDER BY s.person_id`).bind(scenarioId).all(),
    env.DB.prepare("SELECT * FROM integrity_test_checks WHERE scenario_id=? ORDER BY check_key").bind(scenarioId).all(),
    env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM integrity_test_vehicles WHERE scenario_id=? AND is_synthetic=1) AS vehicle_count,
      (SELECT COUNT(*) FROM (SELECT vehicle_id FROM integrity_test_vehicle_events WHERE scenario_id=? GROUP BY vehicle_id HAVING COUNT(*)=9 AND MIN(sequence_no)=1 AND MAX(sequence_no)=9)) AS complete_lifecycle_count,
      (SELECT COUNT(*) FROM (SELECT vehicle_id FROM integrity_test_documents WHERE scenario_id=? AND status='کامل و تأییدشده' GROUP BY vehicle_id HAVING COUNT(*)=5)) AS complete_document_count,
      (SELECT COUNT(*) FROM integrity_test_vehicles WHERE scenario_id=? AND case_status='بسته‌شده' AND archive_status='بایگانی‌شده') AS archived_count,
      (SELECT COUNT(*) FROM integrity_test_checks WHERE scenario_id=? AND result='PASS') AS passed_checks,
      (SELECT COUNT(*) FROM integrity_test_checks WHERE scenario_id=?) AS total_checks`).bind(scenarioId,scenarioId,scenarioId,scenarioId,scenarioId,scenarioId).first(),
  ]);
  if (!scenario) return jsonError("سناریوی آزمایشی پیدا نشد", 404);
  const gatePassed = Number(gates.vehicle_count)===5 && Number(gates.complete_lifecycle_count)===5 && Number(gates.complete_document_count)===5 && Number(gates.archived_count)===5 && Number(gates.passed_checks)===Number(gates.total_checks) && Number(gates.total_checks)>=10;
  return Response.json({ scenario, gatePassed, gates, vehicles:vehicles.results, events:events.results, documents:documents.results, costs:costs.results, bankSummary, bankTransactions:bankTransactions.results, inventory:inventory.results, performance:performance.results, checks:checks.results }, { headers:{ "cache-control":"private, no-store" } });
}

async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !sameOrigin(request)) return jsonError("درخواست نامعتبر است", 403);
  if (url.pathname === "/api/auth/login" || url.pathname === "/api/auth/logout" || url.pathname === "/api/session") return legacyWorker.fetch(request, env, ctx);
  const userId = await currentUserId(request, env.DB);
  if (!userId) return jsonError("برای ادامه وارد حساب کاربری شوید", 401);
  const profile = profileFor(userId);

  if (["/api/v18/health", "/api/v19/health"].includes(url.pathname) && request.method === "GET") return Response.json({ ok: true, version: VERSION, userId });
  if (url.pathname === "/api/voice/booklet" && request.method === "GET") {
    if (!MANAGERS.has(profile.id)) return jsonError("کتابچه دستیار صوتی فقط برای مدیران مجاز است", 403);
    const batch = await env.DB.prepare("SELECT id,source_name,status,completed_at FROM master_import_batches WHERE status='واردشده و آماده بازبینی' ORDER BY completed_at DESC LIMIT 1").first();
    if (!batch) return Response.json({ batch:null, sections:[], lexiconCount:0 });
    const [sections,count] = await Promise.all([
      env.DB.prepare("SELECT section_type,title,content,confidence,source_sheet,source_row_number FROM voice_assistant_booklet WHERE batch_id=? ORDER BY section_type,source_sheet,source_row_number LIMIT 1000").bind(batch.id).all(),
      env.DB.prepare("SELECT COUNT(*) AS count FROM voice_master_lexicon WHERE batch_id=?").bind(batch.id).first(),
    ]);
    return Response.json({ batch, sections:sections.results, lexiconCount:Number(count?.count||0) }, { headers:{ "cache-control":"private, no-store" } });
  }
  if (url.pathname === "/api/voice/form-drafts" && request.method === "POST") {
    if (!FORM_USERS.has(profile.id)) return jsonError("دسترسی به پیش‌نویس صوتی ندارید", 403);
    const body = await request.json().catch(() => ({}));
    const transcript = cleanText(body.transcript, 12000);
    if (!transcript) return jsonError("متن صدا خالی است", 400);
    const createTypes = new Set(allowedFormTypes(profile, "create"));
    const baseDrafts = formDraftsFromVoiceText(transcript).filter((draft) => createTypes.has(draft.formType));
    const enriched = await enrichVoiceDraftsFromMaster(env.DB, transcript, baseDrafts);
    const drafts = enriched.drafts;
    if (!drafts.length) return jsonError("برای این نقش، فرم قابل ثبت از متن تشخیص داده نشد", 403);
    return Response.json({ drafts, masterMatches:enriched.matches, requiresConfirmation:true }, { headers:{ "cache-control":"no-store" } });
  }

  const technicalResponse = await handleTechnical(request, env, ctx, profile);
  if (technicalResponse) return technicalResponse;
  if (TECHNICIANS.has(profile.id)) {
    if (url.pathname === "/api/attachments" && request.method === "POST") {
      if (Number(request.headers.get("content-length") || 0) > 16 * 1024 * 1024) return jsonError("حجم درخواست بیش از حد مجاز است", 413);
      const data = await request.clone().formData().catch(() => null);
      const workOrderId = cleanText(data?.get("entityId"), 40);
      if (!data || String(data.get("entityType") || "") !== "work_order" || !workOrderId) return jsonError("حساب فنی فقط می‌تواند به دستورکار ارجاع‌شده پیوست اضافه کند", 403);
      const assigned = await env.DB.prepare("SELECT id FROM work_orders WHERE id=? AND (contractor=? OR delivered_by=?)").bind(workOrderId, profile.fullName, profile.fullName).first();
      if (!assigned) return jsonError("دستورکار فنی پیدا نشد یا به شما ارجاع نشده است", 404);
      return legacyWorker.fetch(request, env, ctx);
    }
    if (url.pathname.startsWith("/api/files/") && request.method === "GET") {
      const attachmentId = decodeURIComponent(url.pathname.slice("/api/files/".length));
      const assigned = await env.DB.prepare(`SELECT a.id FROM attachments a
        JOIN work_orders w ON CAST(w.id AS TEXT)=a.entity_id
        WHERE a.id=? AND a.entity_type='work_order' AND (w.contractor=? OR w.delivered_by=?)`).bind(attachmentId, profile.fullName, profile.fullName).first();
      if (!assigned) return jsonError("فایل فنی پیدا نشد یا دسترسی مجاز نیست", 404);
      return legacyWorker.fetch(request, env, ctx);
    }
    return jsonError("حساب فنی فقط به دستورکارهای ارجاع‌شده دسترسی دارد", 403);
  }
  const performanceResponse = await handleEmployeePerformance(request, env, profile);
  if (performanceResponse) return performanceResponse;
  const integrityResponse = await handleIntegrityTest(request, env, profile);
  if (integrityResponse) return integrityResponse;
  const vehicleDossierResponse = await handleVehicleDossier(request, env, profile);
  if (vehicleDossierResponse) return vehicleDossierResponse;
  const vehicleClosureResponse = await handleVehicleClosure(request, env, profile);
  if (vehicleClosureResponse) return vehicleClosureResponse;
  const salesCloseGuardResponse = await handleSalesCloseGuard(request, profile);
  if (salesCloseGuardResponse) return salesCloseGuardResponse;
  const taskExtensionResponse = await handleTaskExtensions(request, env, profile);
  if (taskExtensionResponse) return taskExtensionResponse;

  const notificationResponse = await handleNotifications(request, env, profile);
  if (notificationResponse) return notificationResponse;
  const pushResponse = await handlePush(request, env, profile);
  if (pushResponse) return pushResponse;
  const formsResponse = await handleStructuredForms(request, env, ctx, profile);
  if (formsResponse) return formsResponse;
  const masterReviewResponse = await handleMasterReview(request, env, profile);
  if (masterReviewResponse) return masterReviewResponse;
  const masterInventoryResponse = await handleMasterInventory(request, env, ctx, profile);
  if (masterInventoryResponse) return masterInventoryResponse;
  const masterDataResponse = await handleMasterData(request, env, profile);
  if (masterDataResponse) return masterDataResponse;
  const financeResponse = await handleFinance(request, env, ctx, profile);
  if (financeResponse) return financeResponse;
  const mediaResponse = await handleMedia(request, env, profile);
  if (mediaResponse) return mediaResponse;
  const assistantResponse = await handleAssistant(request, env, ctx, profile);
  if (assistantResponse) return assistantResponse;
  const wrapped = await wrapEventCreatingRequest(request, env, ctx, profile);
  if (wrapped) return wrapped;
  return legacyWorker.fetch(request, env, ctx);
}

async function fetchHandler(request, env, ctx) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  if (pathname.startsWith("/api/")) return securityHeaders(await handleApi(request, env, ctx), { api: true });
  if (!["GET", "HEAD"].includes(request.method)) return notFound();
  if (R1_G05_PAGE_PATHS.has(pathname)) {
    if (!await currentActiveSubjectId(request, env.DB)) return redirect(request, "/");
    return assetResponse(request, env, "/r1-g05-v20.html", true);
  }
  if (R1_G01_PAGE_PATHS.has(pathname)) {
    if (!await currentActiveSubjectId(request, env.DB)) return redirect(request, "/");
    return assetResponse(request, env, "/r1-g01-v1.html", true);
  }
  if (R1_G02_PAGE_PATHS.has(pathname)) {
    if (!await currentActiveSubjectId(request, env.DB)) return redirect(request, "/");
    return assetResponse(request, env, "/r1-g02-v1.html", true);
  }
  if (R1_G03_PAGE_PATHS.has(pathname)) {
    if (!await currentActiveSubjectId(request, env.DB)) return redirect(request, "/");
    return assetResponse(request, env, "/r1-g03-v1.html", true);
  }
  if (R1_G04_PAGE_PATHS.has(pathname)) {
    if (!await currentActiveSubjectId(request, env.DB)) return redirect(request, "/");
    return assetResponse(request, env, "/r1-g04-v1.html", true);
  }
  if (STATIC_EXTENSIONS.test(pathname)) return assetResponse(request, env, pathname, false);
  const userId = await currentUserId(request, env.DB);
  if (["/", "/index.html", "/login", "/login/", "/login-v17", "/login-v17.html", "/login-v18", "/login-v18.html"].includes(pathname)) {
    const home = homeFor(userId);
    if (home) return redirect(request, home);
    return assetResponse(request, env, "/login-v18.html", true);
  }
  for (const page of pageGroups) {
    if (!page.paths.has(pathname)) continue;
    if (!userId) return redirect(request, "/");
    if (!page.allowed.has(userId)) return redirect(request, homeFor(userId) || "/");
    return assetResponse(request, env, page.asset, true);
  }
  return notFound();
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await fetchHandler(request, env, ctx);
    } catch (error) {
      console.error("Release 19 request failure", error);
      return securityHeaders(Response.json({ error: "خطای داخلی سامانه؛ دوباره تلاش کنید" }, { status: 500 }), { api: true });
    }
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(dispatchScheduledPush(env, controller));
  },
};
