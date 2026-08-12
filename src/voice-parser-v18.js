const SMALL = {
  "صفر":0,"یک":1,"یه":1,"دو":2,"سه":3,"چهار":4,"پنج":5,"شش":6,"هفت":7,"هشت":8,"نه":9,"ده":10,
  "یازده":11,"دوازده":12,"سیزده":13,"چهارده":14,"پانزده":15,"شانزده":16,"هفده":17,"هجده":18,"نوزده":19,
  "بیست":20,"سی":30,"چهل":40,"پنجاه":50,"شصت":60,"هفتاد":70,"هشتاد":80,"نود":90,
  "صد":100,"یکصد":100,"دویست":200,"سیصد":300,"چهارصد":400,"پانصد":500,"ششصد":600,"هفتصد":700,"هشتصد":800,"نهصد":900,
};

export function normalizeVoiceText(value) {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[٬,]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function numberFromPersianWords(value) {
  const normalized = normalizeVoiceText(value);
  const direct = Number(normalized.replace(/\s/g, ""));
  if (normalized && Number.isFinite(direct)) return direct;
  let total = 0;
  let group = 0;
  let recognized = 0;
  for (const token of normalized.split(/\s+/).filter((token) => token && token !== "و")) {
    if (/^\d+(?:\.\d+)?$/.test(token)) { group += Number(token); recognized += 1; continue; }
    if (SMALL[token] != null) { group += SMALL[token]; recognized += 1; continue; }
    if (token === "هزار") { total += (group || 1) * 1e3; group = 0; recognized += 1; continue; }
    if (token === "میلیون") { total += (group || 1) * 1e6; group = 0; recognized += 1; continue; }
    if (token === "میلیارد") { total += (group || 1) * 1e9; group = 0; recognized += 1; }
  }
  return recognized ? total + group : null;
}

export function moneyFromVoiceText(value) {
  const text = normalizeVoiceText(value);
  const unitMatch = text.match(/(تومان|تومن|ریال)/);
  if (!unitMatch) return { value:null, unit:"" };
  const unitIndex = unitMatch.index;
  const prefix = text.slice(0, unitIndex);
  const markers = ["قیمت خرید", "به مبلغ", "مبلغ", "قیمت", "پرداخت", "هزینه"];
  let markerIndex = -1;
  let markerLength = 0;
  for (const marker of markers) {
    const index = prefix.lastIndexOf(marker);
    if (index > markerIndex) { markerIndex = index; markerLength = marker.length; }
  }
  const candidate = prefix.slice(markerIndex >= 0 ? markerIndex + markerLength : Math.max(0, prefix.length - 150)).trim().split(/\s+/).slice(-16).join(" ");
  const amount = numberFromPersianWords(candidate);
  return { value:amount, unit:unitMatch[1] === "ریال" ? "ریال" : "تومان" };
}

const FORM_KEYWORDS = Object.freeze([
  ["supplier_invoice", /(?:فاکتور|صورتحساب)\s+(?:تامین|تأمین|فروشگاه|پیمانکار|قطعه|خدمت)|(?:فاکتور|صورتحساب)/],
  ["purchase_contract", /(?:قولنامه|مبایعه[‌ ]?نامه|قرارداد)\s+(?:خرید|فروش|تهاتر|امانی)|(?:خرید|فروش|تهاتر)\s+(?:خودرو|ماشین|پیکاپ|نیسان|T\s?[89])/i],
  ["parts_movement", /(?:قطعه|انبار|فیلتر|سپر|چراغ|روغن|لاستیک|گلگیر|دستگیره|خار).*(?:ورود|خروج|تحویل|نصب|برگشت|مصرف)|(?:ورود|خروج|تحویل|نصب|برگشت|مصرف).*(?:قطعه|انبار|فیلتر|سپر|چراغ|روغن|لاستیک|گلگیر|دستگیره|خار)/],
  ["vehicle_handover", /(?:ورود|خروج|بازگشت|تحویل)\s+(?:خودرو|ماشین|پیکاپ|نیسان|T\s?[89])|(?:خودرو|ماشین|پیکاپ|نیسان|T\s?[89]).*(?:وارد|خارج|تحویل|برگشت)/i],
  ["manager_transaction", /(?:تراکنش|واریز|برداشت|کارت[‌ -]?به[‌ -]?کارت|پرداخت|دریافت|چک|ساتنا|پایا|پل)/],
]);

function textAfter(text, markerPattern, stopPattern = /(?:\s+(?:به مبلغ|مبلغ|قیمت|تومان|تومن|ریال|پلاک|شناسه|تاریخ|برای|بابت)(?=\s|[:\-]|$)|[،؛.!]|$)/u) {
  const match = text.match(markerPattern);
  if (!match || match.index == null) return "";
  const tail = text.slice(match.index + match[0].length).trim();
  const stop = tail.search(stopPattern);
  return (stop >= 0 ? tail.slice(0, stop) : tail).trim();
}

function transactionKind(text) {
  if (/انتقال داخلی|بین حساب|حساب خود/.test(text)) return "انتقال داخلی";
  if (/اصلاح|برگشت|عودت/.test(text)) return "اصلاح/برگشت";
  if (/چک|تعهد/.test(text)) return "چک/تعهد";
  if (/دریافت|واریز(?:ی)?|بستانکار/.test(text) && !/پرداخت|واریز کردم|برداشت/.test(text)) return "دریافت";
  return "پرداخت";
}

function movementKind(text) {
  if (/برگشت به انبار/.test(text)) return "برگشت به انبار";
  if (/قطعه کهنه|داغی/.test(text)) return "برگشت قطعه کهنه";
  if (/تحویل.*(?:پیمانکار|تعمیرکار|مکانیک|نقاش|صافکار)/.test(text)) return "تحویل امانی به پیمانکار";
  if (/خروج|نصب|مصرف/.test(text)) return "خروج برای نصب";
  return "ورود انبار";
}

function handoverKind(text) {
  if (/بازگشت|برگشت/.test(text)) return "بازگشت خودرو";
  if (/تحویل.*(?:مشتری|خریدار)/.test(text)) return "تحویل به مشتری";
  if (/تحویل.*(?:پیمانکار|تعمیرکار|مکانیک|نقاش|صافکار)/.test(text)) return "تحویل به پیمانکار";
  if (/خروج|خارج/.test(text)) return "خروج خودرو";
  return "ورود خودرو";
}

function contractKind(text) {
  if (/تهاتر/.test(text)) return "تهاتر";
  if (/امانی/.test(text)) return "امانی";
  if (/فروش/.test(text)) return "فروش خودرو";
  return "خرید خودرو";
}

function quantityFromText(text) {
  const direct = text.match(/(?:تعداد\s*)?(\d+(?:\.\d+)?)\s*(?:عدد|دست|لیتر|متر|کیلو|قطعه)/)?.[1];
  if (direct) return Number(direct);
  const words = text.match(/(?:تعداد\s*)?((?:یک|یه|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده)(?:\s+عدد|\s+دست|\s+لیتر|\s+متر|\s+کیلو|\s+قطعه))/)?.[1];
  return words ? numberFromPersianWords(words) : null;
}

function classifyForm(text) {
  for (const [formType, pattern] of FORM_KEYWORDS) if (pattern.test(text)) return formType;
  return "daily_almanac";
}

function splitOperationalClauses(text) {
  const normalized = normalizeVoiceText(text);
  const clauses = normalized.split(/(?:\r?\n+|[؛;]+|[.!؟]+|\s+بعد(?:ش)?\s+)/u).map((item) => item.trim()).filter(Boolean);
  return clauses.length ? clauses.slice(0, 20) : normalized ? [normalized] : [];
}

export function formDraftsFromVoiceText(value) {
  return splitOperationalClauses(value).map((text) => {
    const formType = classifyForm(text);
    const money = moneyFromVoiceText(text);
    const identity = explicitIdentity(text);
    const common = { transcript:text, vehicleId:identity.id || "", plate:identity.plate || "" };
    if (formType === "supplier_invoice") {
      const supplierName = textAfter(text, /(?:فاکتور|صورتحساب)(?:\s+(?:شماره\s*\S+))?\s+(?:از|برای|تامین[‌ ]?کننده|تأمین[‌ ]?کننده)?\s*/u);
      const paymentStatus = /(?:پرداخت(?:\s+شد|\s+شده|\s+کرد)|واریز(?:\s+شد|\s+کرد))/.test(text) ? "اعلام پرداخت‌شده؛ نیازمند بانک" : "پرداخت‌نشده";
      return { formType, confidence:money.value != null && supplierName ? "قوی" : "احتمالی", questions:[!supplierName && "نام تأمین‌کننده مشخص نیست", money.value == null && "مبلغ فاکتور مشخص نیست"].filter(Boolean), vehicleId:common.vehicleId, payload:{ supplierName, amountToman:money.unit === "ریال" && money.value != null ? money.value / 10 : money.value, paymentStatus, relatedService:"", description:text } };
    }
    if (formType === "purchase_contract") {
      const counterparty = sellerFromText(text) || textAfter(text, /(?:طرف معامله|خریدار|فروشنده)\s*[:\-]?\s*/u);
      return { formType, confidence:money.value != null && counterparty ? "قوی" : "احتمالی", questions:[!common.vehicleId && "شناسه دقیق خودرو مشخص نیست", !counterparty && "طرف معامله مشخص نیست", money.value == null && "مبلغ قرارداد مشخص نیست"].filter(Boolean), vehicleId:common.vehicleId, payload:{ contractKind:contractKind(text), counterparty, totalPriceToman:money.unit === "ریال" && money.value != null ? money.value / 10 : money.value, depositToman:"", commissionToman:"", deliveryStatus:"تحویل نشده", paymentPlan:"", checks:"", obligations:text } };
    }
    if (formType === "parts_movement") {
      const rawItemName = textAfter(text, /(?:قطعه|نام قطعه)\s*[:\-]?\s*/u) || text.match(/(?:فیلتر|سپر|چراغ|روغن|لاستیک|گلگیر|دستگیره|خار)(?:\s+[\p{L}‌-]+){0,4}/u)?.[0] || "";
      const itemName = rawItemName.replace(/\s+(?:تعداد\s*)?(?:\d+(?:\.\d+)?|یک|یه|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده)\s*(?:عدد|دست|لیتر|متر|کیلو|قطعه)(?:\s|$).*$/u, "").trim();
      return { formType, confidence:itemName && quantityFromText(text) ? "قوی" : "احتمالی", questions:[!itemName && "نام قطعه مشخص نیست", !(quantityFromText(text) > 0) && "تعداد قطعه مشخص نیست"].filter(Boolean), vehicleId:common.vehicleId, payload:{ itemName, movementType:movementKind(text), quantity:quantityFromText(text), unit:/لیتر/.test(text)?"لیتر":/دست/.test(text)?"دست":/متر/.test(text)?"متر":/کیلو/.test(text)?"کیلوگرم":"عدد", sourceOrDestination:"", deliveredBy:"", recipient:textAfter(text, /(?:به|تحویل گیرنده|تحویل‌گیرنده)\s+/u), invoiceRef:"", note:text } };
    }
    if (formType === "vehicle_handover") {
      const candidate = textAfter(text, /(?:به\s+(?:مشتری|خریدار|پیمانکار|تعمیرکار|مکانیک|نقاش|صافکار)|از\s+(?:مشتری|فروشنده|پیمانکار)|تحویل[‌ ]?گیرنده)\s+/u)
        || textAfter(text, /(?:به|از|تحویل(?:\s+به)?)\s+/u);
      const counterparty = /^(?:خودرو|ماشین|پیکاپ|نیسان)(?:\s|$)/.test(candidate) ? "" : candidate.replace(/^(?:مشتری|خریدار|پیمانکار|تعمیرکار|مکانیک|نقاش|صافکار)\s+/u, "").trim();
      return { formType, confidence:common.vehicleId && counterparty ? "قوی" : "احتمالی", questions:[!common.vehicleId && "شناسه دقیق خودرو مشخص نیست", !counterparty && "تحویل‌دهنده یا تحویل‌گیرنده مشخص نیست"].filter(Boolean), vehicleId:common.vehicleId, payload:{ direction:handoverKind(text), counterparty, location:textAfter(text, /(?:مقصد|محل|به)\s+/u), odometer:"", bodyCondition:text, missingItems:"" } };
    }
    if (formType === "manager_transaction") {
      return { formType, confidence:money.value != null ? "قوی" : "احتمالی", questions:[money.value == null && "مبلغ یا واحد پول مشخص نیست"].filter(Boolean), vehicleId:common.vehicleId, payload:{ transactionType:transactionKind(text), amountToman:money.unit === "ریال" && money.value != null ? money.value / 10 : money.value, counterparty:textAfter(text, /(?:به|از|طرف حساب)\s+/u), sourceAccount:"", destinationAccount:"", trackingRef:"", bankStatus:"نیازمند تطبیق", description:text } };
    }
    return { formType:"daily_almanac", confidence:"قوی", questions:[], vehicleId:common.vehicleId, payload:{ dayStatus:"روز کاری", activityType:"سایر", performedBy:"", externalParty:"", externalRole:"", workDone:text, problems:"", nextAction:"", followUpAt:"" } };
  });
}

function tehranISODate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone:"Asia/Tehran", year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function blankData() {
  return {
    vehicle_id:"",vehicle_name:"",plate:"",model_year:"",color:"",is_new_vehicle:false,seller_name:"",purchase_date:"",purchase_price_value:null,purchase_price_unit:"",deposit_value:null,deposit_unit:"",movement_mode:"",location:"",handed_to:"",description:"",due_at:"",contractor:"",service_type:"",title:"",assignee:"",report_text:"",report_date:"",amount_value:null,amount_unit:"",counterparty:"",
  };
}

function explicitIdentity(text) {
  const id = text.match(/(?:شناسه(?: داخلی)?(?: خودرو)?|کد(?: داخلی)? خودرو)\s*[:\-]?\s*([A-Za-z0-9_-]{1,40})/iu)?.[1] || "";
  const plate = text.match(/پلاک\s*[:\-]?\s*(.{3,40}?)(?=\s+(?:فروشنده|قیمت|مبلغ|شناسه|کد|رنگ|مدل|تاریخ|از)(?:\s|[:\-])|[،؛.!]|$)/iu)?.[1]?.trim() || "";
  return { id, plate };
}

function sellerFromText(text) {
  const direct = text.match(/فروشنده(?: خودرو)?\s*[:\-]?\s*([\p{L}\s]{2,60}?)(?=\s+(?:بود|است|قیمت|مبلغ|پلاک|شناسه|کد|تاریخ|مدل|رنگ|خریدم|خریدیم)(?:\s|[،؛.!]|$)|[،؛.!]|$)/u)?.[1];
  if (direct) return direct.trim();
  return text.match(/از\s+([\p{L}\s]{2,60}?)\s+(?:خریدم|خریدیم|خریداری کردم|خریداری کردیم)(?:\s|[،؛.!]|$)/u)?.[1]?.trim() || "";
}

function purchaseDateFromText(text, now) {
  if (/(?:^|\s)(?:امروز|الان)(?:\s|[،؛.!]|$)/.test(text)) return tehranISODate(now);
  if (/(?:^|\s)دیروز(?:\s|[،؛.!]|$)/.test(text)) return tehranISODate(new Date(now.getTime() - 86_400_000));
  return text.match(/تاریخ خرید\s*[:\-]?\s*(\d{4}[\/-]\d{1,2}[\/-]\d{1,2})/)?.[1] || "";
}

export function deterministicVoiceProposals(transcript, vehicles = [], now = new Date()) {
  const text = normalizeVoiceText(transcript);
  if (!text) return [];
  const money = moneyFromVoiceText(text);
  const identity = explicitIdentity(text);
  const normalizedPlate = normalizeVoiceText(identity.plate).replace(/\s+/g, "");
  const idVehicle = vehicles.find((vehicle) => identity.id && String(vehicle.id) === identity.id);
  const plateVehicle = vehicles.find((vehicle) => normalizedPlate && normalizeVoiceText(vehicle.plate).replace(/\s+/g, "") === normalizedPlate);
  const identityConflict = Boolean(
    (idVehicle && normalizedPlate && normalizeVoiceText(idVehicle.plate).replace(/\s+/g, "") !== normalizedPlate)
    || (plateVehicle && identity.id && String(plateVehicle.id) !== identity.id)
    || (idVehicle && plateVehicle && String(idVehicle.id) !== String(plateVehicle.id))
  );
  const knownVehicle = identityConflict ? null : idVehicle || plateVehicle;
  const modelMatch = text.match(/(?:KMC\s*)?T\s?9|(?:KMC\s*)?T\s?8|نیسان(?:\s+پیکاپ)?|پیکاپ|فوتون|آمیکو|کلوت|دایون|تویوتا|هایلوکس/i);
  const vehicleName = knownVehicle?.name || modelMatch?.[0] || "";
  const isPurchase = /(خرید|خریدم|خریدیم|قیمت خرید|فروشنده|بیعانه)/.test(text) && /(خودرو|ماشین|پیکاپ|T\s?[89]|نیسان|فوتون|آمیکو|کلوت|دایون|تویوتا|هایلوکس|قیمت خرید)/i.test(text);
  if (isPurchase) return [{
    type:"vehicle_intake",
    title:"پیشنهاد ثبت خرید و ورود خودرو",
    confidence:money.value != null ? "قوی" : "احتمالی",
    questions:identityConflict ? ["شناسه و پلاک گفته‌شده به یک پرونده واحد تعلق ندارند؛ لطفاً هویت خودرو را اصلاح کنید."] : [],
    data:{ ...blankData(), vehicle_id:knownVehicle?.id || identity.id, vehicle_name:vehicleName, plate:knownVehicle?.plate || identity.plate, is_new_vehicle:!knownVehicle, seller_name:sellerFromText(text), purchase_date:purchaseDateFromText(text, now), purchase_price_value:money.value, purchase_price_unit:money.unit, description:text },
  }];
  if (/(هزینه|پرداخت|واریز|کارت به کارت|رسید)/.test(text) && money.value != null) return [{
    type:"expense",
    title:"پیشنهاد ثبت هزینه یا پرداخت",
    confidence:"قوی",
    questions:[],
    data:{ ...blankData(), vehicle_id:knownVehicle?.id || "", vehicle_name:vehicleName, title:"هزینه/پرداخت استخراج‌شده از صدا", description:text, amount_value:money.value, amount_unit:money.unit },
  }];
  return [{
    type:"report",
    title:"پیشنهاد ثبت گزارش گفتاری",
    confidence:"قوی",
    questions:[],
    data:{ ...blankData(), vehicle_id:knownVehicle?.id || "", vehicle_name:vehicleName, report_text:text, report_date:tehranISODate(now) },
  }];
}
