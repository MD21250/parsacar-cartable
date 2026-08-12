import { Buffer } from "node:buffer";
import { deterministicVoiceProposals as deterministicVoiceProposalsV18 } from "./voice-parser-v18.js";

//#region worker/auth.ts
var SESSION_COOKIE = "parsacar_session";
var SESSION_SECONDS = 10080 * 60;
var PBKDF2_ITERATIONS = 1e5;
function bytesToBase64Url(bytes) {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlToBytes(value) {
	const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
	return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}
async function sha256(value) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
	return bytesToBase64Url(new Uint8Array(digest));
}
async function derivePassword(password, salt) {
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
	const bits = await crypto.subtle.deriveBits({
		name: "PBKDF2",
		hash: "SHA-256",
		salt: base64UrlToBytes(salt).buffer,
		iterations: PBKDF2_ITERATIONS
	}, key, 256);
	return new Uint8Array(bits);
}
function constantTimeEqual(left, right) {
	if (left.length !== right.length) return false;
	let difference = 0;
	for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
	return difference === 0;
}
async function verifyPassword(password, row) {
	return constantTimeEqual(await derivePassword(password, row.password_salt), base64UrlToBytes(row.password_hash));
}
async function createSession(db, personId) {
	const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
	const tokenHash = await sha256(token);
	const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1e3).toISOString();
	await db.prepare("INSERT INTO auth_sessions (token_hash,person_id,expires_at) VALUES (?,?,?)").bind(tokenHash, personId, expiresAt).run();
	return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`;
}
async function personIdFromSession(request, db) {
	const raw = (request.headers.get("cookie") || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
	if (!raw) return null;
	const token = raw.slice(17);
	if (!token) return null;
	const tokenHash = await sha256(token);
	return (await db.prepare("SELECT person_id FROM auth_sessions WHERE token_hash=? AND expires_at>CURRENT_TIMESTAMP").bind(tokenHash).first())?.person_id || null;
}
async function deleteSession(request, db) {
	const token = (request.headers.get("cookie") || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`))?.slice(17);
	if (token) await db.prepare("DELETE FROM auth_sessions WHERE token_hash=?").bind(await sha256(token)).run();
}
function clearSessionCookie() {
	return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}
function requestHasValidOrigin(request) {
	const origin = request.headers.get("origin");
	return !origin || origin === new URL(request.url).origin;
}
//#endregion
//#region worker/index.ts
/** Cloudflare Worker entry point for the vinext-starter template. */
var accessProfiles = {
	pejman: {
		id: "pejman",
		fullName: "پژمان آقمیان",
		role: "مدیر مجموعه",
		accessLevel: "full",
		canViewFinancial: true,
		canManageTasks: true,
		canViewAllTasks: true,
		canViewAllVehicles: true
	},
	mobin: {
		id: "mobin",
		fullName: "مبین داس‌دار",
		role: "مدیر اجرایی",
		accessLevel: "full",
		canViewFinancial: true,
		canManageTasks: true,
		canViewAllTasks: true,
		canViewAllVehicles: true
	},
	alireza: {
		id: "alireza",
		fullName: "علیرضا محمودی",
		role: "مسئول فروش و عملیات",
		accessLevel: "operations_no_finance",
		canViewFinancial: false,
		canManageTasks: true,
		canViewAllTasks: true,
		canViewAllVehicles: true,
		canManageOperationalSales: true,
		canManageContacts: true,
		canManageDocuments: true
	},
	zahra: {
		id: "zahra",
		fullName: "زهرا نوعی",
		role: "کنترل و گزارش مالی",
		accessLevel: "finance",
		canViewFinancial: true,
		canManageTasks: false,
		canViewAllTasks: false,
		canViewAllVehicles: false
	},
	amir: {
		id: "amir",
		fullName: "امیر ذوالفقاری",
		role: "کارمند مجموعه",
		accessLevel: "self",
		canViewFinancial: false,
		canManageTasks: false,
		canViewAllTasks: false,
		canViewAllVehicles: false,
		canRegisterVehicle: true
	},
	dariush: {
		id: "dariush",
		fullName: "داریوش سعادتی",
		role: "کارمند مجموعه",
		accessLevel: "self",
		canViewFinancial: false,
		canManageTasks: false,
		canViewAllTasks: false,
		canViewAllVehicles: false
	},
	abolfazl: {
		id: "abolfazl",
		fullName: "ابوالفضل شاهرخی",
		role: "همکار پروژه‌ای",
		accessLevel: "self",
		canViewFinancial: false,
		canManageTasks: false,
		canViewAllTasks: false,
		canViewAllVehicles: false
	},
	yousef: {
		id: "yousef",
		fullName: "یوسف ذوالفقاری",
		role: "همکار پروژه‌ای",
		accessLevel: "self",
		canViewFinancial: false,
		canManageTasks: false,
		canViewAllTasks: false,
		canViewAllVehicles: false
	},
	moslem: {
		id: "moslem",
		fullName: "مسلم رضایی چگینی",
		role: "مکانیک همکار",
		accessLevel: "technical",
		canViewFinancial: false,
		canManageTasks: false,
		canViewAllTasks: false,
		canViewAllVehicles: false
	}
};
async function currentProfile(request, db) {
	// Pilot identities are provisioned by the additive database migrations.
	// Read requests must never auto-seed or mutate identity data.
	// Public workers.dev traffic authenticates only with the signed-in application session.
	const personId = await personIdFromSession(request, db);
	return personId ? accessProfiles[personId] || null : null;
}
var MANAGER_IDS = new Set(["pejman", "mobin"]);
var OPERATIONS_IDS = new Set(["pejman", "mobin", "alireza"]);
var FINANCE_IDS = new Set(["pejman", "mobin", "zahra"]);
var EMPLOYEE_IDS = new Set(["amir", "dariush", "abolfazl", "yousef"]);
var TECHNICIAN_IDS = new Set(["moslem"]);
var GENERAL_TASK_ASSIGNEES = new Set([
	"پژمان آقمیان",
	"مبین داس‌دار",
	"علیرضا محمودی",
	"امیر ذوالفقاری",
	"داریوش سعادتی",
	"ابوالفضل شاهرخی",
	"یوسف ذوالفقاری"
]);
var TASK_STATUS_ALIASES = new Map([
	["باز", "جدید"],
	["منتظر شخص", "منتظر شخص دیگر"],
	["منتظر قطعه/تأیید", "منتظر قطعه/هزینه/تأیید"],
	["انجام‌شده منتظر بررسی", "انجام‌شده و منتظر بررسی"]
]);
var TASK_STATUSES = new Set([
	"جدید",
	"دیده‌شده",
	"شروع‌شده",
	"متوقف",
	"منتظر شخص دیگر",
	"منتظر قطعه/هزینه/تأیید",
	"انجام‌شده و منتظر بررسی",
	"تأییدشده",
	"برگشت برای اصلاح",
	"لغوشده"
]);
var EMPLOYEE_TASK_STATUSES = new Set([
	"دیده‌شده",
	"شروع‌شده",
	"متوقف",
	"منتظر شخص دیگر",
	"منتظر قطعه/هزینه/تأیید",
	"انجام‌شده و منتظر بررسی"
]);
function canonicalTaskStatus(value, fallback = "") {
	const status = cleanText(value, 60) || fallback;
	return TASK_STATUS_ALIASES.get(status) || status;
}
function isManager(profile) {
	return Boolean(profile && MANAGER_IDS.has(profile.id));
}
function canUseOperations(profile) {
	return Boolean(profile && OPERATIONS_IDS.has(profile.id));
}
function canUseFinance(profile) {
	return Boolean(profile && FINANCE_IDS.has(profile.id));
}
function canUseEmployeeDesk(profile) {
	return Boolean(profile && (EMPLOYEE_IDS.has(profile.id) || isManager(profile)));
}
function roleHomePath(profile) {
	if (!profile) return "/";
	if (isManager(profile)) return "/";
	if (profile.id === "alireza") return "/alireza-v16";
	if (profile.id === "zahra") return "/finance-v16";
	if (EMPLOYEE_IDS.has(profile.id)) return "/employee-v165";
	if (TECHNICIAN_IDS.has(profile.id)) return "/technical-v19";
	return "/";
}
function roleRedirect(request, profile) {
	return Response.redirect(new URL(roleHomePath(profile), request.url).toString(), 302);
}
async function canAccessAssignedVehicle(db, profile, vehicleId) {
	if (profile.canViewAllVehicles) return true;
	const row = await db.prepare(`SELECT id FROM vehicles WHERE id=? AND (
		current_responsible=? OR EXISTS (
			SELECT 1 FROM work_orders w WHERE w.vehicle_id=vehicles.id AND (w.contractor=? OR w.delivered_by=?)
		) OR EXISTS (
			SELECT 1 FROM tasks t WHERE t.vehicle_id=vehicles.id AND (t.assignee=? OR t.collaborator=?)
		)
	)`).bind(vehicleId, profile.fullName, profile.fullName, profile.fullName, profile.fullName, profile.fullName).first();
	return Boolean(row);
}
function unauthorized() {
	return Response.json({ error: "برای ادامه وارد حساب کاربری شوید" }, { status: 401 });
}
function forbidden(message = "اجازه انجام این عملیات را ندارید") {
	return Response.json({ error: message }, { status: 403 });
}
function cleanText(value, maxLength = 1e3) {
	return String(value ?? "").trim().slice(0, maxLength);
}
function normalizeDigits(value) {
	return String(value ?? "").replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}
function numberOrNull(value) {
	const normalized = normalizeDigits(value).replace(/[\s,٬،]/g, "");
	if (!normalized) return null;
	const number = Number(normalized);
	return Number.isFinite(number) ? number : null;
}
function aiResponseText(value) {
	if (typeof value === "string") return value;
	if (value && typeof value === "object" && "response" in value && typeof value.response === "string") return value.response;
	return "نتوانستم پاسخ قابل استفاده‌ای تولید کنم. لطفاً سؤال را دقیق‌تر و با شناسه خودرو مطرح کنید.";
}

