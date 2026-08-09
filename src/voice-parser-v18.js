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
