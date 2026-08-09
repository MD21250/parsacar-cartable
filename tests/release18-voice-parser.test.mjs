import assert from "node:assert/strict";
import { deterministicVoiceProposals, moneyFromVoiceText, numberFromPersianWords } from "../src/voice-parser-v18.js";

const moneyFixtures = [
  ["قیمت خرید خودرو شش میلیارد و هفتصد میلیون تومان بود", 6_700_000_000, "تومان"],
  ["قیمت خرید KMC T9 مبلغ ۶ میلیارد و ۷۰۰ میلیون تومان", 6_700_000_000, "تومان"],
  ["برای ماشین مبلغ 6.7 میلیارد تومان پرداخت کردم", 6_700_000_000, "تومان"],
  ["هزینه تعمیر پنجاه میلیون ریال شد", 50_000_000, "ریال"],
];

let checks = 0;
for (const [text, expectedValue, expectedUnit] of moneyFixtures) {
  const result = moneyFromVoiceText(text);
  assert.equal(result.value, expectedValue, text);
  assert.equal(result.unit, expectedUnit, text);
  checks += 2;
}

assert.equal(numberFromPersianWords("شش میلیارد و هفتصد میلیون"), 6_700_000_000);
checks += 1;

const purchase = deterministicVoiceProposals("امروز یک KMC T9 با شناسه داخلی خودرو T9-402 و پلاک 14 ایران 396 و 74 از علی رضایی خریدم؛ قیمت خرید شش میلیارد و هفتصد میلیون تومان بود", [], new Date("2026-08-08T08:00:00Z"));
assert.equal(purchase.length, 1);
assert.equal(purchase[0].type, "vehicle_intake");
assert.deepEqual({ name:purchase[0].data.vehicle_name, id:purchase[0].data.vehicle_id, plate:purchase[0].data.plate, seller:purchase[0].data.seller_name, price:purchase[0].data.purchase_price_value, unit:purchase[0].data.purchase_price_unit, date:purchase[0].data.purchase_date }, { name:"KMC T9", id:"T9-402", plate:"14 ایران 396 و 74", seller:"علی رضایی", price:6_700_000_000, unit:"تومان", date:"2026-08-08" });
assert.equal(purchase[0].confidence, "قوی");
checks += 4;

const ambiguous = [{ id:"T9-A", name:"KMC T9", plate:"11 ایران 111 و 11" }, { id:"T9-B", name:"KMC T9", plate:"22 ایران 222 و 22" }];
assert.equal(deterministicVoiceProposals("امروز یک KMC T9 خریدم قیمت خرید شش میلیارد تومان", ambiguous)[0].data.vehicle_id, "", "model name alone must not merge similar vehicles");
const selected = deterministicVoiceProposals("امروز KMC T9 با شناسه داخلی خودرو T9-B خریدم قیمت خرید شش میلیارد تومان", ambiguous)[0];
const conflicted = deterministicVoiceProposals("امروز KMC T9 با شناسه داخلی خودرو T9-B و پلاک 11 ایران 111 و 11 خریدم قیمت خرید شش میلیارد تومان", ambiguous)[0];
assert.deepEqual({ selectedId:selected.data.vehicle_id, conflictQuestion:conflicted.questions.some((question) => question.includes("شناسه و پلاک")) }, { selectedId:"T9-B", conflictQuestion:true }, "explicit identity selects safely and conflicting identity is blocked");
checks += 2;

const expense = deterministicVoiceProposals("هزینه صافکاری این خودرو پنجاه میلیون تومان پرداخت شد");
assert.equal(expense[0].type, "expense");
assert.equal(expense[0].data.amount_value, 50_000_000);
checks += 2;

const fallback = deterministicVoiceProposals("امروز خودرو را برای بررسی بردیم");
assert.equal(fallback[0].type, "report");
assert.match(fallback[0].data.report_text, /بررسی/);
checks += 2;

assert.deepEqual(deterministicVoiceProposals(""), []);
checks += 1;

console.log(`Release 18 voice parser checks passed: ${checks}`);