function voiceTextFromWhisper(value) {
    if (typeof value === "string") return value.trim();
    if (value && typeof value.text === "string") return value.text.trim();
    if (value && value.transcription_info && typeof value.transcription_info.text === "string") return value.transcription_info.text.trim();
    return "";
}
function voiceJsonResponse(value) {
    if (value && typeof value === "object" && value.response && typeof value.response === "object") return value.response;
    if (value && typeof value === "object" && typeof value.response === "string") {
        try { return JSON.parse(value.response); } catch {}
    }
    if (typeof value === "string") {
        try { return JSON.parse(value); } catch {}
    }
    return { proposals: [] };
}
function voiceAmountToRial(value, unit) {
    const n = numberOrNull(value);
    if (n == null) return null;
    const u = cleanText(unit, 20).toLowerCase();
    if (["toman","تومان","تومن"].includes(u)) return Math.round(n * 10);
    if (["rial","ریال"].includes(u)) return Math.round(n);
    return null;
}
function voiceNumberFromWords(value) {
    const normalized = normalizeDigits(String(value || "")).replace(/[،,]/g, " ").replace(/\s+/g, " ").trim();
    const direct = Number(normalized.replace(/\s/g, ""));
    if (Number.isFinite(direct) && normalized) return direct;
    const small = {
      "صفر":0,"یک":1,"یه":1,"دو":2,"سه":3,"چهار":4,"پنج":5,"شش":6,"هفت":7,"هشت":8,"نه":9,"ده":10,
      "یازده":11,"دوازده":12,"سیزده":13,"چهارده":14,"پانزده":15,"شانزده":16,"هفده":17,"هجده":18,"نوزده":19,
      "بیست":20,"سی":30,"چهل":40,"پنجاه":50,"شصت":60,"هفتاد":70,"هشتاد":80,"نود":90,
      "صد":100,"یکصد":100,"دویست":200,"سیصد":300,"چهارصد":400,"پانصد":500,"ششصد":600,"هفتصد":700,"هشتصد":800,"نهصد":900
    };
    let total = 0, group = 0, recognized = 0;
    for (const token of normalized.split(/\s+/).filter(token => token && token !== "و")) {
      if (/^\d+(?:\.\d+)?$/.test(token)) { group += Number(token); recognized++; continue; }
      if (small[token] != null) { group += small[token]; recognized++; continue; }
      if (token === "هزار") { total += (group || 1) * 1e3; group = 0; recognized++; continue; }
      if (token === "میلیون") { total += (group || 1) * 1e6; group = 0; recognized++; continue; }
      if (token === "میلیارد") { total += (group || 1) * 1e9; group = 0; recognized++; continue; }
    }
    return recognized ? total + group : null;
}
function voiceMoneyFromText(text) {
    const normalized = normalizeDigits(String(text || "")).replace(/[٬,]/g, "").replace(/[يى]/g, "ی");
    const unitAt = normalized.search(/تومان|تومن|ریال/);
    if (unitAt >= 0) {
      const beforeUnit = normalized.slice(Math.max(0, unitAt - 140), unitAt).trim().split(/\s+/).slice(-16).join(" ");
      const compound = voiceNumberFromWords(beforeUnit);
      if (compound != null && compound > 0) {
        const unitText = normalized.slice(unitAt).match(/^(تومان|تومن|ریال)/)?.[1] || "";
        return { value: compound, unit: unitText === "ریال" ? "ریال" : "تومان" };
      }
    }
    const numeric = normalized.match(/(\d+(?:\.\d+)?)\s*(میلیارد|میلیون|هزار)?\s*(تومان|تومن|ریال)/);
    if (numeric) {
      const scale = numeric[2] === "میلیارد" ? 1e9 : numeric[2] === "میلیون" ? 1e6 : numeric[2] === "هزار" ? 1e3 : 1;
      return { value: Number(numeric[1]) * scale, unit: numeric[3] === "ریال" ? "ریال" : "تومان" };
    }
    const unitMatch = normalized.match(/((?:[آ-ی]+\s*){1,14})(تومان|تومن|ریال)/);
    if (!unitMatch) return { value: null, unit: "" };
    const words = unitMatch[1].trim().split(/\s+/).slice(-12).join(" ");
    return { value: voiceNumberFromWords(words), unit: unitMatch[2] === "ریال" ? "ریال" : "تومان" };
}
function deterministicVoiceProposals(transcript, vehicles = []) {
    const text = String(transcript || "").replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").trim();
    if (!text) return [];
    const money = voiceMoneyFromText(text);
    const knownVehicle = vehicles.find(v => text.includes(String(v.id || "")) || text.includes(String(v.plate || "")) || text.includes(String(v.name || "")));
    const modelMatch = text.match(/(?:KMC\s*)?T\s?9|(?:KMC\s*)?T\s?8|نیسان(?:\s+پیکاپ)?|پیکاپ|فوتون|آمیکو|کلوت|دایون|تویوتا|هایلوکس/i);
    const vehicleName = knownVehicle?.name || modelMatch?.[0] || "";
    const isPurchase = /(خرید|خریدم|خریدیم|قیمت خرید|فروشنده|بیعانه)/.test(text) && /(خودرو|ماشین|پیکاپ|T\s?[89]|نیسان|فوتون|آمیکو|کلوت|دایون|تویوتا|هایلوکس|قیمت خرید)/i.test(text);
    if (isPurchase) return [{
      type:"vehicle_intake", title:"پیشنهاد ثبت خرید و ورود خودرو", confidence:money.value != null?"قوی":"احتمالی", questions:[],
      data:{vehicle_id:knownVehicle?.id||"",vehicle_name:vehicleName,plate:knownVehicle?.plate||"",model_year:"",color:"",is_new_vehicle:!knownVehicle,seller_name:"",purchase_date:/(امروز|الان)/.test(text)?tehranISODate():"",purchase_price_value:money.value,purchase_price_unit:money.unit,deposit_value:null,deposit_unit:"",movement_mode:"",location:"",handed_to:"",description:text,due_at:"",contractor:"",service_type:"",title:"",assignee:"",report_text:"",report_date:"",amount_value:null,amount_unit:"",counterparty:""}
    }];
    if (/(هزینه|پرداخت|واریز|کارت به کارت|رسید)/.test(text) && money.value != null) return [{
      type:"expense",title:"پیشنهاد ثبت هزینه یا پرداخت",confidence:"قوی",questions:[],
      data:{vehicle_id:knownVehicle?.id||"",vehicle_name:vehicleName,plate:knownVehicle?.plate||"",model_year:"",color:"",is_new_vehicle:false,seller_name:"",purchase_date:"",purchase_price_value:null,purchase_price_unit:"",deposit_value:null,deposit_unit:"",movement_mode:"",location:"",handed_to:"",description:text,due_at:"",contractor:"",service_type:"",title:"هزینه/پرداخت استخراج‌شده از صدا",assignee:"",report_text:"",report_date:"",amount_value:money.value,amount_unit:money.unit,counterparty:""}
    }];
    return [{
      type:"report",title:"پیشنهاد ثبت گزارش گفتاری",confidence:"قوی",questions:[],
      data:{vehicle_id:knownVehicle?.id||"",vehicle_name:vehicleName,plate:knownVehicle?.plate||"",model_year:"",color:"",is_new_vehicle:false,seller_name:"",purchase_date:"",purchase_price_value:null,purchase_price_unit:"",deposit_value:null,deposit_unit:"",movement_mode:"",location:"",handed_to:"",description:"",due_at:"",contractor:"",service_type:"",title:"",assignee:"",report_text:text,report_date:tehranISODate(),amount_value:null,amount_unit:"",counterparty:""}
    }];
}
function tehranISODate() {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const o = Object.fromEntries(parts.map(p => [p.type,p.value]));
    return `${o.year}-${o.month}-${o.day}`;
}
function voiceProposalSummary(p) {
    const d = p.data || {};
    const bits = [];
    if (d.vehicle_name) bits.push(d.vehicle_name);
    if (d.vehicle_id) bits.push(`شناسه ${d.vehicle_id}`);
    if (d.plate) bits.push(`پلاک ${d.plate}`);
    if (d.seller_name) bits.push(`فروشنده ${d.seller_name}`);
    if (d.contractor) bits.push(`پیمانکار ${d.contractor}`);
    if (d.amount_value != null) bits.push(`مبلغ ${d.amount_value} ${d.amount_unit || ""}`.trim());
    if (d.purchase_price_value != null) bits.push(`قیمت خرید ${d.purchase_price_value} ${d.purchase_price_unit || ""}`.trim());
    if (d.description) bits.push(d.description);
    if (d.title) bits.push(d.title);
    return bits.slice(0,6).join(" · ") || p.title || "پیشنهاد استخراج‌شده از صدا";
}
function voiceProposalValidation(actionType, data, profile) {
    const missing = [];
    const knownUnit = u => ["toman","تومان","تومن","rial","ریال"].includes(cleanText(u,20).toLowerCase());
    if (actionType === "vehicle_intake") {
        if (!cleanText(data.vehicle_id,40)) missing.push("شناسه داخلی خودرو");
        if (!cleanText(data.vehicle_name,120)) missing.push("نام/مدل خودرو");
        if (data.is_new_vehicle !== false && !cleanText(data.plate,40)) missing.push("پلاک خودرو");
        if (!cleanText(data.seller_name,120)) missing.push("نام فروشنده");
        if (!cleanText(data.purchase_date,20)) missing.push("تاریخ خرید");
        if (data.purchase_price_value != null && !knownUnit(data.purchase_price_unit)) missing.push("واحد مبلغ خرید (تومان یا ریال)");
        if (!profile.canViewFinancial && data.purchase_price_value != null) missing.push("تأیید توسط کاربر مالی");
    } else if (actionType === "vehicle_movement") {
        if (!cleanText(data.vehicle_id,40)) missing.push("شناسه خودرو");
        if (!["out","return"].includes(data.movement_mode)) missing.push("نوع جابه‌جایی (خروج/بازگشت)");
        if (data.movement_mode === "out" && !cleanText(data.location,120)) missing.push("مقصد/محل جدید");
    } else if (actionType === "work_order") {
        if (!cleanText(data.vehicle_id,40)) missing.push("شناسه خودرو");
        if (!cleanText(data.contractor,120)) missing.push("پیمانکار/تعمیرکار");
        if (!cleanText(data.description,500)) missing.push("شرح دستورکار");
    } else if (actionType === "task") {
        if (!cleanText(data.title,200)) missing.push("عنوان وظیفه");
        if (!cleanText(data.assignee,120)) missing.push("مسئول وظیفه");
		if (cleanText(data.assignee,120) && !GENERAL_TASK_ASSIGNEES.has(cleanText(data.assignee,120))) missing.push("مسئول مجاز وظیفه عمومی");
    } else if (actionType === "report") {
        if (!cleanText(data.report_text,2000)) missing.push("متن گزارش");
    } else if (actionType === "expense") {
        if (!profile.canViewFinancial) missing.push("تأیید توسط کاربر مالی");
        if (!cleanText(data.title,200)) missing.push("عنوان هزینه/پرداخت");
        if (data.amount_value == null) missing.push("مبلغ");
        if (data.amount_value != null && !knownUnit(data.amount_unit)) missing.push("واحد مبلغ (تومان یا ریال)");
    } else missing.push("نوع عملیات قابل پشتیبانی");
    return [...new Set(missing)];
}
async function analyzeVoiceTranscript(env, profile, transcript, correction = "") {
    const [vehicles, contacts, services] = await Promise.all([
        env.DB.prepare("SELECT id,name,plate,status,current_location,current_responsible FROM vehicles WHERE sold=0 ORDER BY updated_at DESC LIMIT 100").all(),
        env.DB.prepare("SELECT display_name AS name,entity_group AS contact_group,mobile FROM contact_entities WHERE active=1 ORDER BY updated_at DESC LIMIT 120").all(),
        env.DB.prepare("SELECT title AS name,category FROM service_catalog WHERE active=1 ORDER BY sort_order,id LIMIT 50").all()
    ]);
    const schema = {
      type: "object",
      properties: {
        proposals: { type: "array", items: { type: "object", properties: {
          type: { type: "string", enum: ["vehicle_intake","vehicle_movement","work_order","task","report","expense"] },
          title: { type: "string" }, confidence: { type: "string", enum: ["قطعی","قوی","احتمالی","باز/نیازمند بررسی"] },
          questions: { type: "array", items: { type: "string" } },
          data: { type: "object", properties: {
            vehicle_id:{type:"string"}, vehicle_name:{type:"string"}, plate:{type:"string"}, model_year:{type:"string"}, color:{type:"string"}, is_new_vehicle:{type:"boolean"},
            seller_name:{type:"string"}, purchase_date:{type:"string"}, purchase_price_value:{type:["number","null"]}, purchase_price_unit:{type:"string"}, deposit_value:{type:["number","null"]}, deposit_unit:{type:"string"},
            movement_mode:{type:"string"}, location:{type:"string"}, handed_to:{type:"string"}, description:{type:"string"}, due_at:{type:"string"}, contractor:{type:"string"}, service_type:{type:"string"},
            title:{type:"string"}, assignee:{type:"string"}, report_text:{type:"string"}, report_date:{type:"string"}, amount_value:{type:["number","null"]}, amount_unit:{type:"string"}, counterparty:{type:"string"}
          }, required:["vehicle_id","vehicle_name","plate","model_year","color","is_new_vehicle","seller_name","purchase_date","purchase_price_value","purchase_price_unit","deposit_value","deposit_unit","movement_mode","location","handed_to","description","due_at","contractor","service_type","title","assignee","report_text","report_date","amount_value","amount_unit","counterparty"] }
        }, required:["type","title","confidence","questions","data"] } }
      }, required:["proposals"]
    };
    const context = `امروز به وقت تهران ${tehranISODate()} است.\nخودروهای موجود: ${JSON.stringify(vehicles.results)}\nاشخاص/پیمانکاران موجود: ${JSON.stringify(contacts.results)}\nخدمات: ${JSON.stringify(services.results)}`;
    const system = `تو موتور استخراج عملیات کارتابل پارساکار هستی. گفتار فارسی محاوره‌ای مدیر را به یک یا چند پیشنهاد ساختاری تبدیل کن. هیچ رکوردی ایجاد نکن. فقط پیشنهاد بده. اگر هویت خودرو، شخص، مبلغ، واحد پول یا تاریخ مبهم است سؤال بساز و حدس نزن. خودروهای مشابه را هرگز ادغام نکن. اگر مبلغی گفته شده ولی واحد تومان/ریال گفته نشده، واحد را unknown بگذار. اگر جمله درباره خرید خودروست از vehicle_intake استفاده کن. اگر درباره بردن/آوردن خودروست vehicle_movement. تعمیر و ارجاع work_order. کار پیگیری task. گزارش report. هزینه/پرداخت expense. پرداخت شفاهی را وقوع بانکی قطعی تلقی نکن؛ صرفاً پیشنهاد expense با نیاز به تطبیق بانک بساز. تاریخ «امروز» را ${tehranISODate()} بگذار. داده ناموجود را با رشته خالی یا null برگردان. context:\n${context}`;
    const user = correction ? `متن صدا:\n${transcript}\n\nاصلاح/پاسخ کاربر:\n${correction}` : `متن صدا:\n${transcript}`;
    try {
      const out = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", { messages:[{role:"system",content:system},{role:"user",content:user}], response_format:{type:"json_schema",json_schema:schema}, temperature:0.1, max_tokens:1800 });
      const parsed = voiceJsonResponse(out);
      if (Array.isArray(parsed.proposals) && parsed.proposals.length) return parsed.proposals.slice(0,10);
    } catch (error) {
      console.log(JSON.stringify({event:"voice_structured_ai_fallback",message:String(error?.message||error)}));
    }
    return deterministicVoiceProposalsV18(correction ? `${transcript}\n${correction}` : transcript, vehicles.results).slice(0,10);
}
async function saveVoiceProposals(db, voiceNoteId, profile, proposals) {
    await db.prepare("DELETE FROM voice_proposals WHERE voice_note_id=? AND status IN ('پیش‌نویس','نیازمند تکمیل')").bind(voiceNoteId).run();
    const rows = [];
    for (let i=0;i<proposals.length;i++) {
        const p = proposals[i] || {};
        const data = p.data || {};
        const missing = voiceProposalValidation(p.type, data, profile);
        const questions = [...new Set([...(Array.isArray(p.questions)?p.questions:[]), ...missing.map(x=>`لطفاً ${x} را مشخص کنید.`)])];
        const status = questions.length ? "نیازمند تکمیل" : "پیش‌نویس";
        const id = crypto.randomUUID();
        const summary = voiceProposalSummary(p);
        await db.prepare("INSERT INTO voice_proposals (id,voice_note_id,sequence_no,action_type,title,summary,data_json,confidence,status,questions_json) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(id,voiceNoteId,i+1,cleanText(p.type,40),cleanText(p.title,200)||summary,summary,JSON.stringify(data),cleanText(p.confidence,40)||"باز/نیازمند بررسی",status,JSON.stringify(questions)).run();
        rows.push({id,voiceNoteId,sequenceNo:i+1,actionType:p.type,title:p.title||summary,summary,data,confidence:p.confidence||"باز/نیازمند بررسی",status,questions});
    }
    return rows;
}
async function applyVoiceProposal(env, profile, proposal) {
    const data = JSON.parse(String(proposal.data_json||"{}"));
    const missing = voiceProposalValidation(String(proposal.action_type), data, profile);
    if (missing.length) throw new Error(`اطلاعات کافی نیست: ${missing.join("، ")}`);
    const now = new Date().toISOString();
    let entityType = "", entityId = "";
    if (proposal.action_type === "vehicle_intake") {
        const vehicleId=cleanText(data.vehicle_id,40), vehicleName=cleanText(data.vehicle_name,120), plate=cleanText(data.plate,40), seller=cleanText(data.seller_name,120), purchaseDate=cleanText(data.purchase_date,20);
        let existing = await env.DB.prepare("SELECT id FROM vehicles WHERE id=? OR plate=?").bind(vehicleId,plate).first();
        const createVehicle = data.is_new_vehicle !== false && !existing;
        if (data.is_new_vehicle !== false && existing) throw new Error("خودرو با این شناسه یا پلاک از قبل وجود دارد؛ برای جلوگیری از ادغام خودکار، ابتدا پرونده موجود را بررسی کنید.");
        if (data.is_new_vehicle === false && !existing) throw new Error("پرونده خودروی موجود پیدا نشد.");
        const price = voiceAmountToRial(data.purchase_price_value,data.purchase_price_unit);
        const deposit = voiceAmountToRial(data.deposit_value,data.deposit_unit);
        const stm=[];
        if (createVehicle) stm.push(env.DB.prepare("INSERT INTO vehicles (id,name,plate,model_year,color,lifecycle_stage,status,status_tone,current_location,current_responsible,open_action,follow_up_at,created_at,updated_at) VALUES (?,?,?,?,?,'ورود و کنترل','پرونده ورود ناقص','amber','داخل مجموعه',?,'تکمیل نواقص ورود','فردا ساعت ۱۰',?,?)").bind(vehicleId,vehicleName,plate,numberOrNull(data.model_year),cleanText(data.color,40)||null,profile.fullName,now,now));
        stm.push(env.DB.prepare("INSERT INTO vehicle_intakes (vehicle_id,seller_name,purchase_date,purchase_price_rial,deposit_rial,notes,readiness_status,created_by) VALUES (?,?,?,?,?,?,'ناقص',?)").bind(vehicleId,seller,purchaseDate,price,deposit,`ثبت اولیه از صدای مدیر؛ نیازمند تکمیل کنترل مدارک و بیمه.`,profile.fullName));
        stm.push(env.DB.prepare("UPDATE vehicles SET lifecycle_stage='ورود و کنترل',status='پرونده ورود ناقص',status_tone='amber',current_location='داخل مجموعه',current_responsible=?,open_action='تکمیل کنترل‌های ورود و مدارک',follow_up_at='فردا ساعت ۱۰',updated_at=? WHERE id=?").bind(profile.fullName,now,vehicleId));
        stm.push(env.DB.prepare("INSERT INTO tasks (title,vehicle_id,assignee,created_by,due_at,priority,tone) VALUES (?,?,?,?,?,?,?)").bind(`تکمیل نواقص پرونده ورود ${vehicleId}`,vehicleId,"مبین داس‌دار",profile.fullName,"فردا ساعت ۱۰","فوری","danger"));
        await env.DB.batch(stm); entityType="vehicle"; entityId=vehicleId;
    } else if (proposal.action_type === "vehicle_movement") {
        const vehicleId=cleanText(data.vehicle_id,40); const v=await env.DB.prepare("SELECT * FROM vehicles WHERE id=?").bind(vehicleId).first(); if(!v) throw new Error("خودرو پیدا نشد.");
        if(data.movement_mode==="return") {
            const open=await env.DB.prepare("SELECT id FROM vehicle_movements WHERE vehicle_id=? AND returned_at IS NULL ORDER BY id DESC LIMIT 1").bind(vehicleId).first(); if(!open) throw new Error("برای این خودرو خروج باز پیدا نشد.");
            await env.DB.batch([env.DB.prepare("UPDATE vehicle_movements SET returned_at=? WHERE id=?").bind(now,open.id),env.DB.prepare("UPDATE vehicles SET status='داخل مجموعه',status_tone='green',current_location='داخل مجموعه',current_responsible=?,open_action='کنترل پس از بازگشت',follow_up_at='امروز',updated_at=? WHERE id=?").bind(profile.fullName,now,vehicleId)]);
        } else {
            await env.DB.batch([env.DB.prepare("INSERT INTO vehicle_movements (vehicle_id,from_location,to_location,purpose,handed_to,moved_by,expected_return_at) VALUES (?,?,?,?,?,?,?)").bind(vehicleId,v.current_location||"داخل مجموعه",cleanText(data.location,120),cleanText(data.description,500)||"خروج ثبت‌شده از صدا",cleanText(data.handed_to,120)||null,profile.fullName,cleanText(data.due_at,120)||null),env.DB.prepare("UPDATE vehicles SET status='خارج از مجموعه',status_tone='amber',current_location=?,current_responsible=?,open_action=?,follow_up_at=?,updated_at=? WHERE id=?").bind(cleanText(data.location,120),cleanText(data.handed_to,120)||profile.fullName,cleanText(data.description,500)||"پیگیری بازگشت",cleanText(data.due_at,120)||"بدون مهلت",now,vehicleId)]);
        }
        entityType="vehicle_movement"; entityId=vehicleId;
    } else if (proposal.action_type === "work_order") {
        const vehicleId=cleanText(data.vehicle_id,40); if(!await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first()) throw new Error("خودرو پیدا نشد.");
        const r=await env.DB.prepare("INSERT INTO work_orders (vehicle_id,contractor,service_type,description,assigned_by,delivered_by,due_at,notes) VALUES (?,?,?,?,?,?,?,?) RETURNING id").bind(vehicleId,cleanText(data.contractor,120),cleanText(data.service_type,120)||"سایر",cleanText(data.description,1000),profile.fullName,cleanText(data.handed_to,120)||profile.fullName,cleanText(data.due_at,120)||null,"منبع: صدای مدیر").first();
        await env.DB.prepare("UPDATE vehicles SET lifecycle_stage='آماده‌سازی',status='نزد پیمانکار',status_tone='amber',current_location=?,current_responsible=?,open_action=?,follow_up_at=?,updated_at=? WHERE id=?").bind(cleanText(data.contractor,120),cleanText(data.contractor,120),cleanText(data.description,500),cleanText(data.due_at,120)||"بدون مهلت",now,vehicleId).run();
        entityType="work_order"; entityId=String(r.id);
    } else if (proposal.action_type === "task") {
		const assignee = cleanText(data.assignee,120);
		if (!GENERAL_TASK_ASSIGNEES.has(assignee)) throw new Error("مسئول انتخاب‌شده میز وظیفه عمومی فعال ندارد.");
		const r=await env.DB.prepare("INSERT INTO tasks (title,description,vehicle_id,assignee,created_by,due_at,priority,tone,status) VALUES (?,?,?,?,?,?,?,?,'جدید') RETURNING id").bind(cleanText(data.title,200),cleanText(data.description,1000)||"ثبت از صدای مدیر",cleanText(data.vehicle_id,40)||null,assignee,profile.fullName,cleanText(data.due_at,120)||null,"عادی","neutral").first(); entityType="task"; entityId=String(r.id);
    } else if (proposal.action_type === "report") {
        const r=await env.DB.prepare("INSERT INTO daily_reports (reporter,vehicle_id,raw_text,structured_json,report_date,status,approved_by) VALUES (?,?,?,?,?,'تأییدشده',?) RETURNING id").bind(profile.fullName,cleanText(data.vehicle_id,40)||null,cleanText(data.report_text,4000),proposal.data_json,cleanText(data.report_date,20)||tehranISODate(),profile.fullName).first(); entityType="daily_report"; entityId=String(r.id);
    } else if (proposal.action_type === "expense") {
        const rial=voiceAmountToRial(data.amount_value,data.amount_unit);
        const r=await env.DB.prepare("INSERT INTO finance_transactions (transaction_type,amount_rial,vehicle_id,counterparty,occurred_at,bank_status,source_type,confidence,review_status,description,created_by,updated_by) VALUES ('پرداخت',?,?,?,?,?,'صدای مدیر',?,'نیازمند بررسی',?,?,?) RETURNING id").bind(rial,cleanText(data.vehicle_id,40)||null,cleanText(data.counterparty,120)||null,tehranISODate(),"نیازمند تطبیق",String(proposal.confidence||"قوی"),"اظهار شفاهی مدیر؛ وقوع بانکی فقط پس از تطبیق صورت‌حساب قطعی می‌شود.",profile.fullName,profile.fullName).first();
        entityType="finance_transaction"; entityId=String(r.id);
    }
    await env.DB.batch([
      env.DB.prepare("INSERT INTO record_sources (entity_type,entity_id,source_type,source_ref,confidence,review_status,registered_by) VALUES (?,?,?,?,?,'تأیید مدیر',?)").bind(entityType,entityId,"صدای خام مدیر",String(proposal.voice_note_id),String(proposal.confidence||"قوی"),profile.fullName),
      env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json,requires_approval,approved_by) VALUES (?,?,?,?,?,0,?)").bind(profile.fullName,"تأیید و ثبت پیشنهاد استخراج‌شده از صدا",entityType,entityId,proposal.data_json,profile.fullName)
    ]);
    return {entityType,entityId};
}

//#endregion

function b64urlFromBytes(bytes) {
    let binary = "";
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) binary += String.fromCharCode(arr[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function b64urlJson(value) {
    return b64urlFromBytes(new TextEncoder().encode(JSON.stringify(value)));
}
function validPushEndpoint(value) {
    try {
        const u = new URL(String(value));
        if (u.protocol !== "https:") return false;
        const h = u.hostname.toLowerCase();
        return h === "push.apple.com" || h.endsWith(".push.apple.com") || h === "fcm.googleapis.com" || h === "updates.push.services.mozilla.com" || h.endsWith(".push.services.mozilla.com");
    } catch { return false; }
}
function tehranParts(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date);
    const o = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return { date: `${o.year}-${o.month}-${o.day}`, time: `${o.hour}:${o.minute}` };
}
async function makeVapidAuthorization(endpoint, env) {
    if (!env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) throw new Error("VAPID_NOT_CONFIGURED");
    const privateJwk = JSON.parse(env.VAPID_PRIVATE_JWK);
    const key = await crypto.subtle.importKey("jwk", privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const target = new URL(endpoint);
    const header = b64urlJson({ typ: "JWT", alg: "ES256" });
    const payload = b64urlJson({ aud: target.origin, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: "mailto:admin@parsacar.ir" });
    const input = `${header}.${payload}`;
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(input));
    return `vapid t=${input}.${b64urlFromBytes(signature)}, k=${env.VAPID_PUBLIC_KEY}`;
}
async function sendEmptyWebPush(endpoint, env, urgency = "normal") {
    if (!validPushEndpoint(endpoint)) return { ok: false, status: 400, terminal: true };
    const authorization = await makeVapidAuthorization(endpoint, env);
    const response = await fetch(endpoint, { method: "POST", headers: { Authorization: authorization, TTL: "180", Urgency: urgency } });
    return { ok: response.ok, status: response.status, terminal: response.status === 404 || response.status === 410 };
}
async function dispatchScheduledPush(env, controller) {
    if (!env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) {
        console.log(JSON.stringify({ event: "push_skipped", reason: "vapid_not_configured", cron: controller?.cron || null }));
        return;
    }
    const now = tehranParts(new Date(controller?.scheduledTime || Date.now()));
    const rule = await env.DB.prepare("SELECT * FROM notification_rules WHERE enabled=1 AND target_user_id='pejman' AND local_time=? LIMIT 1").bind(now.time).first();
    if (!rule) return;
    const subscriptions = await env.DB.prepare("SELECT id,endpoint FROM push_subscriptions WHERE active=1 AND user_id='pejman' ORDER BY updated_at DESC").all();
    for (const sub of subscriptions.results) {
        const prior = await env.DB.prepare("SELECT id FROM push_notification_dispatches WHERE rule_key=? AND local_date=? AND subscription_id=? LIMIT 1").bind(rule.rule_key, now.date, sub.id).first();
        if (prior) continue;
        try {
            const result = await sendEmptyWebPush(String(sub.endpoint), env, String(rule.urgency || "normal"));
            if (result.ok) {
                await env.DB.batch([
                    env.DB.prepare("INSERT INTO push_notification_dispatches (rule_key,local_date,subscription_id,http_status) VALUES (?,?,?,?)").bind(rule.rule_key, now.date, sub.id, result.status),
                    env.DB.prepare("UPDATE push_subscriptions SET last_success_at=CURRENT_TIMESTAMP,failure_count=0,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(sub.id)
                ]);
            } else if (result.terminal) {
                await env.DB.prepare("UPDATE push_subscriptions SET active=0,failure_count=failure_count+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(sub.id).run();
            } else {
                await env.DB.prepare("UPDATE push_subscriptions SET failure_count=failure_count+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(sub.id).run();
            }
            console.log(JSON.stringify({ event: "push_dispatch", rule: rule.rule_key, subscription: sub.id, status: result.status }));
        } catch (error) {
            await env.DB.prepare("UPDATE push_subscriptions SET failure_count=failure_count+1,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(sub.id).run().catch(() => {});
            console.log(JSON.stringify({ event: "push_error", rule: rule.rule_key, subscription: sub.id, message: String(error?.message || error) }));
        }
    }
}

function withSecurityHeaders(response) {
	const headers = new Headers(response.headers);
	headers.set("x-content-type-options", "nosniff");
	headers.set("x-frame-options", "DENY");
	headers.set("referrer-policy", "strict-origin-when-cross-origin");
	headers.set("permissions-policy", "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()");
	headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
async function loginRateAllowed(env, username) {
	if (!env.LOGIN_RATE_LIMITER || !username) return true;
	const { success } = await env.LOGIN_RATE_LIMITER.limit({ key: `login:${username}` });
	return success;
}
//#region \0virtual:cloudflare/worker-entry
var worker_entry_default = { async fetch(request, env, ctx) {
	const response = await (async () => {
	const url = new URL(request.url);
	if (url.pathname === "/api/auth/login" && request.method === "POST") {
		if (!requestHasValidOrigin(request)) return Response.json({ error: "درخواست نامعتبر است" }, { status: 403 });
		const payload = await request.json();
		const username = payload.username?.trim().toLowerCase() || "";
		const password = payload.password || "";
		if (!username || !password || password.length > 256) return Response.json({ error: "نام کاربری یا رمز عبور نادرست است" }, { status: 401 });
		if (!await loginRateAllowed(env, username)) return Response.json({ error: "تلاش ورود بیش از حد است؛ یک دقیقه بعد دوباره امتحان کنید" }, { status: 429, headers: { "retry-after": "60", "cache-control": "no-store" } });
		const row = await env.DB.prepare("SELECT person_id,password_salt,password_hash,active FROM auth_users WHERE lower(username)=?").bind(username).first();
		if (!row || !row.active || !await verifyPassword(password, row)) return Response.json({ error: "نام کاربری یا رمز عبور نادرست است" }, { status: 401 });
		const cookie = await createSession(env.DB, row.person_id);
		const profile = accessProfiles[row.person_id];
		return Response.json({ user: profile }, { headers: {
			"set-cookie": cookie,
			"cache-control": "no-store"
		} });
	}
	if (url.pathname === "/api/auth/logout" && request.method === "POST") {
		if (!requestHasValidOrigin(request)) return Response.json({ error: "درخواست نامعتبر است" }, { status: 403 });
		await deleteSession(request, env.DB);
		return Response.json({ ok: true }, { headers: {
			"set-cookie": clearSessionCookie(),
			"cache-control": "no-store"
		} });
	}
	if (url.pathname.startsWith("/api/") && !requestHasValidOrigin(request) && ![
		"GET",
		"HEAD",
		"OPTIONS"
	].includes(request.method)) return Response.json({ error: "درخواست نامعتبر است" }, { status: 403 });
	if (url.pathname === "/api/session" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		return Response.json({
			user: profile,
			identityStatus: "password"
		}, { headers: { "cache-control": "no-store" } });
	}

	if (url.pathname === "/api/push/public-key" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!env.VAPID_PUBLIC_KEY) return Response.json({ error: "اعلان‌های گوشی هنوز در سرور فعال نشده‌اند" }, { status: 503 });
		return Response.json({ publicKey: env.VAPID_PUBLIC_KEY, user: profile.id }, { headers: { "cache-control": "no-store" } });
	}
	if (url.pathname === "/api/push/status" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		const rules = await env.DB.prepare("SELECT rule_key,local_time,title,body,urgency,enabled FROM notification_rules WHERE target_user_id=? ORDER BY local_time").bind(profile.id).all();
		const subs = await env.DB.prepare("SELECT id,device_label,active,last_success_at,failure_count,created_at,updated_at FROM push_subscriptions WHERE user_id=? ORDER BY updated_at DESC").bind(profile.id).all();
		return Response.json({ configured: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK), rules: rules.results, subscriptions: subs.results }, { headers: { "cache-control": "no-store" } });
	}
	if (url.pathname === "/api/push/subscribe" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (profile.id !== "pejman") return forbidden("اعلان‌های زمان‌بندی‌شده این نسخه فقط برای حساب مهندس فعال است");
		const payload = await request.json();
		const endpoint = cleanText(payload?.endpoint, 2000);
		const p256dh = cleanText(payload?.keys?.p256dh, 500);
		const auth = cleanText(payload?.keys?.auth, 500);
		if (!validPushEndpoint(endpoint) || !p256dh || !auth) return Response.json({ error: "اشتراک اعلان معتبر نیست" }, { status: 400 });
		const id = crypto.randomUUID();
		await env.DB.prepare("INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth,device_label,active,updated_at) VALUES (?,?,?,?,?,?,1,CURRENT_TIMESTAMP) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,device_label=excluded.device_label,active=1,updated_at=CURRENT_TIMESTAMP").bind(id, profile.id, endpoint, p256dh, auth, cleanText(payload.deviceLabel, 120) || "iPhone مهندس").run();
		return Response.json({ ok: true }, { status: 201 });
	}
	if (url.pathname === "/api/push/unsubscribe" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		const payload = await request.json();
		const endpoint = cleanText(payload?.endpoint, 2000);
		if (endpoint) await env.DB.prepare("UPDATE push_subscriptions SET active=0,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND endpoint=?").bind(profile.id, endpoint).run();
		return Response.json({ ok: true });
	}
	if (url.pathname === "/api/push/test" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (profile.id !== "pejman") return forbidden("تست اعلان این نسخه برای حساب مهندس است");
		if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) return Response.json({ error: "ابتدا تنظیم یک‌باره اعلان‌های iPhone را اجرا کنید" }, { status: 503 });
		const rows = await env.DB.prepare("SELECT id,endpoint FROM push_subscriptions WHERE user_id=? AND active=1 ORDER BY updated_at DESC LIMIT 10").bind(profile.id).all();
		if (!rows.results.length) return Response.json({ error: "هنوز این گوشی برای اعلان‌ها ثبت نشده است" }, { status: 409 });
		let sent = 0;
		for (const sub of rows.results) {
			const result = await sendEmptyWebPush(String(sub.endpoint), env, "high");
			if (result.ok) sent++;
			else if (result.terminal) await env.DB.prepare("UPDATE push_subscriptions SET active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(sub.id).run();
		}
		return Response.json({ ok: sent > 0, sent });
	}
	if (url.pathname === "/api/notifications" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!isManager(profile)) return forbidden("اعلان‌های مدیریتی فقط برای مدیران مجاز است");
		const taskResult = profile.canViewAllTasks ? await env.DB.prepare("SELECT id,title,due_at,priority FROM tasks WHERE status NOT IN ('تأییدشده','لغوشده') AND (due_at LIKE '%امروز%' OR priority='فوری') ORDER BY id DESC LIMIT 8").all() : await env.DB.prepare("SELECT id,title,due_at,priority FROM tasks WHERE status NOT IN ('تأییدشده','لغوشده') AND (assignee=? OR collaborator=?) AND (due_at LIKE '%امروز%' OR priority='فوری') ORDER BY id DESC LIMIT 8").bind(profile.fullName,profile.fullName).all();
		const vehicleResult = profile.canViewAllVehicles ? await env.DB.prepare("SELECT id,name,follow_up_at FROM vehicles WHERE follow_up_at LIKE '%تأخیر%' OR follow_up_at LIKE '%امروز%' ORDER BY updated_at DESC LIMIT 8").all() : { results: [] };
		const notifications = [...taskResult.results.map((row) => ({
			id: `task-${row.id}`,
			kind: "وظیفه",
			title: row.title,
			detail: row.due_at || row.priority,
			tone: row.priority === "فوری" ? "danger" : "warning"
		})), ...vehicleResult.results.map((row) => ({
			id: `vehicle-${row.id}`,
			kind: "خودرو",
			title: `${row.name} · ${row.id}`,
			detail: row.follow_up_at,
			tone: String(row.follow_up_at).includes("تأخیر") ? "danger" : "warning"
		}))];
		return Response.json({ notifications });
	}
	if (url.pathname === "/api/vehicles" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile) && !EMPLOYEE_IDS.has(profile.id)) return forbidden("دسترسی به فهرست عملیاتی خودروها مجاز نیست");
		let result = profile.canViewAllVehicles ? await env.DB.prepare("SELECT * FROM vehicles ORDER BY id").all() : await env.DB.prepare(`SELECT * FROM vehicles WHERE current_responsible=? OR EXISTS (SELECT 1 FROM work_orders w WHERE w.vehicle_id=vehicles.id AND (w.contractor=? OR w.delivered_by=?)) OR EXISTS (SELECT 1 FROM tasks t WHERE t.vehicle_id=vehicles.id AND (t.assignee=? OR t.collaborator=?)) ORDER BY id`).bind(profile.fullName, profile.fullName, profile.fullName, profile.fullName, profile.fullName).all();
		const vehicles = result.results.map((row) => ({
			id: row.id,
			name: row.name,
			plate: row.plate,
			status: row.status,
			statusTone: row.status_tone,
			currentLocation: row.current_location,
			currentResponsible: row.current_responsible,
			openAction: row.open_action,
			followUpAt: row.follow_up_at,
			insuranceExpiresAt: row.insurance_expires_at || null,
			lifecycleStage: row.lifecycle_stage || null
		}));
		return Response.json({ vehicles });
	}
	if (url.pathname === "/api/vehicles" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks && !profile.canRegisterVehicle) return forbidden("اجازه ایجاد پرونده خودرو ندارید");
		const payload = await request.json();
		const id = cleanText(payload.id, 40);
		const name = cleanText(payload.name, 120);
		const plate = cleanText(payload.plate, 40);
		if (!id || !name || !plate) return Response.json({ error: "شناسه، نام و پلاک خودرو الزامی است" }, { status: 400 });
		if (await env.DB.prepare("SELECT id FROM vehicles WHERE id=? OR plate=?").bind(id, plate).first()) return Response.json({ error: "خودرو با این شناسه یا پلاک قبلاً ثبت شده است" }, { status: 409 });
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const vehicle = await env.DB.prepare("INSERT INTO vehicles (id,name,plate,model_year,color,lifecycle_stage,status,status_tone,current_location,current_responsible,open_action,follow_up_at,created_at,updated_at) VALUES (?,?,?,?,?,'ورود','پرونده جدید','blue','داخل مجموعه',?,'تکمیل خرید و پذیرش','بدون مهلت',?,?) RETURNING *").bind(id, name, plate, numberOrNull(payload.modelYear), cleanText(payload.color, 40) || null, profile.fullName, now, now).first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "ایجاد پرونده خودرو", "vehicle", id, JSON.stringify(vehicle)).run();
		return Response.json({ vehicle }, { status: 201 });
	}
	if (url.pathname === "/api/tasks" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile) && !EMPLOYEE_IDS.has(profile.id)) return forbidden("دسترسی به وظایف عملیاتی مجاز نیست");
		let result = profile.canViewAllTasks
			? await env.DB.prepare("SELECT t.*,(SELECT COUNT(*) FROM attachments a WHERE a.entity_type='task' AND a.entity_id=CAST(t.id AS TEXT)) AS attachment_count FROM tasks t ORDER BY t.id DESC").all()
			: await env.DB.prepare("SELECT t.*,(SELECT COUNT(*) FROM attachments a WHERE a.entity_type='task' AND a.entity_id=CAST(t.id AS TEXT)) AS attachment_count FROM tasks t WHERE t.assignee=? OR t.collaborator=? ORDER BY t.id DESC").bind(profile.fullName, profile.fullName).all();
		const tasks = result.results.map((row) => ({
			id: row.id,
			title: row.title,
			description: row.description,
			assignee: row.assignee,
			collaborator: row.collaborator || null,
			dueAt: row.due_at,
			priority: row.priority,
			tone: row.tone,
			status: row.status,
			attachmentCount: Number(row.attachment_count || 0)
		}));
		return Response.json({ tasks });
	}
	if (url.pathname === "/api/tasks" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return Response.json({ error: "اجازه تعریف وظیفه ندارید" }, { status: 403 });
		const payload = await request.json();
		if (!payload.title?.trim() || !payload.description?.trim() || !payload.assignee?.trim()) return Response.json({ error: "عنوان، شرح و مسئول وظیفه الزامی است" }, { status: 400 });
		const assignee = cleanText(payload.assignee, 120);
		const collaborator = cleanText(payload.collaborator, 120) || null;
		if (!GENERAL_TASK_ASSIGNEES.has(assignee)) return Response.json({ error: "مسئول انتخاب‌شده میز وظیفه عمومی فعال ندارد" }, { status: 400 });
		if (collaborator && !GENERAL_TASK_ASSIGNEES.has(collaborator)) return Response.json({ error: "همکار انتخاب‌شده میز وظیفه عمومی فعال ندارد" }, { status: 400 });
		if (collaborator === assignee) return Response.json({ error: "مسئول و همکار وظیفه باید متفاوت باشند" }, { status: 400 });
		if (profile.id === "alireza" && !["امیر ذوالفقاری", "داریوش سعادتی"].includes(assignee)) return forbidden("علیرضا فقط می‌تواند برای امیر ذوالفقاری یا داریوش سعادتی وظیفه تعریف کند");
		if (profile.id === "alireza" && collaborator && !["امیر ذوالفقاری", "داریوش سعادتی"].includes(collaborator)) return forbidden("علیرضا فقط می‌تواند امیر یا داریوش را به‌عنوان همکار وظیفه انتخاب کند");
		const status = canonicalTaskStatus(payload.status, "جدید");
		if (!TASK_STATUSES.has(status)) return Response.json({ error: "وضعیت وظیفه نامعتبر است" }, { status: 400 });
		const priority = cleanText(payload.priority, 20) || "عادی";
		if (!["عادی", "مهم", "فوری"].includes(priority)) return Response.json({ error: "اولویت وظیفه نامعتبر است" }, { status: 400 });
		const vehicleId = cleanText(payload.vehicleId, 40) || null;
		if (vehicleId && !await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first()) return Response.json({ error: "خودروی مرتبط پیدا نشد" }, { status: 404 });
		const result = await env.DB.prepare("INSERT INTO tasks (title,description,vehicle_id,assignee,collaborator,created_by,due_at,priority,tone,status) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING *").bind(cleanText(payload.title, 200), cleanText(payload.description, 2000), vehicleId, assignee, collaborator, profile.fullName, cleanText(payload.dueAt, 120) || null, priority, priority === "فوری" ? "danger" : priority === "مهم" ? "warning" : "neutral", status).first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "تعریف وظیفه", "task", String(result?.id), JSON.stringify(result)).run();
		return Response.json({ task: result }, { status: 201 });
	}
	if (url.pathname === "/api/tasks" && request.method === "PATCH") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile) && !EMPLOYEE_IDS.has(profile.id)) return forbidden("اجازه تغییر وظیفه عملیاتی ندارید");
		const payload = await request.json();
		if (!payload.id) return Response.json({ error: "شناسه وظیفه الزامی است" }, { status: 400 });
		const before = await env.DB.prepare("SELECT * FROM tasks WHERE id = ?").bind(payload.id).first();
		if (!before) return Response.json({ error: "وظیفه پیدا نشد" }, { status: 404 });
		if (!profile.canManageTasks && before.assignee !== profile.fullName && before.collaborator !== profile.fullName) return Response.json({ error: "شما فقط می‌توانید وظایف مربوط به خودتان را تغییر دهید" }, { status: 403 });
		let status=canonicalTaskStatus(payload.status);
		if (!status && typeof payload.completed === "boolean") status=payload.completed?"تأییدشده":"باز";
		status=canonicalTaskStatus(status);
		if (!TASK_STATUSES.has(status)) return Response.json({error:"وضعیت وظیفه نامعتبر است"},{status:400});
		if (!profile.canManageTasks && !EMPLOYEE_TASK_STATUSES.has(status)) return forbidden("کارمند فقط می‌تواند پیشرفت وظیفه خود را ثبت کند؛ تأیید یا لغو با مسئول مجاز است");
		const completedAt=["تأییدشده","لغوشده"].includes(status)?new Date().toISOString():null;
		const now=new Date().toISOString();
		const after=await env.DB.prepare("UPDATE tasks SET status=?,completed_at=?,updated_at=? WHERE id=? RETURNING *").bind(status,completedAt,now,payload.id).first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName,"تغییر وضعیت وظیفه","task",String(payload.id),JSON.stringify(before),JSON.stringify(after)).run();
		return Response.json({task:after});
	}

	if (url.pathname === "/api/vehicle-movements" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return Response.json({ error: "اجازه تغییر موقعیت خودرو ندارید" }, { status: 403 });
		const payload = await request.json();
		if (!payload.vehicleId || !payload.mode || !payload.location?.trim()) return Response.json({ error: "خودرو، نوع عملیات و محل الزامی است" }, { status: 400 });
		if (!["out", "return"].includes(payload.mode)) return Response.json({ error: "نوع عملیات نامعتبر است" }, { status: 400 });
		const before = await env.DB.prepare("SELECT * FROM vehicles WHERE id = ?").bind(payload.vehicleId).first();
		if (!before) return Response.json({ error: "خودرو پیدا نشد" }, { status: 404 });
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const insideLocations = ["داخل مجموعه", "حیاط نمایشگاه", "کف نمایشگاه"];
		const openMovement = await env.DB.prepare("SELECT * FROM vehicle_movements WHERE vehicle_id=? AND returned_at IS NULL ORDER BY created_at DESC LIMIT 1").bind(payload.vehicleId).first();
		if (payload.mode === "return" && !openMovement && insideLocations.includes(String(before.current_location || ""))) {
			return Response.json({ error: "این خودرو اکنون داخل مجموعه است و خروج بازی برای ثبت بازگشت ندارد" }, { status: 409 });
		}
		if (payload.mode === "out" && openMovement) {
			return Response.json({ error: "برای این خودرو یک خروج باز وجود دارد؛ ابتدا بازگشت آن را ثبت کنید" }, { status: 409 });
		}
		const status = payload.mode === "return" ? "داخل مجموعه" : payload.handedTo ? "نزد پیمانکار" : "در اختیار کارمند";
		const tone = payload.mode === "return" ? "green" : "amber";
		const statements = [];
		if (payload.mode === "return" && openMovement) {
			statements.push(env.DB.prepare("UPDATE vehicle_movements SET returned_at=? WHERE id=?").bind(now, openMovement.id));
		} else {
			statements.push(env.DB.prepare("INSERT INTO vehicle_movements (vehicle_id,from_location,to_location,purpose,handed_to,moved_by,expected_return_at,returned_at) VALUES (?,?,?,?,?,?,?,NULL)").bind(payload.vehicleId, before.current_location, payload.location.trim(), payload.purpose || "خروج خودرو", payload.handedTo || null, profile.fullName, payload.expectedReturnAt || null));
		}
		statements.push(env.DB.prepare("UPDATE vehicles SET status=?,status_tone=?,current_location=?,current_responsible=?,open_action=?,follow_up_at=?,updated_at=? WHERE id=?").bind(status, tone, payload.location.trim(), payload.mode === "return" ? profile.fullName : payload.handedTo || profile.fullName, payload.purpose || (payload.mode === "return" ? "کنترل پس از بازگشت" : "بدون توضیح"), payload.mode === "return" ? "بدون مهلت" : payload.expectedReturnAt || "بدون مهلت", now, payload.vehicleId));
		statements.push(env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, payload.mode === "return" ? "ثبت بازگشت خودرو" : "ثبت خروج خودرو", "vehicle", payload.vehicleId, JSON.stringify(before), JSON.stringify({
			status,
			currentLocation: payload.location,
			responsible: payload.mode === "return" ? profile.fullName : payload.handedTo || profile.fullName,
			movementId: openMovement?.id || null
		})));
		await env.DB.batch(statements);
		return Response.json({ ok: true, status, movementClosed: payload.mode === "return" });
	}

	if (url.pathname === "/api/reports" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile) && !EMPLOYEE_IDS.has(profile.id)) return forbidden("اجازه ثبت گزارش عملیاتی ندارید");
		const payload = await request.json();
		if (!payload.rawText?.trim()) return Response.json({ error: "متن گزارش الزامی است" }, { status: 400 });
		const vehicleId = cleanText(payload.vehicleId, 40) || null;
		if (vehicleId && !await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first()) return Response.json({ error: "خودرو پیدا نشد" }, { status: 404 });
		if (vehicleId && !profile.canViewAllVehicles && !await canAccessAssignedVehicle(env.DB, profile, vehicleId)) return forbidden("فقط برای خودروی مرتبط با حساب خود می‌توانید گزارش ثبت کنید");
		const result = await env.DB.prepare("INSERT INTO daily_reports (reporter,vehicle_id,raw_text,report_date,status) VALUES (?,?,?,?,?) RETURNING *").bind(profile.fullName, vehicleId, payload.rawText.trim(), payload.reportDate || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10), "ثبت‌شده").first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "ثبت گزارش روزانه", "daily_report", String(result?.id), JSON.stringify(result)).run();
		return Response.json({ report: result }, { status: 201 });
	}
	if (url.pathname === "/api/reports" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile) && !EMPLOYEE_IDS.has(profile.id)) return forbidden("دسترسی به گزارش‌های عملیاتی مجاز نیست");
		const result = profile.canViewAllTasks ? await env.DB.prepare("SELECT * FROM daily_reports ORDER BY created_at DESC LIMIT 100").all() : await env.DB.prepare("SELECT * FROM daily_reports WHERE reporter=? ORDER BY created_at DESC LIMIT 100").bind(profile.fullName).all();
		return Response.json({ reports: result.results });
	}
	if (url.pathname === "/api/contacts" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile) && !canUseFinance(profile)) return forbidden("دسترسی به دفتر اشخاص مجاز نیست");
		const result = profile.canViewFinancial ? await env.DB.prepare("SELECT c.*,GROUP_CONCAT(s.title,'، ') AS services FROM contact_entities c LEFT JOIN contact_services cs ON cs.contact_id=c.id LEFT JOIN service_catalog s ON s.id=cs.service_id WHERE c.active=1 GROUP BY c.id ORDER BY c.entity_group,c.display_name").all() : await env.DB.prepare("SELECT c.id,c.display_name,c.entity_group,c.mobile,c.identity_status,c.notes,c.active,GROUP_CONCAT(s.title,'، ') AS services FROM contact_entities c LEFT JOIN contact_services cs ON cs.contact_id=c.id LEFT JOIN service_catalog s ON s.id=cs.service_id WHERE c.active=1 AND c.entity_group<>'صاحب حساب یا شبا' GROUP BY c.id ORDER BY c.entity_group,c.display_name").all();
		return Response.json({ contacts: result.results });
	}
	if (url.pathname === "/api/contacts" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return forbidden("اجازه ثبت شخص یا پیمانکار ندارید");
		const payload = await request.json();
		const displayName = cleanText(payload.displayName, 160);
		const entityGroup = cleanText(payload.entityGroup, 80);
		if (!displayName || !entityGroup) return Response.json({ error: "نام و گروه شخص الزامی است" }, { status: 400 });
		const allowedGroups = ["کارکنان داخلی","همکاران پروژه‌ای","پیمانکار فنی","فروشنده خودرو","خریدار خودرو","تأمین‌کننده قطعات و خدمات","واسطه و معرف","صاحب حساب یا شبا"];
		if (!allowedGroups.includes(entityGroup)) return Response.json({ error: "گروه شخص نامعتبر است" }, { status: 400 });
		if (entityGroup === "صاحب حساب یا شبا" && !profile.canViewFinancial) return forbidden("ثبت طرف حساب بانکی فقط برای نقش مالی مجاز است");
		const id = `contact-${crypto.randomUUID()}`;
		const contact = await env.DB.prepare("INSERT INTO contact_entities (id,display_name,entity_group,mobile,identity_status,notes) VALUES (?,?,?,?,?,?) RETURNING *").bind(id, displayName, entityGroup, cleanText(payload.mobile, 30) || null, cleanText(payload.identityStatus, 50) || "نیازمند بررسی", cleanText(payload.notes, 1000) || null).first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "ثبت شخص یا طرف کاری", "contact_entity", id, JSON.stringify(contact)).run();
		return Response.json({ contact }, { status: 201 });
	}
	if (url.pathname === "/api/expenses" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canViewFinancial) return forbidden("دسترسی مالی ندارید");
		const result = await env.DB.prepare("SELECT e.*,v.name AS vehicle_name FROM vehicle_expenses e LEFT JOIN vehicles v ON v.id=e.vehicle_id ORDER BY e.created_at DESC LIMIT 150").all();
		return Response.json({ expenses: result.results });
	}
	if (url.pathname === "/api/expenses" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canViewFinancial) return forbidden("اجازه ثبت هزینه ندارید");
		const payload = await request.json();
		const title = cleanText(payload.title, 160);
		const vehicleId = cleanText(payload.vehicleId, 40) || null;
		if (!title) return Response.json({ error: "عنوان هزینه الزامی است" }, { status: 400 });
		if (vehicleId && !await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first()) return Response.json({ error: "خودرو پیدا نشد" }, { status: 404 });
		const amountRial = numberOrNull(payload.amountRial);
		if (amountRial !== null && amountRial < 0) return Response.json({ error: "مبلغ هزینه نامعتبر است" }, { status: 400 });
		const expense = await env.DB.prepare("INSERT INTO vehicle_expenses (vehicle_id,title,expense_type,amount_rial,expense_date,counterparty,payment_status,document_status,description,created_by) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING *").bind(vehicleId, title, cleanText(payload.expenseType, 80) || "خدمات", amountRial, cleanText(payload.expenseDate, 20) || null, cleanText(payload.counterparty, 120) || null, cleanText(payload.paymentStatus, 40) || "ثبت‌شده", cleanText(payload.documentStatus, 40) || "بدون مدرک", cleanText(payload.description, 1000) || null, profile.fullName).first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "ثبت هزینه", "vehicle_expense", String(expense?.id), JSON.stringify(expense)).run();
		return Response.json({ expense }, { status: 201 });
	}
	if (url.pathname === "/api/work-orders" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile) && !EMPLOYEE_IDS.has(profile.id)) return forbidden("دسترسی به دستورکارهای عملیاتی مجاز نیست");
		const result = profile.canViewAllVehicles ? await env.DB.prepare("SELECT w.*,v.name AS vehicle_name FROM work_orders w JOIN vehicles v ON v.id=w.vehicle_id ORDER BY w.created_at DESC LIMIT 100").all() : await env.DB.prepare("SELECT w.*,v.name AS vehicle_name FROM work_orders w JOIN vehicles v ON v.id=w.vehicle_id WHERE w.contractor=? OR w.delivered_by=? ORDER BY w.created_at DESC LIMIT 100").bind(profile.fullName, profile.fullName).all();
		return Response.json({ workOrders: result.results });
	}
	if (url.pathname === "/api/work-orders" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return forbidden("اجازه تعریف دستورکار ندارید");
		const payload = await request.json();
		const vehicleId = cleanText(payload.vehicleId, 40);
		const contractor = cleanText(payload.contractor, 120);
		const description = cleanText(payload.description, 1500);
		if (!vehicleId || !contractor || !description) return Response.json({ error: "خودرو، پیمانکار و شرح کار الزامی است" }, { status: 400 });
		const vehicleBeforeWorkOrder = await env.DB.prepare("SELECT id,current_location FROM vehicles WHERE id=?").bind(vehicleId).first();
		if (!vehicleBeforeWorkOrder) return Response.json({ error: "خودرو پیدا نشد" }, { status: 404 });
		if (await env.DB.prepare("SELECT id FROM vehicle_movements WHERE vehicle_id=? AND returned_at IS NULL ORDER BY created_at DESC LIMIT 1").bind(vehicleId).first()) return Response.json({ error: "این خودرو خروج باز دارد؛ ابتدا بازگشت آن را ثبت کنید" }, { status: 409 });
		const serviceType = cleanText(payload.serviceType, 80) || "سایر";
		const dueAt = cleanText(payload.dueAt, 80) || null;
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const workOrder = await env.DB.prepare("INSERT INTO work_orders (vehicle_id,contractor,service_type,description,assigned_by,delivered_by,due_at,status,notes) VALUES (?,?,?,?,?,?,?,'ارجاع‌شده',?) RETURNING *").bind(vehicleId, contractor, serviceType, description, profile.fullName, cleanText(payload.deliveredBy, 120) || profile.fullName, dueAt, cleanText(payload.notes, 1e3) || null).first();
		await env.DB.batch([
			env.DB.prepare("INSERT INTO vehicle_movements (vehicle_id,from_location,to_location,purpose,handed_to,moved_by,expected_return_at,returned_at) VALUES (?,?,?,?,?,?,?,NULL)").bind(vehicleId, vehicleBeforeWorkOrder?.current_location || "داخل مجموعه", contractor, description, contractor, cleanText(payload.deliveredBy, 120) || profile.fullName, dueAt),
			env.DB.prepare("UPDATE vehicles SET status='نزد پیمانکار',status_tone='amber',current_location=?,current_responsible=?,open_action=?,follow_up_at=?,updated_at=? WHERE id=?").bind(contractor, contractor, description, dueAt || "بدون مهلت", now, vehicleId),
			env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "تعریف دستورکار", "vehicle", vehicleId, JSON.stringify(workOrder))
		]);
		return Response.json({ workOrder }, { status: 201 });
	}
	if (url.pathname === "/api/inventory" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile)) return forbidden("دسترسی به انبار مجاز نیست");
		const result = await env.DB.prepare("SELECT * FROM inventory_items ORDER BY name").all();
		return Response.json({ items: result.results });
	}
	if (url.pathname === "/api/inventory/movements" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return forbidden("اجازه ثبت گردش انبار ندارید");
		const payload = await request.json();
		const itemId = Number(payload.itemId);
		const quantity = Math.abs(numberOrNull(payload.quantity) || 0);
		const movementType = cleanText(payload.movementType, 40);
		if (!itemId || !quantity || !["ورود", "خروج"].includes(movementType)) return Response.json({ error: "قلم، تعداد و نوع گردش معتبر الزامی است" }, { status: 400 });
		const item = await env.DB.prepare("SELECT * FROM inventory_items WHERE id=?").bind(itemId).first();
		if (!item) return Response.json({ error: "قلم انبار پیدا نشد" }, { status: 404 });
		const nextQuantity = Number(item.quantity) + (movementType === "ورود" ? quantity : -quantity);
		if (nextQuantity < 0) return Response.json({ error: "موجودی برای این خروج کافی نیست" }, { status: 409 });
		await env.DB.batch([
			env.DB.prepare("INSERT INTO inventory_movements (item_id,vehicle_id,movement_type,quantity,performed_by,note) VALUES (?,?,?,?,?,?)").bind(itemId, cleanText(payload.vehicleId, 40) || null, movementType, quantity, profile.fullName, cleanText(payload.note, 500) || null),
			env.DB.prepare("UPDATE inventory_items SET quantity=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(nextQuantity, itemId),
			env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, `ثبت ${movementType} انبار`, "inventory_item", String(itemId), JSON.stringify({
				quantity,
				nextQuantity,
				vehicleId: payload.vehicleId || null
			}))
		]);
		return Response.json({
			ok: true,
			quantity: nextQuantity
		}, { status: 201 });
	}

	if (url.pathname === "/api/operations/bootstrap" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile)) return forbidden("دسترسی به گردش عملیاتی مجاز نیست");
		const vehicleQuery = profile.canViewAllVehicles ? env.DB.prepare("SELECT id,name,plate,status,current_location,current_responsible,open_action,follow_up_at,sold,EXISTS(SELECT 1 FROM vehicle_movements m WHERE m.vehicle_id=vehicles.id AND m.returned_at IS NULL) AS has_open_movement FROM vehicles WHERE sold=0 ORDER BY updated_at DESC") : env.DB.prepare("SELECT id,name,plate,status,current_location,current_responsible,open_action,follow_up_at,sold,EXISTS(SELECT 1 FROM vehicle_movements m WHERE m.vehicle_id=vehicles.id AND m.returned_at IS NULL) AS has_open_movement FROM vehicles WHERE sold=0 AND current_responsible=? ORDER BY updated_at DESC").bind(profile.fullName);
		const workOrderQuery = profile.canViewAllVehicles ? env.DB.prepare(`SELECT w.*,v.name AS vehicle_name,v.plate,
			l.contractor_contact_id,l.service_id,l.movement_id,
			COALESCE(c.display_name,w.contractor) AS contractor_display_name,
			COALESCE(s.title,w.service_type) AS service_title,
			(SELECT u.progress_percent FROM work_order_updates u WHERE u.work_order_id=w.id ORDER BY u.id DESC LIMIT 1) AS progress_percent,
			(SELECT u.next_follow_up_at FROM work_order_updates u WHERE u.work_order_id=w.id ORDER BY u.id DESC LIMIT 1) AS next_follow_up_at,
			(SELECT q.result FROM quality_checks q WHERE q.work_order_id=w.id ORDER BY q.id DESC LIMIT 1) AS quality_result
			FROM work_orders w JOIN vehicles v ON v.id=w.vehicle_id
			LEFT JOIN work_order_links l ON l.work_order_id=w.id
			LEFT JOIN contact_entities c ON c.id=l.contractor_contact_id
			LEFT JOIN service_catalog s ON s.id=l.service_id
			ORDER BY CASE WHEN w.status IN ('تأیید نهایی','لغوشده') THEN 1 ELSE 0 END,w.updated_at DESC,w.id DESC LIMIT 150`) : env.DB.prepare(`SELECT w.*,v.name AS vehicle_name,v.plate,
			l.contractor_contact_id,l.service_id,l.movement_id,
			COALESCE(c.display_name,w.contractor) AS contractor_display_name,
			COALESCE(s.title,w.service_type) AS service_title,
			(SELECT u.progress_percent FROM work_order_updates u WHERE u.work_order_id=w.id ORDER BY u.id DESC LIMIT 1) AS progress_percent,
			(SELECT u.next_follow_up_at FROM work_order_updates u WHERE u.work_order_id=w.id ORDER BY u.id DESC LIMIT 1) AS next_follow_up_at,
			(SELECT q.result FROM quality_checks q WHERE q.work_order_id=w.id ORDER BY q.id DESC LIMIT 1) AS quality_result
			FROM work_orders w JOIN vehicles v ON v.id=w.vehicle_id
			LEFT JOIN work_order_links l ON l.work_order_id=w.id
			LEFT JOIN contact_entities c ON c.id=l.contractor_contact_id
			LEFT JOIN service_catalog s ON s.id=l.service_id
			WHERE w.contractor=? OR w.delivered_by=?
			ORDER BY w.updated_at DESC,w.id DESC LIMIT 100`).bind(profile.fullName, profile.fullName);
		const reportQuery = profile.canViewAllTasks ? env.DB.prepare("SELECT r.*,v.name AS vehicle_name FROM daily_reports r LEFT JOIN vehicles v ON v.id=r.vehicle_id ORDER BY r.created_at DESC LIMIT 100") : env.DB.prepare("SELECT r.*,v.name AS vehicle_name FROM daily_reports r LEFT JOIN vehicles v ON v.id=r.vehicle_id WHERE r.reporter=? ORDER BY r.created_at DESC LIMIT 100").bind(profile.fullName);
		const [vehicles, contacts, services, workOrders, reports, inventory, inventoryMovements] = await Promise.all([
			vehicleQuery.all(),
			env.DB.prepare("SELECT c.*,GROUP_CONCAT(cs.service_id) AS service_ids,GROUP_CONCAT(s.title,'، ') AS services FROM contact_entities c LEFT JOIN contact_services cs ON cs.contact_id=c.id LEFT JOIN service_catalog s ON s.id=cs.service_id WHERE c.active=1 GROUP BY c.id ORDER BY c.entity_group,c.display_name").all(),
			env.DB.prepare("SELECT * FROM service_catalog WHERE active=1 ORDER BY sort_order,title").all(),
			workOrderQuery.all(), reportQuery.all(),
			env.DB.prepare("SELECT i.*,src.part_number,src.location_label,src.supplier_contact_id FROM inventory_items i LEFT JOIN inventory_item_sources src ON src.item_id=i.id ORDER BY i.name").all(),
			env.DB.prepare("SELECT m.*,i.name AS item_name,i.unit,v.name AS vehicle_name FROM inventory_movements m JOIN inventory_items i ON i.id=m.item_id LEFT JOIN vehicles v ON v.id=m.vehicle_id ORDER BY m.created_at DESC,m.id DESC LIMIT 80").all()
		]);
		return Response.json({ profile, vehicles: vehicles.results, contacts: contacts.results, services: services.results, workOrders: workOrders.results, reports: reports.results, inventory: inventory.results, inventoryMovements: inventoryMovements.results }, { headers: { "cache-control": "no-store" } });
	}
	if (url.pathname === "/api/operations/work-orders" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return forbidden("اجازه تعریف دستورکار ندارید");
		const payload = await request.json();
		const vehicleId = cleanText(payload.vehicleId, 40);
		const contractorContactId = cleanText(payload.contractorContactId, 80);
		const serviceId = cleanText(payload.serviceId, 80);
		const description = cleanText(payload.description, 1800);
		if (!vehicleId || !contractorContactId || !serviceId || !description) return Response.json({ error: "خودرو، خدمت، پیمانکار و شرح کار الزامی است" }, { status: 400 });
		const [vehicle, contractor, service, openMovement] = await Promise.all([
			env.DB.prepare("SELECT * FROM vehicles WHERE id=? AND sold=0").bind(vehicleId).first(),
			env.DB.prepare("SELECT * FROM contact_entities WHERE id=? AND active=1").bind(contractorContactId).first(),
			env.DB.prepare("SELECT * FROM service_catalog WHERE id=? AND active=1").bind(serviceId).first(),
			env.DB.prepare("SELECT id FROM vehicle_movements WHERE vehicle_id=? AND returned_at IS NULL ORDER BY id DESC LIMIT 1").bind(vehicleId).first()
		]);
		if (!vehicle) return Response.json({ error: "خودرو پیدا نشد یا فروخته شده است" }, { status: 404 });
		if (!contractor) return Response.json({ error: "پیمانکار پیدا نشد" }, { status: 404 });
		if (!service) return Response.json({ error: "خدمت انتخاب‌شده پیدا نشد" }, { status: 404 });
		if (openMovement) return Response.json({ error: "این خودرو یک خروج باز دارد؛ ابتدا بازگشت آن را ثبت کنید" }, { status: 409 });
		const contractorName = String(contractor.display_name);
		const dueAt = cleanText(payload.dueAt, 40) || null;
		const deliveredBy = cleanText(payload.deliveredBy, 120) || profile.fullName;
		const now = new Date().toISOString();
		let workOrder = null;
		let movement = null;
		try {
			workOrder = await env.DB.prepare("INSERT INTO work_orders (vehicle_id,contractor,service_type,description,assigned_by,delivered_by,due_at,status,notes,updated_at) VALUES (?,?,?,?,?,?,?,'ارجاع‌شده',?,?) RETURNING *").bind(vehicleId, contractorName, String(service.title), description, profile.fullName, deliveredBy, dueAt, cleanText(payload.notes, 1200) || null, now).first();
			movement = await env.DB.prepare("INSERT INTO vehicle_movements (vehicle_id,from_location,to_location,purpose,handed_to,moved_by,expected_return_at,returned_at) VALUES (?,?,?,?,?,?,?,NULL) RETURNING *").bind(vehicleId, vehicle.current_location || "داخل مجموعه", contractorName, description, contractorName, deliveredBy, dueAt).first();
			await env.DB.batch([
				env.DB.prepare("INSERT INTO work_order_links (work_order_id,contractor_contact_id,service_id,movement_id) VALUES (?,?,?,?)").bind(workOrder.id, contractorContactId, serviceId, movement.id),
				env.DB.prepare("INSERT INTO work_order_updates (work_order_id,status,progress_percent,note,next_follow_up_at,created_by) VALUES (?,'ارجاع‌شده',0,?,?,?)").bind(workOrder.id, cleanText(payload.notes, 1200) || "دستورکار ایجاد و خودرو تحویل شد", dueAt, profile.fullName),
				env.DB.prepare("UPDATE vehicles SET lifecycle_stage='آماده‌سازی',status='نزد پیمانکار',status_tone='amber',current_location=?,current_responsible=?,open_action=?,follow_up_at=?,updated_at=? WHERE id=?").bind(contractorName, contractorName, description, dueAt || "بدون مهلت", now, vehicleId),
				env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "ایجاد دستورکار و تحویل خودرو", "work_order", String(workOrder.id), JSON.stringify(vehicle), JSON.stringify({ workOrder, movement, contractorContactId, serviceId }))
			]);
		} catch (error) {
			if (movement?.id) await env.DB.prepare("DELETE FROM vehicle_movements WHERE id=?").bind(movement.id).run().catch(() => {});
			if (workOrder?.id) await env.DB.prepare("DELETE FROM work_orders WHERE id=?").bind(workOrder.id).run().catch(() => {});
			throw error;
		}
		return Response.json({ workOrder, movement }, { status: 201 });
	}
	const operationWorkOrderMatch = url.pathname.match(/^\/api\/operations\/work-orders\/(\d+)$/);
	if (operationWorkOrderMatch && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		const id = Number(operationWorkOrderMatch[1]);
		const workOrder = await env.DB.prepare(`SELECT w.*,v.name AS vehicle_name,v.plate,v.current_location,v.current_responsible,
			l.contractor_contact_id,l.service_id,l.movement_id,COALESCE(c.display_name,w.contractor) AS contractor_display_name,COALESCE(s.title,w.service_type) AS service_title,
			(SELECT u.progress_percent FROM work_order_updates u WHERE u.work_order_id=w.id ORDER BY u.id DESC LIMIT 1) AS progress_percent
			FROM work_orders w JOIN vehicles v ON v.id=w.vehicle_id LEFT JOIN work_order_links l ON l.work_order_id=w.id LEFT JOIN contact_entities c ON c.id=l.contractor_contact_id LEFT JOIN service_catalog s ON s.id=l.service_id WHERE w.id=?`).bind(id).first();
		if (!workOrder) return Response.json({ error: "دستورکار پیدا نشد" }, { status: 404 });
		if (!profile.canViewAllVehicles && workOrder.contractor !== profile.fullName && workOrder.delivered_by !== profile.fullName) return forbidden("دسترسی به این دستورکار مجاز نیست");
		const [updates, qualityChecks, files] = await Promise.all([
			env.DB.prepare("SELECT * FROM work_order_updates WHERE work_order_id=? ORDER BY id DESC LIMIT 80").bind(id).all(),
			env.DB.prepare("SELECT * FROM quality_checks WHERE work_order_id=? ORDER BY id DESC LIMIT 20").bind(id).all(),
			env.DB.prepare("SELECT id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE entity_type='work_order' AND entity_id=? ORDER BY created_at DESC").bind(String(id)).all()
		]);
		return Response.json({ workOrder, updates: updates.results, qualityChecks: qualityChecks.results, files: files.results });
	}
	if (operationWorkOrderMatch && request.method === "PATCH") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		const id = Number(operationWorkOrderMatch[1]);
		const workOrder = await env.DB.prepare("SELECT * FROM work_orders WHERE id=?").bind(id).first();
		if (!workOrder) return Response.json({ error: "دستورکار پیدا نشد" }, { status: 404 });
		if (!profile.canManageTasks && workOrder.contractor !== profile.fullName && workOrder.delivered_by !== profile.fullName) return forbidden("اجازه ثبت پیشرفت این دستورکار را ندارید");
		const payload = await request.json();
		const allowed = ["پذیرش‌شده","در حال انجام","متوقف/نیازمند تصمیم","منتظر قطعه","آماده تحویل","بازگشته به مجموعه","نیازمند اصلاح","لغوشده"];
		const status = cleanText(payload.status, 60);
		if (!allowed.includes(status)) return Response.json({ error: "وضعیت دستورکار نامعتبر است" }, { status: 400 });
		if (!canUseOperations(profile) && !["پذیرش‌شده","در حال انجام","متوقف/نیازمند تصمیم","منتظر قطعه","آماده تحویل"].includes(status)) return forbidden("کارمند فقط می‌تواند پیشرفت دستورکار مرتبط با خود را ثبت کند");
		const progressRaw = numberOrNull(payload.progressPercent);
		const progress = progressRaw === null ? null : Math.min(100, Math.max(0, Math.round(progressRaw)));
		const note = cleanText(payload.note, 1600);
		if (!note) return Response.json({ error: "شرح پیگیری الزامی است" }, { status: 400 });
		const nextFollowUpAt = cleanText(payload.nextFollowUpAt, 40) || null;
		const now = new Date().toISOString();
		const statements = [
			env.DB.prepare("UPDATE work_orders SET status=?,due_at=COALESCE(?,due_at),updated_at=? WHERE id=?").bind(status, nextFollowUpAt, now, id),
			env.DB.prepare("INSERT INTO work_order_updates (work_order_id,status,progress_percent,note,next_follow_up_at,created_by) VALUES (?,?,?,?,?,?)").bind(id, status, progress, note, nextFollowUpAt, profile.fullName),
			env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "ثبت پیشرفت دستورکار", "work_order", String(id), JSON.stringify(workOrder), JSON.stringify({ status, progress, note, nextFollowUpAt }))
		];
		if (status === "بازگشته به مجموعه") {
			const movement = await env.DB.prepare("SELECT id FROM vehicle_movements WHERE vehicle_id=? AND returned_at IS NULL ORDER BY id DESC LIMIT 1").bind(workOrder.vehicle_id).first();
			if (!movement) return Response.json({ error: "خروج بازی برای ثبت بازگشت این خودرو وجود ندارد" }, { status: 409 });
			statements.push(env.DB.prepare("UPDATE vehicle_movements SET returned_at=? WHERE id=?").bind(now, movement.id));
			statements.push(env.DB.prepare("UPDATE vehicles SET status='داخل مجموعه',status_tone='green',current_location='داخل مجموعه',current_responsible=?,open_action='کنترل کیفیت کار انجام‌شده',follow_up_at='امروز',updated_at=? WHERE id=?").bind(profile.fullName, now, workOrder.vehicle_id));
		} else if (status === "آماده تحویل") statements.push(env.DB.prepare("UPDATE vehicles SET open_action='آماده تحویل از پیمانکار',follow_up_at=?,updated_at=? WHERE id=?").bind(nextFollowUpAt || "امروز", now, workOrder.vehicle_id));
		else if (status === "منتظر قطعه") statements.push(env.DB.prepare("UPDATE vehicles SET status='منتظر قطعه',status_tone='amber',open_action=?,follow_up_at=?,updated_at=? WHERE id=?").bind(note, nextFollowUpAt || "بدون مهلت", now, workOrder.vehicle_id));
		else statements.push(env.DB.prepare("UPDATE vehicles SET open_action=?,follow_up_at=?,updated_at=? WHERE id=?").bind(note, nextFollowUpAt || workOrder.due_at || "بدون مهلت", now, workOrder.vehicle_id));
		await env.DB.batch(statements);
		return Response.json({ ok: true, status, progressPercent: progress });
	}
	const qualityMatch = url.pathname.match(/^\/api\/operations\/work-orders\/(\d+)\/quality$/);
	if (qualityMatch && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return forbidden("کنترل کیفیت فقط توسط نقش مجاز ثبت می‌شود");
		const id = Number(qualityMatch[1]);
		const workOrder = await env.DB.prepare("SELECT * FROM work_orders WHERE id=?").bind(id).first();
		if (!workOrder) return Response.json({ error: "دستورکار پیدا نشد" }, { status: 404 });
		const payload = await request.json();
		const result = cleanText(payload.result, 60);
		if (!["تأیید نهایی","نیازمند اصلاح"].includes(result)) return Response.json({ error: "نتیجه کنترل کیفیت نامعتبر است" }, { status: 400 });
		const checklist = Array.isArray(payload.checklist) ? payload.checklist.slice(0, 20).map((item) => ({ title: cleanText(item?.title, 160), checked: Boolean(item?.checked) })) : [];
		if (result === "تأیید نهایی" && checklist.some((item) => !item.checked)) return Response.json({ error: "برای تأیید نهایی، همه موارد چک‌لیست باید کنترل شوند" }, { status: 400 });
		const notes = cleanText(payload.notes, 1600) || null;
		const now = new Date().toISOString();
		await env.DB.batch([
			env.DB.prepare("INSERT INTO quality_checks (work_order_id,result,checklist_json,notes,checked_by) VALUES (?,?,?,?,?)").bind(id, result, JSON.stringify(checklist), notes, profile.fullName),
			env.DB.prepare("UPDATE work_orders SET status=?,quality_status=?,notes=COALESCE(?,notes),updated_at=? WHERE id=?").bind(result, result === "تأیید نهایی" ? "تأییدشده" : "ردشده/نیازمند اصلاح", notes, now, id),
			env.DB.prepare("INSERT INTO work_order_updates (work_order_id,status,progress_percent,note,created_by) VALUES (?,?,?,?,?)").bind(id, result, result === "تأیید نهایی" ? 100 : null, notes || "کنترل کیفیت ثبت شد", profile.fullName),
			env.DB.prepare("UPDATE vehicles SET status=?,status_tone=?,current_location='داخل مجموعه',current_responsible=?,open_action=?,follow_up_at=?,updated_at=? WHERE id=?").bind(result === "تأیید نهایی" ? "در حال آماده‌سازی" : "نیازمند اصلاح", result === "تأیید نهایی" ? "blue" : "red", profile.fullName, result === "تأیید نهایی" ? "دستورکار تأیید شد؛ بررسی کار بعدی" : "بازگشت برای اصلاح دستورکار", result === "تأیید نهایی" ? "بدون مهلت" : "امروز", now, workOrder.vehicle_id),
			env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json,requires_approval) VALUES (?,?,?,?,?,?,?)").bind(profile.fullName, "ثبت کنترل کیفیت دستورکار", "work_order", String(id), JSON.stringify(workOrder), JSON.stringify({ result, checklist, notes }), Number(result === "نیازمند اصلاح"))
		]);
		return Response.json({ ok: true, result }, { status: 201 });
	}
	if (url.pathname === "/api/operations/inventory-items" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return forbidden("اجازه تعریف قلم انبار ندارید");
		const payload = await request.json();
		const name = cleanText(payload.name, 160);
		const unit = cleanText(payload.unit, 30) || "عدد";
		const quantity = numberOrNull(payload.quantity) ?? 0;
		const minimum = numberOrNull(payload.minimumQuantity) ?? 0;
		if (!name || quantity < 0 || minimum < 0) return Response.json({ error: "نام و مقادیر معتبر قلم انبار الزامی است" }, { status: 400 });
		if (await env.DB.prepare("SELECT id FROM inventory_items WHERE trim(lower(name))=trim(lower(?))").bind(name).first()) return Response.json({ error: "قلمی با همین نام وجود دارد؛ برای جلوگیری از ادغام، نام دقیق‌تری وارد کنید" }, { status: 409 });
		const item = await env.DB.prepare("INSERT INTO inventory_items (name,unit,quantity,minimum_quantity) VALUES (?,?,?,?) RETURNING *").bind(name, unit, quantity, minimum).first();
		await env.DB.batch([
			env.DB.prepare("INSERT INTO inventory_item_sources (item_id,part_number,location_label,notes) VALUES (?,?,?,?)").bind(item.id, cleanText(payload.partNumber, 100) || null, cleanText(payload.locationLabel, 120) || null, cleanText(payload.notes, 800) || null),
			env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "تعریف قلم انبار", "inventory_item", String(item.id), JSON.stringify(item))
		]);
		return Response.json({ item }, { status: 201 });
	}

	if (url.pathname === "/api/compliance/bootstrap" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile)) return forbidden("دسترسی به اسناد عملیاتی مجاز نیست");
		const vehicleQuery = profile.canViewAllVehicles ? env.DB.prepare("SELECT id,name,plate,status,current_responsible,insurance_expires_at FROM vehicles WHERE sold=0 ORDER BY updated_at DESC") : env.DB.prepare("SELECT id,name,plate,status,current_responsible,insurance_expires_at FROM vehicles WHERE sold=0 AND current_responsible=? ORDER BY updated_at DESC").bind(profile.fullName);
		const documentQuery = profile.canViewAllVehicles ? env.DB.prepare("SELECT d.* FROM vehicle_documents d JOIN vehicles v ON v.id=d.vehicle_id WHERE v.sold=0 ORDER BY d.created_at DESC,d.id DESC LIMIT 300") : env.DB.prepare("SELECT d.* FROM vehicle_documents d JOIN vehicles v ON v.id=d.vehicle_id WHERE v.sold=0 AND v.current_responsible=? ORDER BY d.created_at DESC,d.id DESC LIMIT 200").bind(profile.fullName);
		const policyQuery = profile.canViewAllVehicles ? env.DB.prepare("SELECT p.* FROM insurance_policies p JOIN vehicles v ON v.id=p.vehicle_id WHERE v.sold=0 ORDER BY p.expires_at ASC,p.id DESC LIMIT 300") : env.DB.prepare("SELECT p.* FROM insurance_policies p JOIN vehicles v ON v.id=p.vehicle_id WHERE v.sold=0 AND v.current_responsible=? ORDER BY p.expires_at ASC,p.id DESC LIMIT 200").bind(profile.fullName);
		const obligationQuery = profile.canViewAllVehicles ? env.DB.prepare("SELECT o.* FROM legal_obligations o JOIN vehicles v ON v.id=o.vehicle_id WHERE v.sold=0 ORDER BY CASE WHEN o.status IN ('تسویه‌شده','لغوشده') THEN 1 ELSE 0 END,o.due_at ASC,o.id DESC LIMIT 300") : env.DB.prepare("SELECT o.* FROM legal_obligations o JOIN vehicles v ON v.id=o.vehicle_id WHERE v.sold=0 AND v.current_responsible=? ORDER BY CASE WHEN o.status IN ('تسویه‌شده','لغوشده') THEN 1 ELSE 0 END,o.due_at ASC,o.id DESC LIMIT 200").bind(profile.fullName);
		const attachmentQuery = profile.canViewAllVehicles ? env.DB.prepare("SELECT a.id,a.entity_type,a.entity_id,a.vehicle_id,a.file_name,a.content_type,a.size_bytes,a.uploaded_by,a.created_at FROM attachments a WHERE a.entity_type IN ('vehicle_document','insurance_policy') ORDER BY a.created_at DESC LIMIT 800") : env.DB.prepare("SELECT a.id,a.entity_type,a.entity_id,a.vehicle_id,a.file_name,a.content_type,a.size_bytes,a.uploaded_by,a.created_at FROM attachments a JOIN vehicles v ON v.id=a.vehicle_id WHERE a.entity_type IN ('vehicle_document','insurance_policy') AND v.current_responsible=? ORDER BY a.created_at DESC LIMIT 500").bind(profile.fullName);
		const [vehicles, documents, policies, obligations, attachments] = await Promise.all([vehicleQuery.all(), documentQuery.all(), policyQuery.all(), obligationQuery.all(), attachmentQuery.all()]);
		const obligationRows = obligations.results.map((row) => profile.canViewFinancial ? row : { ...row, amount_rial: null });
		return Response.json({ profile, vehicles: vehicles.results, documents: documents.results, policies: policies.results, obligations: obligationRows, attachments: attachments.results }, { headers: { "cache-control": "no-store" } });
	}
	if (url.pathname === "/api/compliance/documents" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return forbidden("اجازه ثبت مدارک خودرو ندارید");
		const payload = await request.json();
		const vehicleId = cleanText(payload.vehicleId, 40);
		const documentType = cleanText(payload.documentType, 80);
		const status = cleanText(payload.status, 50) || "نیازمند پیگیری";
		if (!vehicleId || !documentType) return Response.json({ error: "خودرو و نوع مدرک الزامی است" }, { status: 400 });
		if (!await env.DB.prepare("SELECT id FROM vehicles WHERE id=? AND sold=0").bind(vehicleId).first()) return Response.json({ error: "خودرو پیدا نشد" }, { status: 404 });
		const allowedStatuses = ["موجود","ناقص","منقضی","تحویل‌نشده","نیازمند پیگیری","نامشخص"];
		if (!allowedStatuses.includes(status)) return Response.json({ error: "وضعیت مدرک نامعتبر است" }, { status: 400 });
		const issuedAt = cleanText(payload.issuedAt, 30) || null;
		const expiresAt = cleanText(payload.expiresAt, 30) || null;
		if (expiresAt && Number.isNaN(new Date(expiresAt).getTime())) return Response.json({ error: "تاریخ انقضای مدرک نامعتبر است" }, { status: 400 });
		const document = await env.DB.prepare("INSERT INTO vehicle_documents (vehicle_id,document_type,status,document_number,issued_at,expires_at,notes,confidence,review_status,created_by) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING *").bind(vehicleId, documentType, status, cleanText(payload.documentNumber, 120) || null, issuedAt, expiresAt, cleanText(payload.notes, 1200) || null, cleanText(payload.confidence, 50) || "باز/نیازمند بررسی", cleanText(payload.reviewStatus, 50) || "نیازمند بررسی", profile.fullName).first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json,requires_approval) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "ثبت مدرک خودرو", "vehicle_document", String(document.id), JSON.stringify(document), Number(status !== "موجود")).run();
		return Response.json({ document }, { status: 201 });
	}
	if (url.pathname === "/api/compliance/insurance" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks) return forbidden("اجازه ثبت بیمه‌نامه ندارید");
		const payload = await request.json();
		const vehicleId = cleanText(payload.vehicleId, 40);
		const expiresAt = cleanText(payload.expiresAt, 30);
		if (!vehicleId || !expiresAt || Number.isNaN(new Date(expiresAt).getTime())) return Response.json({ error: "خودرو و تاریخ پایان معتبر الزامی است" }, { status: 400 });
		if (!await env.DB.prepare("SELECT id FROM vehicles WHERE id=? AND sold=0").bind(vehicleId).first()) return Response.json({ error: "خودرو پیدا نشد" }, { status: 404 });
		const policyType = cleanText(payload.policyType, 60) || "شخص ثالث";
		const status = cleanText(payload.status, 50) || "معتبر";
		const policy = await env.DB.prepare("INSERT INTO insurance_policies (vehicle_id,policy_type,insurer,policy_number,starts_at,expires_at,status,notes,created_by) VALUES (?,?,?,?,?,?,?,?,?) RETURNING *").bind(vehicleId, policyType, cleanText(payload.insurer, 100) || null, cleanText(payload.policyNumber, 120) || null, cleanText(payload.startsAt, 30) || null, expiresAt, status, cleanText(payload.notes, 1200) || null, profile.fullName).first();
		const statements = [
			env.DB.prepare("UPDATE vehicles SET insurance_expires_at=?,updated_at=? WHERE id=?").bind(expiresAt, new Date().toISOString(), vehicleId),
			env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName, "ثبت بیمه‌نامه خودرو", "insurance_policy", String(policy.id), JSON.stringify(policy))
		];
		const reminderDate = new Date(expiresAt);
		reminderDate.setDate(reminderDate.getDate() - 10);
		if (!Number.isNaN(reminderDate.getTime()) && reminderDate.getTime() > Date.now()) statements.push(env.DB.prepare("INSERT INTO operational_reminders (entity_type,entity_id,reminder_type,due_at,assigned_to,status,payload_json) VALUES ('insurance_policy',?,'یادآوری انقضای بیمه',?,?,'فعال',?)").bind(String(policy.id), reminderDate.toISOString(), profile.fullName, JSON.stringify({ vehicleId, expiresAt, policyType })));
		await env.DB.batch(statements);
		return Response.json({ policy }, { status: 201 });
	}
	if (url.pathname === "/api/compliance/obligations" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks && !profile.canViewFinancial) return forbidden("اجازه ثبت تعهد ندارید");
		const payload = await request.json();
		const vehicleId = cleanText(payload.vehicleId, 40);
		const obligationType = cleanText(payload.obligationType, 100);
		if (!vehicleId || !obligationType) return Response.json({ error: "خودرو و نوع تعهد الزامی است" }, { status: 400 });
		if (!await env.DB.prepare("SELECT id FROM vehicles WHERE id=? AND sold=0").bind(vehicleId).first()) return Response.json({ error: "خودرو پیدا نشد" }, { status: 404 });
		const allowedStatuses = ["باز","در حال پیگیری","تسویه‌شده","لغوشده"];
		const status = cleanText(payload.status, 50) || "باز";
		if (!allowedStatuses.includes(status)) return Response.json({ error: "وضعیت تعهد نامعتبر است" }, { status: 400 });
		const amount = profile.canViewFinancial ? numberOrNull(payload.amountRial) : null;
		if (amount !== null && amount < 0) return Response.json({ error: "مبلغ نامعتبر است" }, { status: 400 });
		const obligation = await env.DB.prepare("INSERT INTO legal_obligations (vehicle_id,obligation_type,amount_rial,responsible_person,due_at,status,notes,created_by) VALUES (?,?,?,?,?,?,?,?) RETURNING *").bind(vehicleId, obligationType, amount, cleanText(payload.responsiblePerson, 120) || null, cleanText(payload.dueAt, 30) || null, status, cleanText(payload.notes, 1200) || null, profile.fullName).first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json,requires_approval) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "ثبت دین یا تعهد قانونی", "legal_obligation", String(obligation.id), JSON.stringify(obligation), Number(status === "باز")).run();
		return Response.json({ obligation: profile.canViewFinancial ? obligation : { ...obligation, amount_rial: null } }, { status: 201 });
	}
	const complianceObligationMatch = url.pathname.match(/^\/api\/compliance\/obligations\/(\d+)$/);
	if (complianceObligationMatch && request.method === "PATCH") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks && !profile.canViewFinancial) return forbidden("اجازه تغییر وضعیت تعهد ندارید");
		const id = Number(complianceObligationMatch[1]);
		const before = await env.DB.prepare("SELECT * FROM legal_obligations WHERE id=?").bind(id).first();
		if (!before) return Response.json({ error: "تعهد پیدا نشد" }, { status: 404 });
		const status = cleanText((await request.json()).status, 50);
		if (!["باز","در حال پیگیری","تسویه‌شده","لغوشده"].includes(status)) return Response.json({ error: "وضعیت تعهد نامعتبر است" }, { status: 400 });
		await env.DB.batch([
			env.DB.prepare("UPDATE legal_obligations SET status=?,updated_at=? WHERE id=?").bind(status, new Date().toISOString(), id),
			env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName, "تغییر وضعیت تعهد", "legal_obligation", String(id), JSON.stringify(before), JSON.stringify({ status }))
		]);
		return Response.json({ ok: true, status });
	}

	if (url.pathname === "/api/voice-notes" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB); if (!profile) return unauthorized();
		if (!["pejman","mobin"].includes(profile.id)) return forbidden("دسترسی به دفتر صوتی مدیر مجاز نیست");
		const notes = await env.DB.prepare("SELECT id,file_name,content_type,size_bytes,duration_seconds,transcript,ai_status,error_message,uploaded_by,created_at FROM voice_notes ORDER BY created_at DESC LIMIT 80").all();
		const proposals = await env.DB.prepare("SELECT id,voice_note_id,sequence_no,action_type,title,summary,data_json,confidence,status,questions_json,created_entity_type,created_entity_id,created_at FROM voice_proposals ORDER BY created_at DESC,sequence_no ASC LIMIT 300").all();
		return Response.json({notes:notes.results,proposals:proposals.results},{headers:{"cache-control":"no-store"}});
	}
	if (url.pathname === "/api/voice-notes" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB); if (!profile) return unauthorized();
		if (!["pejman","mobin"].includes(profile.id)) return forbidden("ثبت صوت مدیر برای این حساب فعال نیست");
		if (!env.BUCKET) return Response.json({error:"فضای امن فایل برای ذخیره صدا فعال نیست"},{status:503});
		if (Number(request.headers.get("content-length")||0) > 22*1024*1024) return Response.json({error:"حجم ویس بیش از ۲۰ مگابایت است"},{status:413});
		const form = await request.formData(); const file=form.get("audio"); const duration=numberOrNull(form.get("durationSeconds"));
		if (!(file instanceof File) || !file.type.startsWith("audio/")) return Response.json({error:"فایل صوتی معتبر ارسال نشده است"},{status:400});
		if (file.size > 20*1024*1024) return Response.json({error:"حداکثر حجم هر ویس ۲۰ مگابایت است"},{status:400});
		const id=crypto.randomUUID(); const safe=(file.name||"voice.webm").replace(/[^\p{L}\p{N}._-]+/gu,"-").slice(-90); const day=tehranISODate().replaceAll("-","/"); const objectKey=`voice/${day}/${profile.id}/${id}-${safe}`;
		const buf=await file.arrayBuffer();
		await env.BUCKET.put(objectKey,buf,{httpMetadata:{contentType:file.type||"audio/webm"},customMetadata:{voiceNoteId:id,uploadedBy:profile.id,source:"parsacar-manager-voice"}});
		const initialAiStatus = env.AI ? "در حال پردازش" : "نیازمند متن دستی";
		await env.DB.prepare("INSERT INTO voice_notes (id,object_key,file_name,content_type,size_bytes,duration_seconds,uploaded_by,ai_status) VALUES (?,?,?,?,?,?,?,?)").bind(id,objectKey,file.name||"voice",file.type||"audio/webm",file.size,duration,profile.fullName,initialAiStatus).run();
		if (!env.AI) return Response.json({note:{id,fileName:file.name,contentType:file.type,sizeBytes:file.size,durationSeconds:duration,transcript:"",aiStatus:"نیازمند متن دستی"},proposals:[],warning:"فایل خام ذخیره شد. اتصال تبدیل خودکار صدا در این محیط فعال نیست؛ متن را در کادر بنویسید و «تحلیل دوباره» را بزنید."},{status:201});
		try {
			if (file.size > 12*1024*1024) throw new Error("فایل خام ذخیره شد، اما برای تبدیل مستقیم خیلی بزرگ است؛ ویس را کوتاه‌تر بفرستید.");
			const base64=Buffer.from(buf).toString("base64");
			const whisper=await env.AI.run("@cf/openai/whisper-large-v3-turbo",{audio:base64,task:"transcribe",language:"fa",vad_filter:true,beam_size:8,condition_on_previous_text:true,no_speech_threshold:0.45,compression_ratio_threshold:2.4,log_prob_threshold:-1,hallucination_silence_threshold:1,initial_prompt:"متن دقیق یک گزارش فارسی در مجموعه خودرویی پارساکار است. واژگان رایج: پارساکار، پژمان آقمیان، مبین داس‌دار، علیرضا محمودی، زهرا نوعی، داریوش سعادتی، امیر ذوالفقاری، ابوالفضل شاهرخی، یوسف ذوالفقاری، مسلم رضایی چگینی، نیسان پیکاپ، KMC T9، KMC T8، پلاک ایران، برگ سبز، بیمه‌نامه، قولنامه، تومان، ریال، میلیارد و میلیون. عدد، پلاک، نام شخص و واحد پول را دقیق و بدون خلاصه‌سازی بنویس."});
			const transcript=voiceTextFromWhisper(whisper); if(!transcript) throw new Error("متن قابل استفاده از صدا استخراج نشد");
			const extracted=await analyzeVoiceTranscript(env,profile,transcript);
			const saved=await saveVoiceProposals(env.DB,id,profile,extracted);
			await env.DB.prepare("UPDATE voice_notes SET transcript=?,ai_status='آماده تأیید',processed_at=CURRENT_TIMESTAMP,error_message=NULL WHERE id=?").bind(transcript,id).run();
			await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json,requires_approval) VALUES (?,?,?,?,?,1)").bind(profile.fullName,"ثبت و تحلیل فایل صوتی مدیر","voice_note",id,JSON.stringify({transcript,proposalCount:saved.length})).run();
			return Response.json({note:{id,fileName:file.name,contentType:file.type,sizeBytes:file.size,durationSeconds:duration,transcript,aiStatus:"آماده تأیید"},proposals:saved},{status:201});
		} catch(e) {
			const msg=e instanceof Error?e.message:String(e); await env.DB.prepare("UPDATE voice_notes SET ai_status='خطای پردازش',error_message=?,processed_at=CURRENT_TIMESTAMP WHERE id=?").bind(msg,id).run();
			return Response.json({note:{id,fileName:file.name,contentType:file.type,sizeBytes:file.size,aiStatus:"خطای پردازش",errorMessage:msg},proposals:[],warning:"فایل خام با موفقیت ذخیره شده است."},{status:201});
		}
	}
	if (url.pathname.startsWith("/api/voice-notes/") && url.pathname.endsWith("/audio") && request.method === "GET") {
		const profile=await currentProfile(request,env.DB); if(!profile) return unauthorized(); if(!["pejman","mobin"].includes(profile.id)) return forbidden();
		const id=decodeURIComponent(url.pathname.slice(17,-6)); const meta=await env.DB.prepare("SELECT object_key,file_name,content_type FROM voice_notes WHERE id=?").bind(id).first(); if(!meta) return new Response("صدا پیدا نشد",{status:404}); const obj=await env.BUCKET.get(String(meta.object_key)); if(!obj) return new Response("صدا پیدا نشد",{status:404}); const h=new Headers(); obj.writeHttpMetadata(h); h.set("content-type",String(meta.content_type)); h.set("content-disposition",`inline; filename*=UTF-8''${encodeURIComponent(String(meta.file_name))}`); h.set("cache-control","private, max-age=60"); return new Response(obj.body,{headers:h});
	}
	if (url.pathname.startsWith("/api/voice-notes/") && url.pathname.endsWith("/reanalyze") && request.method === "POST") {
		const profile=await currentProfile(request,env.DB); if(!profile) return unauthorized(); if(!["pejman","mobin"].includes(profile.id)) return forbidden();
		const id=decodeURIComponent(url.pathname.slice(17,-10)); const body=await request.json(); const note=await env.DB.prepare("SELECT transcript FROM voice_notes WHERE id=?").bind(id).first(); if(!note) return Response.json({error:"ویس پیدا نشد"},{status:404}); const transcript=cleanText(body.transcript,4000)||cleanText(note.transcript,4000); if(!transcript) return Response.json({error:"متن اصلاح‌شده ویس نمی‌تواند خالی باشد"},{status:400}); const correction=cleanText(body.correction,1500); const proposals=await analyzeVoiceTranscript(env,profile,transcript,correction); const saved=await saveVoiceProposals(env.DB,id,profile,proposals); await env.DB.prepare("UPDATE voice_notes SET transcript=?,ai_status='آماده تأیید',error_message=NULL,processed_at=CURRENT_TIMESTAMP WHERE id=?").bind(transcript,id).run(); await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json,requires_approval) VALUES (?,?,?,?,?,1)").bind(profile.fullName,"اصلاح متن و تحلیل دوباره صدای مدیر","voice_note",id,JSON.stringify({transcript,correction,proposalCount:saved.length})).run(); return Response.json({transcript,proposals:saved});
	}
	if (url.pathname.startsWith("/api/voice-proposals/") && request.method === "POST") {
		const profile=await currentProfile(request,env.DB); if(!profile) return unauthorized(); if(!["pejman","mobin"].includes(profile.id)) return forbidden();
		const parts=url.pathname.split("/").filter(Boolean); const id=decodeURIComponent(parts[2]||""); const action=parts[3]||""; const proposal=await env.DB.prepare("SELECT * FROM voice_proposals WHERE id=?").bind(id).first(); if(!proposal) return Response.json({error:"پیشنهاد پیدا نشد"},{status:404});
		if(action==="reject") { await env.DB.prepare("UPDATE voice_proposals SET status='ردشده',approved_by=?,approved_at=CURRENT_TIMESTAMP WHERE id=?").bind(profile.fullName,id).run(); return Response.json({ok:true,status:"ردشده"}); }
		if(action==="confirm") { if(String(proposal.status)==="تأییدشده") return Response.json({ok:true,status:"تأییدشده",entityType:proposal.created_entity_type,entityId:proposal.created_entity_id}); try { const created=await applyVoiceProposal(env,profile,proposal); await env.DB.prepare("UPDATE voice_proposals SET status='تأییدشده',approved_by=?,approved_at=CURRENT_TIMESTAMP,created_entity_type=?,created_entity_id=? WHERE id=?").bind(profile.fullName,created.entityType,created.entityId,id).run(); return Response.json({ok:true,status:"تأییدشده",...created}); } catch(e){ return Response.json({error:e instanceof Error?e.message:String(e)},{status:409}); } }
	}

	if (url.pathname === "/api/pilot/metrics" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!isManager(profile)) return forbidden("شاخص‌های مدیریتی فقط برای مدیران مجاز است");
		const [vehicles, tasks, workOrders, reports, docs, insurance] = await Promise.all([
			env.DB.prepare("SELECT id,status,current_location,sold FROM vehicles").all(),
			env.DB.prepare("SELECT id,status,due_at,priority FROM tasks").all(),
			env.DB.prepare("SELECT id,status FROM work_orders").all(),
			env.DB.prepare("SELECT id,report_date FROM daily_reports").all(),
			env.DB.prepare("SELECT id,status FROM vehicle_documents").all(),
			env.DB.prepare("SELECT id,vehicle_id,expires_at,status FROM insurance_policies").all()
		]);
		const activeVehicles = vehicles.results.filter(v => !Number(v.sold));
		const inside = activeVehicles.filter(v => ["داخل مجموعه","حیاط نمایشگاه","کف نمایشگاه"].includes(String(v.current_location||""))).length;
		const outside = activeVehicles.length - inside;
		const openTaskStatuses = new Set(["باز","جدید","شروع‌شده","منتظر شخص","منتظر قطعه/تأیید","انجام‌شده منتظر بررسی","برگشت برای اصلاح"]);
		const openTasks = tasks.results.filter(t => openTaskStatuses.has(String(t.status))).length;
		const urgentTasks = tasks.results.filter(t => openTaskStatuses.has(String(t.status)) && String(t.priority)==="فوری").length;
		const activeWorkOrders = workOrders.results.filter(w => !["تکمیل‌شده","لغوشده","تأیید نهایی"].includes(String(w.status))).length;
		const today = tehranISODate();
		const todayReports = reports.results.filter(r => String(r.report_date||"").slice(0,10)===today).length;
		const missingDocs = docs.results.filter(d => !["موجود","تأییدشده"].includes(String(d.status))).length;
		const missingInsurance = activeVehicles.length - new Set(insurance.results.filter(i=>String(i.status)!=="منقضی").map(i=>String(i.vehicle_id||""))).size;
		return Response.json({metrics:{activeVehicles:activeVehicles.length,inside,outside,openTasks,urgentTasks,activeWorkOrders,todayReports,missingDocs,missingInsurance}}, {headers:{"cache-control":"no-store"}});
	}

	if (url.pathname === "/api/finance/bootstrap" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseFinance(profile)) return forbidden("دسترسی مالی ندارید");
		const [transactions, vehicles, contacts, attachments] = await Promise.all([
			env.DB.prepare("SELECT f.*,v.name AS vehicle_name,v.plate FROM finance_transactions f LEFT JOIN vehicles v ON v.id=f.vehicle_id ORDER BY f.occurred_at DESC,f.id DESC LIMIT 500").all(),
			env.DB.prepare("SELECT id,name,plate,status,current_location FROM vehicles ORDER BY sold ASC,updated_at DESC").all(),
			env.DB.prepare("SELECT id,display_name,entity_group,mobile FROM contact_entities WHERE active=1 ORDER BY display_name LIMIT 500").all(),
			env.DB.prepare("SELECT id,entity_id,file_name,content_type,size_bytes,uploaded_by,created_at FROM attachments WHERE entity_type='finance_transaction' ORDER BY created_at DESC LIMIT 1000").all()
		]);
		return Response.json({profile,transactions:transactions.results,vehicles:vehicles.results,contacts:contacts.results,attachments:attachments.results},{headers:{"cache-control":"no-store"}});
	}
	if (url.pathname === "/api/finance/transactions" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canViewFinancial) return forbidden("اجازه ثبت اطلاعات مالی ندارید");
		const payload = await request.json();
		const allowedTypes=["دریافت","پرداخت","انتقال داخلی","هزینه","تعهد/چک"];
		const type=cleanText(payload.transactionType,40);
		if (!allowedTypes.includes(type)) return Response.json({error:"نوع تراکنش نامعتبر است"},{status:400});
		const amount=numberOrNull(payload.amountRial);
		if (amount!==null && amount<0) return Response.json({error:"مبلغ نامعتبر است"},{status:400});
		const vehicleId=cleanText(payload.vehicleId,40)||null;
		if (vehicleId && !await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first()) return Response.json({error:"خودرو پیدا نشد"},{status:404});
		const occurredAt=cleanText(payload.occurredAt,40)||new Date().toISOString();
		const bankStatus=cleanText(payload.bankStatus,50)||"نیازمند تطبیق";
		if (!["نیازمند تطبیق","قطعی طبق بانک","تعهد/ثبت موقت","لغوشده"].includes(bankStatus)) return Response.json({error:"وضعیت بانکی نامعتبر است"},{status:400});
		if (type==="انتقال داخلی" && (!cleanText(payload.sourceAccount,160) || !cleanText(payload.destinationAccount,160))) return Response.json({error:"برای انتقال داخلی حساب مبدأ و مقصد الزامی است"},{status:400});
		const tx=await env.DB.prepare("INSERT INTO finance_transactions (transaction_type,amount_rial,vehicle_id,counterparty,source_account,destination_account,occurred_at,tracking_ref,bank_status,source_type,confidence,review_status,description,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *").bind(type,amount,vehicleId,cleanText(payload.counterparty,160)||null,cleanText(payload.sourceAccount,160)||null,cleanText(payload.destinationAccount,160)||null,occurredAt,cleanText(payload.trackingRef,160)||null,bankStatus,cleanText(payload.sourceType,80)||"ثبت دستی",cleanText(payload.confidence,50)||"باز/نیازمند بررسی",cleanText(payload.reviewStatus,50)||"نیازمند بررسی",cleanText(payload.description,1600)||null,profile.fullName,profile.fullName).first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json,requires_approval) VALUES (?,?,?,?,?,?)").bind(profile.fullName,"ثبت تراکنش مالی","finance_transaction",String(tx.id),JSON.stringify(tx),Number(bankStatus!=="قطعی طبق بانک")).run();
		return Response.json({transaction:tx},{status:201});
	}
	const financePatch=url.pathname.match(/^\/api\/finance\/transactions\/(\d+)$/);
	if (financePatch && request.method === "PATCH") {
		const profile=await currentProfile(request,env.DB);
		if(!profile) return unauthorized();
		if(!profile.canViewFinancial) return forbidden("اجازه ویرایش اطلاعات مالی ندارید");
		const id=Number(financePatch[1]);
		const before=await env.DB.prepare("SELECT * FROM finance_transactions WHERE id=?").bind(id).first();
		if(!before) return Response.json({error:"تراکنش پیدا نشد"},{status:404});
		const payload=await request.json();
		const allowedBank=["نیازمند تطبیق","قطعی طبق بانک","تعهد/ثبت موقت","لغوشده"];
		const allowedReview=["نیازمند بررسی","تأییدشده","ردشده"];
		const bankStatus=cleanText(payload.bankStatus,50)||String(before.bank_status);
		const reviewStatus=cleanText(payload.reviewStatus,50)||String(before.review_status);
		if(!allowedBank.includes(bankStatus)||!allowedReview.includes(reviewStatus)) return Response.json({error:"وضعیت نامعتبر است"},{status:400});
		const after=await env.DB.prepare("UPDATE finance_transactions SET bank_status=?,review_status=?,tracking_ref=?,description=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? RETURNING *").bind(bankStatus,reviewStatus,cleanText(payload.trackingRef,160)||before.tracking_ref,cleanText(payload.description,1600)||before.description,profile.fullName,id).first();
		await env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName,"کنترل/ویرایش تراکنش مالی","finance_transaction",String(id),JSON.stringify(before),JSON.stringify(after)).run();
		return Response.json({transaction:after});
	}

	if (url.pathname === "/api/assistant" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile) && !EMPLOYEE_IDS.has(profile.id)) return forbidden("دستیار عملیاتی برای این نقش فعال نیست");
		const message = cleanText((await request.json()).message, 1200);
		if (!message) return Response.json({ error: "سؤال را بنویسید" }, { status: 400 });
		const [vehicleRows, taskRows, workOrderRows, inventoryRows, financeRows, profitRows, historyRows] = await Promise.all([
			profile.canViewAllVehicles ? env.DB.prepare("SELECT id,name,plate,status,current_location,current_responsible,open_action,follow_up_at,insurance_expires_at FROM vehicles WHERE sold=0 ORDER BY updated_at DESC LIMIT 25").all() : env.DB.prepare("SELECT id,name,plate,status,current_location,current_responsible,open_action,follow_up_at,insurance_expires_at FROM vehicles WHERE current_responsible=? AND sold=0 ORDER BY updated_at DESC LIMIT 15").bind(profile.fullName).all(),
			profile.canViewAllTasks ? env.DB.prepare("SELECT id,title,vehicle_id,assignee,collaborator,due_at,priority,status FROM tasks WHERE status NOT IN ('تأییدشده','لغوشده') ORDER BY id DESC LIMIT 25").all() : env.DB.prepare("SELECT id,title,vehicle_id,assignee,collaborator,due_at,priority,status FROM tasks WHERE status NOT IN ('تأییدشده','لغوشده') AND (assignee=? OR collaborator=?) ORDER BY id DESC LIMIT 25").bind(profile.fullName,profile.fullName).all(),
			profile.canViewAllVehicles ? env.DB.prepare("SELECT id,vehicle_id,contractor,service_type,description,due_at,status FROM work_orders WHERE status NOT IN ('تکمیل‌شده','لغوشده') ORDER BY created_at DESC LIMIT 20").all() : env.DB.prepare("SELECT id,vehicle_id,contractor,service_type,description,due_at,status FROM work_orders WHERE contractor=? OR delivered_by=? ORDER BY created_at DESC LIMIT 15").bind(profile.fullName, profile.fullName).all(),
			canUseOperations(profile) ? env.DB.prepare("SELECT id,name,unit,quantity,minimum_quantity FROM inventory_items WHERE quantity<=minimum_quantity ORDER BY quantity LIMIT 12").all() : Promise.resolve({ results: [] }),
			profile.canViewFinancial ? env.DB.prepare("SELECT id,transaction_type,amount_rial,vehicle_id,counterparty,source_account,destination_account,occurred_at,tracking_ref,bank_status,review_status FROM finance_transactions WHERE bank_status='قطعی طبق بانک' AND review_status='تأییدشده' ORDER BY occurred_at DESC,id DESC LIMIT 40").all() : Promise.resolve({ results: [] }),
			profile.canViewFinancial ? env.DB.prepare("SELECT vehicle_id,vehicle_name,plate,purchase_price_rial,sale_base_rial,direct_cost_rial,provisional_profit_rial FROM vehicle_profit_summary_v19 ORDER BY vehicle_id LIMIT 40").all() : Promise.resolve({ results: [] }),
			env.DB.prepare("SELECT role,content FROM ai_messages WHERE person_id=? ORDER BY id DESC LIMIT 8").bind(profile.id).all()
		]);
		const context = {
			generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
			user: {
				name: profile.fullName,
				role: profile.role,
				accessLevel: profile.accessLevel
			},
			vehicles: vehicleRows.results,
			tasks: taskRows.results,
			workOrders: workOrderRows.results,
			lowStock: inventoryRows.results,
			confirmedBankTransactions: financeRows.results,
			provisionalVehicleProfit: profitRows.results
		};
		const system = `شما دستیار داخلی پارساکار هستید. فقط به فارسی، کوتاه، اجرایی و دقیق پاسخ دهید. پاسخ فقط بر اساس زمینه JSON باشد؛ اگر داده کافی نیست صریح بگویید ثبت نشده است و هیچ مبلغ، وضعیت یا تاریخ را حدس نزنید. در هر پاسخ نام بخش منبع را ذکر کنید؛ مانند پرونده خودرو، وظایف، دستورکار، موجودی، تراکنش قطعی بانک یا سود موقت. سود خودرو موقت است و فقط از قیمت خرید، مبنای فروش و هزینه مستقیم ثبت‌شده محاسبه شده؛ آن را با مانده بانک یکی ندانید. سطح دسترسی کاربر ${profile.accessLevel} است. ${profile.canViewFinancial ? "نمایش مالی فقط از confirmedBankTransactions و provisionalVehicleProfit مجاز است؛ ردیف نامطمئن را قطعی معرفی نکنید." : "افشای هر مبلغ خرید، فروش، هزینه یا اطلاعات مالی ممنوع است."} هیچ تغییری در سامانه انجام ندهید؛ فقط راهنمایی کنید و برای ثبت نهایی از کاربر بخواهید فرم مربوط را باز کند. زمینه: ${JSON.stringify(context)}`;
		const previous = historyRows.results.reverse().map((row) => ({
			role: String(row.role),
			content: String(row.content)
		}));
		let answer;
		if (env.AI) try {
			answer = aiResponseText(await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
				messages: [
					{
						role: "system",
						content: system
					},
					...previous,
					{
						role: "user",
						content: message
					}
				],
				max_tokens: 500,
				temperature: .2
			}));
		} catch (error) {
			console.error(JSON.stringify({
				event: "assistant_ai_failed",
				personId: profile.id,
				error: error instanceof Error ? error.message : String(error)
			}));
			answer = `در حال حاضر موتور هوش مصنوعی پاسخ نداد. ${taskRows.results.length ? `شما ${taskRows.results.length} وظیفه باز دارید.` : "وظیفه بازی ثبت نشده است."} لطفاً برای وضعیت خودرو، شناسه آن را در جست‌وجوی بالای صفحه وارد کنید.`;
		}
		else answer = `اتصال هوش مصنوعی در این محیط فعال نیست. ${taskRows.results.length ? `شما ${taskRows.results.length} وظیفه باز دارید.` : "وظیفه بازی ثبت نشده است."} سؤال را با شناسه خودرو مطرح کنید یا از فرم‌های ثبت سامانه استفاده کنید.`;
		await env.DB.batch([env.DB.prepare("INSERT INTO ai_messages (person_id,role,content) VALUES (?,'user',?)").bind(profile.id, message), env.DB.prepare("INSERT INTO ai_messages (person_id,role,content) VALUES (?,'assistant',?)").bind(profile.id, answer)]);
		return Response.json({
			answer,
				sources: {
				vehicles: vehicleRows.results.length,
				tasks: taskRows.results.length,
				workOrders: workOrderRows.results.length,
				confirmedBankTransactions: financeRows.results.length,
				provisionalVehicleProfit: profitRows.results.length
			},
			generatedAt: context.generatedAt
		});
	}
	if (url.pathname === "/api/attachments" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (Number(request.headers.get("content-length") || 0) > 16 * 1024 * 1024) return Response.json({ error: "حجم درخواست بیش از حد مجاز است" }, { status: 413 });
		const formData = await request.formData();
		const file = formData.get("file");
		const entityType = String(formData.get("entityType") || "");
		const entityId = String(formData.get("entityId") || "");
		let vehicleId = String(formData.get("vehicleId") || "") || null;
		const allowedEntityTypes = new Set(["task","report","work_order","vehicle_document","insurance_policy","finance_transaction","vehicle_intake_media"]);
		if (!(file instanceof File) || !entityId) return Response.json({ error: "فایل و شناسه رکورد الزامی است" }, { status: 400 });
		if (!allowedEntityTypes.has(entityType)) return Response.json({ error: "نوع مقصد فایل مجاز نیست" }, { status: 400 });
		if (entityType === "task") {
			const linked = await env.DB.prepare("SELECT assignee,collaborator,vehicle_id FROM tasks WHERE id=?").bind(entityId).first();
			if (!linked) return Response.json({ error: "وظیفه مقصد پیدا نشد" }, { status: 404 });
			if (!profile.canManageTasks && ![String(linked.assignee || ""), String(linked.collaborator || "")].includes(profile.fullName)) return forbidden("اجازه افزودن فایل به این وظیفه را ندارید");
			if (vehicleId && linked.vehicle_id && String(vehicleId) !== String(linked.vehicle_id)) return Response.json({ error: "خودروی فایل با وظیفه تطابق ندارد" }, { status: 409 });
			vehicleId = linked.vehicle_id ? String(linked.vehicle_id) : null;
		}
		if (entityType === "report") {
			const linked = await env.DB.prepare("SELECT reporter,vehicle_id FROM daily_reports WHERE id=?").bind(entityId).first();
			if (!linked) return Response.json({ error: "گزارش مقصد پیدا نشد" }, { status: 404 });
			if (!profile.canViewAllTasks && String(linked.reporter) !== profile.fullName) return forbidden("اجازه افزودن فایل به این گزارش را ندارید");
			if (vehicleId && linked.vehicle_id && String(vehicleId) !== String(linked.vehicle_id)) return Response.json({ error: "خودروی فایل با گزارش تطابق ندارد" }, { status: 409 });
			vehicleId = linked.vehicle_id ? String(linked.vehicle_id) : null;
		}
		if (entityType === "work_order") {
			const linked = await env.DB.prepare("SELECT vehicle_id,contractor,delivered_by FROM work_orders WHERE id=?").bind(entityId).first();
			if (!linked) return Response.json({ error: "دستورکار مقصد پیدا نشد" }, { status: 404 });
			if (!profile.canViewAllVehicles && ![String(linked.contractor || ""),String(linked.delivered_by || "")].includes(profile.fullName)) return forbidden("اجازه افزودن فایل به این دستورکار را ندارید");
			if (vehicleId && String(vehicleId) !== String(linked.vehicle_id)) return Response.json({ error: "خودروی فایل با دستورکار تطابق ندارد" }, { status: 409 });
			vehicleId = String(linked.vehicle_id);
		}
		if (entityType === "vehicle_intake_media") {
			if (!profile.canManageTasks && !profile.canRegisterVehicle) return forbidden("اجازه افزودن تصویر ورود خودرو ندارید");
			const linked = await env.DB.prepare("SELECT id,current_responsible FROM vehicles WHERE id=?").bind(entityId).first();
			if (!linked) return Response.json({ error: "خودروی مقصد پیدا نشد" }, { status: 404 });
			if (!profile.canViewAllVehicles && String(linked.current_responsible || "") !== profile.fullName) return forbidden("فقط تصاویر خودروی ثبت‌شده توسط خودتان قابل افزودن است");
			vehicleId = String(linked.id);
		}
		if (["vehicle_document","insurance_policy"].includes(entityType)) {
			if (!profile.canManageTasks && !profile.canManageDocuments) return forbidden("اجازه بارگذاری این مدرک را ندارید");
			const table = entityType === "vehicle_document" ? "vehicle_documents" : "insurance_policies";
			const linked = await env.DB.prepare(`SELECT vehicle_id FROM ${table} WHERE id=?`).bind(entityId).first();
			if (!linked) return Response.json({ error: "رکورد مقصد فایل پیدا نشد" }, { status: 404 });
			if (vehicleId && String(vehicleId) !== String(linked.vehicle_id)) return Response.json({ error: "خودروی فایل با رکورد مقصد تطابق ندارد" }, { status: 409 });
			vehicleId = String(linked.vehicle_id);
		}
		if (entityType === "finance_transaction") {
			if (!profile.canViewFinancial) return forbidden("دسترسی به اسناد مالی ندارید");
			const linked = await env.DB.prepare("SELECT vehicle_id FROM finance_transactions WHERE id=?").bind(entityId).first();
			if (!linked) return Response.json({error:"تراکنش مالی مقصد پیدا نشد"},{status:404});
			vehicleId = linked.vehicle_id ? String(linked.vehicle_id) : null;
		}
		if (file.size > 15 * 1024 * 1024) return Response.json({ error: "حداکثر حجم هر فایل ۱۵ مگابایت است" }, { status: 400 });
		const safeImageTypes = new Set(["image/jpeg","image/png","image/webp","image/heic","image/heif","image/gif"]);
		const safeAudioTypes = new Set(["audio/webm","audio/mp4","audio/mpeg","audio/wav","audio/x-wav","audio/x-m4a","audio/aac","audio/ogg"]);
		const isImage = safeImageTypes.has(String(file.type).toLowerCase());
		const isAudio = safeAudioTypes.has(String(file.type).toLowerCase());
		const isPdf = String(file.type).toLowerCase() === "application/pdf";
		if (!(isImage || isAudio || isPdf)) return Response.json({ error: "فقط عکس‌های امن (JPEG/PNG/WebP/HEIC/GIF)، صوت استاندارد یا PDF مجاز است" }, { status: 400 });
		if ((entityType === "vehicle_document" || entityType === "insurance_policy" || entityType === "finance_transaction" || entityType === "vehicle_intake_media") && isAudio) return Response.json({ error: "برای این نوع سند فقط عکس یا PDF مجاز است" }, { status: 400 });
		const id = crypto.randomUUID();
		const safeName = file.name.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 120) || "file";
		const objectKey = `${entityType}/${entityId}/${id}-${safeName}`;
		await env.BUCKET.put(objectKey, file.stream(), { httpMetadata: { contentType: file.type || "application/octet-stream" }, customMetadata: { uploadedBy: profile.id, vehicleId: vehicleId || "" } });
		await env.DB.prepare("INSERT INTO attachments (id,entity_type,entity_id,vehicle_id,object_key,file_name,content_type,size_bytes,uploaded_by) VALUES (?,?,?,?,?,?,?,?,?)").bind(id, entityType, entityId, vehicleId, objectKey, file.name, file.type || "application/octet-stream", file.size, profile.fullName).run();
		if (entityType === "finance_transaction") await env.DB.prepare("UPDATE finance_transactions SET attachment_id=COALESCE(attachment_id,?),updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(id, entityId).run();
		return Response.json({ attachment: { id, fileName: file.name, contentType: file.type, sizeBytes: file.size } }, { status: 201 });
	}

	if (url.pathname.startsWith("/api/files/") && request.method === "GET") {
		const profile=await currentProfile(request,env.DB);
		if(!profile) return unauthorized();
		const id=decodeURIComponent(url.pathname.slice(11));
		const meta=await env.DB.prepare("SELECT object_key,file_name,content_type,entity_type,entity_id,vehicle_id,uploaded_by FROM attachments WHERE id=?").bind(id).first();
		if(!meta) return new Response("فایل پیدا نشد",{status:404});
		const sensitiveFinancial=["finance_transaction","vehicle_expense","financial_entry"];
		if(sensitiveFinancial.includes(String(meta.entity_type)) && !profile.canViewFinancial) return forbidden("دسترسی به فایل مالی ندارید");
		if(["vehicle_document","insurance_policy"].includes(String(meta.entity_type)) && !canUseOperations(profile)) return forbidden("دسترسی به این مدرک مجاز نیست");
		if(String(meta.entity_type)==="report" && !profile.canViewAllTasks) {
			const linked=await env.DB.prepare("SELECT reporter FROM daily_reports WHERE id=?").bind(String(meta.entity_id)).first();
			if(!linked || String(linked.reporter)!==profile.fullName) return forbidden("دسترسی به فایل این گزارش مجاز نیست");
		}
		if(String(meta.entity_type)==="task" && !profile.canViewAllTasks) {
			const linked=await env.DB.prepare("SELECT assignee,collaborator FROM tasks WHERE id=?").bind(String(meta.entity_id)).first();
			if(!linked || ![String(linked.assignee||""),String(linked.collaborator||"")].includes(profile.fullName)) return forbidden("دسترسی به فایل این وظیفه مجاز نیست");
		}
		if(String(meta.entity_type)==="work_order" && !profile.canViewAllVehicles) {
			const linked=await env.DB.prepare("SELECT contractor,delivered_by FROM work_orders WHERE id=?").bind(String(meta.entity_id)).first();
			if(!linked || ![String(linked.contractor||""),String(linked.delivered_by||"")].includes(profile.fullName)) return forbidden("دسترسی به فایل این دستورکار مجاز نیست");
		}
		const object=await env.BUCKET.get(String(meta.object_key));
		if(!object) return new Response("فایل پیدا نشد",{status:404});
		const headers=new Headers(); object.writeHttpMetadata(headers);
		headers.set("content-type",String(meta.content_type));
		headers.set("content-disposition",`inline; filename*=UTF-8''${encodeURIComponent(String(meta.file_name))}`);
		headers.set("cache-control","private, no-store");
		headers.set("x-content-type-options","nosniff");
		return new Response(object.body,{headers});
	}

	if (url.pathname.startsWith("/api/vehicles/") && url.pathname.endsWith("/history") && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		const vehicleId = decodeURIComponent(url.pathname.slice(14, -8));
		if (!await canAccessAssignedVehicle(env.DB, profile, vehicleId)) return Response.json({ error: "دسترسی به تاریخچه این خودرو مجاز نیست" }, { status: 403 });
		const [movements, logs, files] = await Promise.all([
			env.DB.prepare("SELECT id,from_location,to_location,purpose,handed_to,moved_by,expected_return_at,returned_at,created_at FROM vehicle_movements WHERE vehicle_id=? ORDER BY created_at DESC LIMIT 30").bind(vehicleId).all(),
			env.DB.prepare("SELECT id,actor,action,created_at FROM audit_logs WHERE entity_type='vehicle' AND entity_id=? ORDER BY created_at DESC LIMIT 30").bind(vehicleId).all(),
			(profile.canViewFinancial ? env.DB.prepare("SELECT id,file_name,content_type,size_bytes,uploaded_by,created_at,entity_type FROM attachments WHERE vehicle_id=? ORDER BY created_at DESC LIMIT 30") : env.DB.prepare("SELECT id,file_name,content_type,size_bytes,uploaded_by,created_at,entity_type FROM attachments WHERE vehicle_id=? AND entity_type NOT IN ('finance_transaction','vehicle_expense','financial_entry') ORDER BY created_at DESC LIMIT 30")).bind(vehicleId).all()
		]);
		return Response.json({
			movements: movements.results,
			logs: logs.results,
			files: files.results
		});
	}
	if (url.pathname === "/api/vehicle-intakes" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!profile.canManageTasks && !profile.canRegisterVehicle) return Response.json({ error: "اجازه ثبت ورود خودرو ندارید" }, { status: 403 });
		const payload = await request.json();
		const createVehicle = payload.createVehicle === true;
		const vehicleId = cleanText(payload.vehicleId, 40);
		const sellerName = cleanText(payload.sellerName, 120);
		const purchaseDate = cleanText(payload.purchaseDate, 20);
		if (!vehicleId || !sellerName || !purchaseDate) return Response.json({ error: "خودرو، فروشنده و تاریخ خرید الزامی است" }, { status: 400 });
		const vehicleName = cleanText(payload.vehicleName, 120);
		const plate = cleanText(payload.plate, 40);
		if (createVehicle && (!vehicleName || !plate)) return Response.json({ error: "شناسه، نام و پلاک خودروی جدید الزامی است" }, { status: 400 });
		const existingVehicle = createVehicle ? await env.DB.prepare("SELECT id FROM vehicles WHERE id=? OR plate=?").bind(vehicleId, plate).first() : await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first();
		if (createVehicle && existingVehicle) return Response.json({ error: "خودرو با این شناسه یا پلاک قبلاً ثبت شده است" }, { status: 409 });
		if (!createVehicle && !existingVehicle) return Response.json({ error: "پرونده خودرو پیدا نشد" }, { status: 404 });
		const finesStatus = cleanText(payload.finesStatus, 60) || "نامشخص";
		const legalComplaintResult = cleanText(payload.legalComplaintResult, 60) || "نامشخص";
		const criminalComplaintResult = cleanText(payload.criminalComplaintResult, 60) || "نامشخص";
			const lienStatus = cleanText(payload.lienStatus, 60) || "نامشخص";
			const chassisNumber = cleanText(payload.chassisNumber, 80) || null;
			const engineNumber = cleanText(payload.engineNumber, 80) || null;
			const ownershipType = cleanText(payload.ownershipType, 80) || "نامشخص";
			const entryDate = cleanText(payload.entryDate, 20) || purchaseDate;
			const titleDocumentStatus = cleanText(payload.titleDocumentStatus, 80) || "نامشخص";
			const powerOfAttorneyStatus = cleanText(payload.powerOfAttorneyStatus, 80) || "نامشخص";
			const inspectionStatus = cleanText(payload.inspectionStatus, 80) || "نامشخص";
		const controlsChecked = Boolean(payload.finesChecked) && Boolean(payload.legalComplaintChecked) && Boolean(payload.criminalComplaintChecked);
		const controlsClear = controlsChecked && finesStatus === "بدون بدهی" && legalComplaintResult === "فاقد شکایت" && criminalComplaintResult === "فاقد شکایت" && lienStatus === "در رهن نیست";
		const blockingIssue = ["دارای بدهی","بدهی دارد","مشکل دارد"].includes(finesStatus) || ["دارای شکایت","شکایت دارد","مشکل دارد"].includes(legalComplaintResult) || ["دارای شکایت","شکایت دارد","مشکل دارد"].includes(criminalComplaintResult) || ["در رهن است","نیازمند فک رهن"].includes(lienStatus);
		const unresolvedControl = !controlsChecked || ["نامشخص","مدرک ارائه نشد","نیازمند پیگیری"].includes(finesStatus) || ["نامشخص","مدرک ارائه نشد","نیازمند پیگیری"].includes(legalComplaintResult) || ["نامشخص","مدرک ارائه نشد","نیازمند پیگیری"].includes(criminalComplaintResult) || lienStatus === "نامشخص";
		const needsControlFollowUp = blockingIssue || unresolvedControl || !controlsClear;
		const complete = [
			"greenCardSeen",
			"insuranceChecked",
			"registrationDocument",
			"vehicleCard",
			"insuranceDocument",
			"jack",
			"wheelWrench",
			"jackRod",
			"spareTire"
			].every((key) => Boolean(payload[key])) && controlsClear && Boolean(payload.insuranceExpiresAt) && Boolean(chassisNumber) && Boolean(engineNumber) && ownershipType !== "نامشخص" && titleDocumentStatus !== "نامشخص" && powerOfAttorneyStatus !== "نامشخص" && inspectionStatus !== "نامشخص";
		const readinessStatus = needsControlFollowUp ? "نیازمند پیگیری" : complete ? "کامل" : "ناقص";
		const purchasePrice = profile.canViewFinancial ? numberOrNull(payload.purchasePriceRial) : null;
		const deposit = profile.canViewFinancial ? numberOrNull(payload.depositRial) : null;
		const currentLocation = cleanText(payload.currentLocation, 120) || "داخل مجموعه";
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const statements = [];
			if (createVehicle) statements.push(env.DB.prepare("INSERT INTO vehicles (id,name,plate,model_year,color,lifecycle_stage,status,status_tone,current_location,current_responsible,open_action,follow_up_at,created_at,updated_at) VALUES (?,?,?,?,?,'ورود و کنترل','در حال پذیرش','amber',?,?,'تکمیل کنترل‌های ورود','امروز',?,?)").bind(vehicleId, vehicleName, plate, numberOrNull(payload.modelYear), cleanText(payload.color, 40) || null, currentLocation, profile.fullName, now, now));
			const intakeStatementIndex = statements.length;
			statements.push(env.DB.prepare("INSERT INTO vehicle_intakes (vehicle_id,seller_name,purchase_date,purchase_price_rial,deposit_rial,green_card_seen,fines_checked,fines_status,legal_complaint_checked,legal_complaint_result,criminal_complaint_checked,criminal_complaint_result,insurance_checked,insurance_expires_at,lien_status,registration_document,vehicle_card,insurance_document,jack,wheel_wrench,jack_rod,spare_tire,notes,readiness_status,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *").bind(vehicleId, sellerName, purchaseDate, purchasePrice, deposit, Number(Boolean(payload.greenCardSeen)), Number(Boolean(payload.finesChecked)), finesStatus, Number(Boolean(payload.legalComplaintChecked)), legalComplaintResult, Number(Boolean(payload.criminalComplaintChecked)), criminalComplaintResult, Number(Boolean(payload.insuranceChecked)), payload.insuranceExpiresAt || null, lienStatus, Number(Boolean(payload.registrationDocument)), Number(Boolean(payload.vehicleCard)), Number(Boolean(payload.insuranceDocument)), Number(Boolean(payload.jack)), Number(Boolean(payload.wheelWrench)), Number(Boolean(payload.jackRod)), Number(Boolean(payload.spareTire)), payload.notes || null, readinessStatus, profile.fullName), env.DB.prepare("INSERT INTO vehicle_identity_details (vehicle_id,chassis_number,engine_number,ownership_type,entry_date,title_document_status,power_of_attorney_status,inspection_status,created_by) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(vehicle_id) DO UPDATE SET chassis_number=COALESCE(excluded.chassis_number,vehicle_identity_details.chassis_number),engine_number=COALESCE(excluded.engine_number,vehicle_identity_details.engine_number),ownership_type=excluded.ownership_type,entry_date=COALESCE(excluded.entry_date,vehicle_identity_details.entry_date),title_document_status=excluded.title_document_status,power_of_attorney_status=excluded.power_of_attorney_status,inspection_status=excluded.inspection_status,updated_at=CURRENT_TIMESTAMP").bind(vehicleId, chassisNumber, engineNumber, ownershipType, entryDate, titleDocumentStatus, powerOfAttorneyStatus, inspectionStatus, profile.fullName), env.DB.prepare("UPDATE vehicles SET lifecycle_stage='ورود و کنترل',status=?,status_tone=?,current_location=?,current_responsible=?,open_action=?,insurance_expires_at=?,updated_at=? WHERE id=?").bind(needsControlFollowUp ? "نیازمند پیگیری کنترل حقوقی" : complete ? "ورود تأییدشده" : "پرونده ورود ناقص", blockingIssue ? "red" : needsControlFollowUp ? "amber" : complete ? "green" : "amber", currentLocation, profile.fullName, blockingIssue ? "رفع مانع کنترل حقوقی قبل از ادامه فرایند" : needsControlFollowUp ? "تکمیل/تعیین نتیجه کنترل‌های حقوقی" : complete ? "آماده ارجاع کارشناسی" : "تکمیل نواقص ورود", payload.insuranceExpiresAt || null, now, vehicleId), env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json,requires_approval) VALUES (?,?,?,?,?,?)").bind(profile.fullName, createVehicle ? "ایجاد پرونده و ثبت خرید و ورود خودرو" : "ثبت خرید و ورود خودرو", "vehicle", vehicleId, JSON.stringify({
				sellerName,
				purchaseDate,
				entryDate,
				chassisNumber,
				engineNumber,
				ownershipType,
				titleDocumentStatus,
				powerOfAttorneyStatus,
				inspectionStatus,
			readinessStatus,
			currentLocation,
			notes: cleanText(payload.notes, 1600) || null
		}), Number(!complete)));
		if (!complete) statements.push(env.DB.prepare("INSERT INTO tasks (title,vehicle_id,assignee,created_by,due_at,priority,tone) VALUES (?,?,?,?,?,?,?)").bind(needsControlFollowUp ? `پیگیری/تکمیل کنترل ورود ${vehicleId}` : `تکمیل نواقص پرونده ورود ${vehicleId}`, vehicleId, profile.fullName, profile.fullName, "فردا ساعت ۱۰", blockingIssue ? "فوری" : "مهم", blockingIssue ? "danger" : "warning"));
		const result = (await env.DB.batch(statements))[intakeStatementIndex]?.results?.[0] || null;
		return Response.json({
			intake: result,
			readinessStatus,
			vehicleCreated: createVehicle
		}, { status: 201 });
	}
	if (url.pathname.startsWith("/api/vehicle-intakes/") && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile) && !canUseFinance(profile)) return forbidden("دسترسی به پرونده ورود خودرو مجاز نیست");
		const vehicleId = decodeURIComponent(url.pathname.slice(21));
		const row = await env.DB.prepare("SELECT * FROM vehicle_intakes WHERE vehicle_id=? ORDER BY created_at DESC LIMIT 1").bind(vehicleId).first();
		if (!row) return Response.json({ intake: null });
		if (!profile.canViewFinancial) {
			delete row.purchase_price_rial;
			delete row.deposit_rial;
		}
		return Response.json({ intake: row });
	}

	if (url.pathname === "/api/employee/bootstrap" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseEmployeeDesk(profile)) return forbidden("این میز کار فقط برای کارکنان مجاز است");
		const ownerName = profile.fullName;
		const [vehicles, tasks, workOrders, reports] = await Promise.all([
			env.DB.prepare(`SELECT id,name,plate,status,current_location,current_responsible,open_action,follow_up_at,insurance_expires_at FROM vehicles WHERE sold=0 AND (current_responsible=? OR EXISTS (SELECT 1 FROM work_orders w WHERE w.vehicle_id=vehicles.id AND (w.contractor=? OR w.delivered_by=?)) OR EXISTS (SELECT 1 FROM tasks t WHERE t.vehicle_id=vehicles.id AND (t.assignee=? OR t.collaborator=?))) ORDER BY updated_at DESC LIMIT 80`).bind(ownerName, ownerName, ownerName, ownerName, ownerName).all(),
			env.DB.prepare("SELECT t.id,t.title,t.description,t.vehicle_id,t.assignee,t.collaborator,t.due_at AS dueAt,t.priority,t.status,t.created_by,(SELECT COUNT(*) FROM attachments a WHERE a.entity_type='task' AND a.entity_id=CAST(t.id AS TEXT)) AS attachmentCount FROM tasks t WHERE t.assignee=? OR t.collaborator=? ORDER BY CASE WHEN t.status NOT IN ('تأییدشده','لغوشده') THEN 0 ELSE 1 END,t.id DESC LIMIT 120").bind(ownerName, ownerName).all(),
			env.DB.prepare("SELECT w.id,w.vehicle_id,w.contractor,w.service_type,w.description,w.delivered_by,w.due_at,w.status,w.updated_at,v.name AS vehicle_name,v.plate FROM work_orders w JOIN vehicles v ON v.id=w.vehicle_id WHERE w.contractor=? OR w.delivered_by=? ORDER BY w.updated_at DESC,w.id DESC LIMIT 100").bind(ownerName, ownerName).all(),
			env.DB.prepare("SELECT id,reporter,vehicle_id,raw_text,report_date,status,created_at FROM daily_reports WHERE reporter=? ORDER BY created_at DESC LIMIT 80").bind(ownerName).all()
		]);
		return Response.json({profile,vehicles:vehicles.results,tasks:tasks.results,workOrders:workOrders.results,reports:reports.results},{headers:{"cache-control":"no-store"}});
	}

	if (url.pathname === "/api/alireza/bootstrap" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!canUseOperations(profile)) return forbidden("این میز کار برای فروش و مدیریت عملیات مجاز است");
		const [vehicles,tasks,reports,contacts,services,sales,missingDocs] = await Promise.all([
			env.DB.prepare("SELECT id,name,plate,model_year,color,lifecycle_stage,status,current_location,current_responsible,open_action,follow_up_at,insurance_expires_at,sold,updated_at FROM vehicles ORDER BY sold ASC,updated_at DESC").all(),
			env.DB.prepare("SELECT t.id,t.title,t.description,t.vehicle_id,t.assignee,t.collaborator,t.due_at AS dueAt,t.priority,t.status,t.created_by,(SELECT COUNT(*) FROM attachments a WHERE a.entity_type='task' AND a.entity_id=CAST(t.id AS TEXT)) AS attachmentCount FROM tasks t ORDER BY CASE WHEN t.status NOT IN ('تأییدشده','لغوشده') THEN 0 ELSE 1 END,t.id DESC LIMIT 120").all(),
			env.DB.prepare("SELECT id,reporter,vehicle_id,raw_text,report_date,status,created_at FROM daily_reports ORDER BY created_at DESC LIMIT 80").all(),
			env.DB.prepare("SELECT id,display_name,entity_group,mobile,identity_status,notes,active FROM contact_entities WHERE active=1 ORDER BY display_name LIMIT 300").all(),
			env.DB.prepare("SELECT id,title,category,active,sort_order FROM service_catalog WHERE active=1 ORDER BY sort_order,title").all(),
			env.DB.prepare("SELECT s.*,v.name AS vehicle_name,v.plate FROM sales_operations s JOIN vehicles v ON v.id=s.vehicle_id ORDER BY CASE WHEN s.status IN ('بسته‌شده','لغوشده') THEN 1 ELSE 0 END,s.updated_at DESC,s.id DESC LIMIT 150").all(),
			env.DB.prepare("SELECT d.vehicle_id,d.document_type,d.status,d.expires_at,v.name AS vehicle_name FROM vehicle_documents d JOIN vehicles v ON v.id=d.vehicle_id WHERE v.sold=0 AND d.status NOT IN ('موجود','تأییدشده') ORDER BY d.updated_at DESC LIMIT 40").all()
		]);
		const alerts = [];
		for (const v of vehicles.results) {
			if (!v.sold && (!v.insurance_expires_at || String(v.insurance_expires_at).trim()==='')) alerts.push({kind:"بیمه",tone:"red",title:`${v.name} · ${v.id}`,detail:"تاریخ انقضای بیمه شخص ثالث ثبت نشده است"});
			if (!v.sold && v.follow_up_at && (String(v.follow_up_at).includes("تأخیر") || String(v.follow_up_at).includes("امروز"))) alerts.push({kind:"پیگیری",tone:"orange",title:`${v.name} · ${v.id}`,detail:String(v.follow_up_at)});
		}
		for (const d of missingDocs.results) alerts.push({kind:"مدرک",tone:"orange",title:`${d.vehicle_name} · ${d.vehicle_id}`,detail:`${d.document_type}: ${d.status}`});
		return Response.json({profile,vehicles:vehicles.results,tasks:tasks.results,reports:reports.results,contacts:contacts.results,services:services.results,sales:sales.results,alerts:alerts.slice(0,60)}, {headers:{"cache-control":"no-store"}});
	}
	if (url.pathname === "/api/sales-operations" && request.method === "POST") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!["alireza","pejman","mobin"].includes(profile.id)) return forbidden("اجازه ثبت پرونده فروش عملیاتی ندارید");
		const payload = await request.json();
		const vehicleId=cleanText(payload.vehicleId,40), buyerName=cleanText(payload.buyerName,160);
		if (!vehicleId || !buyerName) return Response.json({error:"خودرو و نام خریدار الزامی است"},{status:400});
		if (!await env.DB.prepare("SELECT id FROM vehicles WHERE id=?").bind(vehicleId).first()) return Response.json({error:"خودرو پیدا نشد"},{status:404});
		const allowedStatus=["پیگیری","مذاکره","بیعانه شده","رزرو","قولنامه‌شده","در انتظار وصول مالی","آماده تحویل","تحویل‌شده","بسته‌شده","لغوشده"];
		const status=cleanText(payload.status,50)||"پیگیری";
		if (!allowedStatus.includes(status)) return Response.json({error:"وضعیت فروش نامعتبر است"},{status:400});
		if (profile.id === "alireza" && status === "بسته‌شده") return forbidden("بستن نهایی پرونده فروش نیازمند تأیید مدیر است");
		const sale=await env.DB.prepare("INSERT INTO sales_operations (vehicle_id,buyer_name,buyer_mobile,status,plate_transfer_status,delivery_status,next_follow_up_at,notes,created_by,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING *").bind(vehicleId,buyerName,cleanText(payload.buyerMobile,30)||null,status,cleanText(payload.plateTransferStatus,50)||"باز",cleanText(payload.deliveryStatus,50)||"تحویل‌نشده",cleanText(payload.nextFollowUpAt,100)||null,cleanText(payload.notes,1200)||null,profile.fullName,profile.fullName).first();
		const buyerId=`buyer-${crypto.randomUUID()}`;
		await env.DB.batch([
			env.DB.prepare("INSERT INTO contact_entities (id,display_name,entity_group,mobile,identity_status,notes) SELECT ?,?,'خریدار خودرو',?,'نیازمند بررسی','ایجادشده از پرونده فروش' WHERE NOT EXISTS (SELECT 1 FROM contact_entities WHERE display_name=? AND entity_group='خریدار خودرو')").bind(buyerId,buyerName,cleanText(payload.buyerMobile,30)||null,buyerName),
			env.DB.prepare("UPDATE vehicles SET lifecycle_stage='فروش',status=?,status_tone=?,open_action=?,follow_up_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status==='رزرو'?'رزرو':status==='بیعانه شده'?'بیعانه فروش دریافت شده':status==='تحویل‌شده'?'تحویل‌شده، تسویه مالی باز':'در فرایند فروش',status==='رزرو'||status==='بیعانه شده'?'purple':status==='تحویل‌شده'?'green':'blue',`فروش به ${buyerName}`,cleanText(payload.nextFollowUpAt,100)||"نیازمند پیگیری",vehicleId),
			env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,after_json) VALUES (?,?,?,?,?)").bind(profile.fullName,"ثبت پرونده فروش عملیاتی","sales_operation",String(sale.id),JSON.stringify(sale))
		]);
		return Response.json({sale},{status:201});
	}
	if (url.pathname.startsWith("/api/sales-operations/") && request.method === "PATCH") {
		const profile = await currentProfile(request, env.DB);
		if (!profile) return unauthorized();
		if (!["alireza","pejman","mobin"].includes(profile.id)) return forbidden("اجازه ویرایش پرونده فروش عملیاتی ندارید");
		const id=Number(decodeURIComponent(url.pathname.slice(22)));
		if (!Number.isInteger(id)||id<=0) return Response.json({error:"شناسه پرونده نامعتبر است"},{status:400});
		const before=await env.DB.prepare("SELECT * FROM sales_operations WHERE id=?").bind(id).first();
		if (!before) return Response.json({error:"پرونده فروش پیدا نشد"},{status:404});
		const payload=await request.json();
		const vehicleId=cleanText(payload.vehicleId,40)||before.vehicle_id,buyerName=cleanText(payload.buyerName,160)||before.buyer_name,status=cleanText(payload.status,50)||before.status;
		const allowedStatus=["پیگیری","مذاکره","بیعانه شده","رزرو","قولنامه‌شده","در انتظار وصول مالی","آماده تحویل","تحویل‌شده","بسته‌شده","لغوشده"];
		if (!allowedStatus.includes(status)) return Response.json({error:"وضعیت فروش نامعتبر است"},{status:400});
		if (profile.id === "alireza" && status === "بسته‌شده") return forbidden("بستن نهایی پرونده فروش نیازمند تأیید مدیر است");
		const after=await env.DB.prepare("UPDATE sales_operations SET vehicle_id=?,buyer_name=?,buyer_mobile=?,status=?,plate_transfer_status=?,delivery_status=?,next_follow_up_at=?,notes=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? RETURNING *").bind(vehicleId,buyerName,cleanText(payload.buyerMobile,30)||before.buyer_mobile,status,cleanText(payload.plateTransferStatus,50)||before.plate_transfer_status,cleanText(payload.deliveryStatus,50)||before.delivery_status,cleanText(payload.nextFollowUpAt,100)||null,cleanText(payload.notes,1200)||null,profile.fullName,id).first();
		await env.DB.batch([
			env.DB.prepare("UPDATE vehicles SET lifecycle_stage='فروش',status=?,status_tone=?,open_action=?,follow_up_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status==='رزرو'?'رزرو':status==='بیعانه شده'?'بیعانه فروش دریافت شده':status==='تحویل‌شده'?'تحویل‌شده، تسویه مالی باز':status==='بسته‌شده'?'فروش بسته‌شده':'در فرایند فروش',status==='رزرو'||status==='بیعانه شده'?'purple':status==='تحویل‌شده'||status==='بسته‌شده'?'green':'blue',status==='بسته‌شده'?'پرونده عملیاتی فروش تکمیل شد':`فروش به ${buyerName}`,cleanText(payload.nextFollowUpAt,100)||"نیازمند پیگیری",vehicleId),
			env.DB.prepare("INSERT INTO audit_logs (actor,action,entity_type,entity_id,before_json,after_json) VALUES (?,?,?,?,?,?)").bind(profile.fullName,"به‌روزرسانی پرونده فروش عملیاتی","sales_operation",String(id),JSON.stringify(before),JSON.stringify(after))
		]);
		return Response.json({sale:after});
	}
	if (url.pathname === "/" && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (profile && !isManager(profile)) return roleRedirect(request, profile);
	}
	if ((url.pathname === "/notifications-setup" || url.pathname === "/notifications-setup/" || url.pathname === "/notifications-v15" || url.pathname === "/notifications-v15/" || url.pathname === "/notifications-v16" || url.pathname === "/notifications-v16/" || url.pathname === "/notifications-v16.html") && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile || !isManager(profile)) return roleRedirect(request, profile);
		return env.ASSETS.fetch(new Request(new URL("/notifications-v16.html", request.url), request));
	}
	if ((url.pathname === "/voice" || url.pathname === "/voice/" || url.pathname === "/voice-v14" || url.pathname === "/voice-v14/" || url.pathname === "/voice-v16" || url.pathname === "/voice-v16/" || url.pathname === "/voice-v16.html") && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile || !isManager(profile)) return roleRedirect(request, profile);
		return env.ASSETS.fetch(new Request(new URL("/voice-v16.html", request.url), request));
	}
	if ((url.pathname === "/alireza" || url.pathname === "/alireza/" || url.pathname === "/alireza-v12" || url.pathname === "/alireza-v12/" || url.pathname === "/alireza-v16" || url.pathname === "/alireza-v16/" || url.pathname === "/alireza-v16.html") && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile || !canUseOperations(profile)) return roleRedirect(request, profile);
		return env.ASSETS.fetch(new Request(new URL("/alireza-v16.html", request.url), request));
	}
	if ((url.pathname === "/finance" || url.pathname === "/finance/" || url.pathname === "/zahra" || url.pathname === "/zahra/" || url.pathname === "/finance-v16" || url.pathname === "/finance-v16/" || url.pathname === "/finance-v16.html") && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile || !canUseFinance(profile)) return roleRedirect(request, profile);
		return env.ASSETS.fetch(new Request(new URL("/finance-v16.html", request.url), request));
	}

	if ((url.pathname === "/operations" || url.pathname === "/operations/" || url.pathname === "/operations-v10" || url.pathname === "/operations-v10/" || url.pathname === "/operations-v11" || url.pathname === "/operations-v11/" || url.pathname === "/operations-v11.html") && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile || !canUseOperations(profile)) return roleRedirect(request, profile);
		return env.ASSETS.fetch(new Request(new URL("/operations-v11.html", request.url), request));
	}
	if ((url.pathname === "/compliance" || url.pathname === "/compliance/" || url.pathname === "/compliance-v11" || url.pathname === "/compliance-v11/" || url.pathname === "/compliance-v11.html") && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile || !canUseOperations(profile)) return roleRedirect(request, profile);
		return env.ASSETS.fetch(new Request(new URL("/compliance-v11.html", request.url), request));
	}
	if ((url.pathname === "/employee" || url.pathname === "/employee/" || url.pathname === "/employee-v165" || url.pathname === "/employee-v165/" || url.pathname === "/employee-v165.html") && request.method === "GET") {
		const profile = await currentProfile(request, env.DB);
		if (!profile || !canUseEmployeeDesk(profile)) return roleRedirect(request, profile);
		return env.ASSETS.fetch(new Request(new URL("/employee-v165.html", request.url), request));
	}
	return new Response("صفحه پیدا نشد", { status: 404 });
	})();
	return withSecurityHeaders(response);
},
async scheduled(controller, env, ctx) {
	ctx.waitUntil(dispatchScheduledPush(env, controller));
}
};
//#endregion
export { worker_entry_default as default };
