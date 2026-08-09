import assert from "node:assert/strict";
import worker from "../src/worker-v18.js";

const storedObjects = [];
const storedProposals = [];
const mutations = [];
let transcriptionOptions = null;

const env = {
  DB: {
    prepare(sql) {
      const normalized = String(sql).replace(/\s+/g, " ").trim();
      const allResult = async () => {
        if (normalized.startsWith("SELECT id,name,plate,status,current_location,current_responsible FROM vehicles")) return { results:[] };
        if (normalized.startsWith("SELECT display_name AS name,entity_group AS contact_group,mobile FROM contact_entities")) return { results:[] };
        if (normalized.startsWith("SELECT title AS name,category FROM service_catalog")) return { results:[] };
        throw new Error(`Unexpected all query: ${normalized}`);
      };
      return {
        all: allResult,
        bind(...values) {
          return {
            async first() {
              if (normalized.includes("FROM auth_sessions")) return { person_id:"pejman" };
              throw new Error(`Unexpected first query: ${normalized}`);
            },
            all: allResult,
            async run() {
              mutations.push({ sql:normalized, values });
              if (normalized.startsWith("INSERT INTO voice_proposals")) storedProposals.push(values);
              return { success:true };
            },
          };
        },
      };
    },
  },
  BUCKET: {
    async put(key, body, options) {
      storedObjects.push({ key, body, options });
    },
  },
  AI: {
    async run(model, options) {
      if (String(model).includes("whisper")) {
        transcriptionOptions = options;
        return { text:"امروز یک KMC T9 خریدم قیمت خرید شش میلیارد و هفتصد میلیون تومان بود" };
      }
      return { response:{ proposals:[] } };
    },
  },
};

const bytes = new Uint8Array(2200);
bytes.fill(7);
const form = new FormData();
form.append("audio", new File([bytes], "purchase.webm", { type:"audio/webm" }));
form.append("durationSeconds", "12");

const response = await worker.fetch(new Request("https://cartable.example/api/voice-notes", {
  method:"POST",
  headers:{ cookie:"parsacar_session=voice-endpoint-test", origin:"https://cartable.example" },
  body:form,
}), env, { waitUntil() {} });

assert.equal(response.status, 201);
const body = await response.json();
assert.equal(body.note.aiStatus, "آماده تأیید");
assert.match(body.note.transcript, /شش میلیارد/);
assert.equal(body.proposals.length, 1);
assert.equal(body.proposals[0].actionType, "vehicle_intake");
assert.equal(body.proposals[0].data.purchase_price_value, 6_700_000_000);
assert.equal(body.proposals[0].data.purchase_price_unit, "تومان");
assert.equal(body.proposals[0].status, "نیازمند تکمیل");
assert.ok(body.proposals[0].questions.some((question) => question.includes("شناسه داخلی خودرو")));
assert.equal(storedObjects.length, 1, "raw audio is stored before analysis");
assert.match(storedObjects[0].key, /^voice\//);
assert.equal(transcriptionOptions.language, "fa", "Persian is explicit");
assert.equal(transcriptionOptions.beam_size, 8, "accuracy-oriented beam search is enabled");
assert.match(transcriptionOptions.initial_prompt, /پژمان آقمیان.*علیرضا محمودی.*زهرا نوعی/, "Parsacar names and glossary guide transcription");
assert.equal(storedProposals.length, 1, "fallback proposal is persisted");
assert.ok(mutations.some((entry) => entry.sql.includes("ai_status='آماده تأیید'")), "voice note leaves processing state");
assert.equal(response.headers.get("x-frame-options"), "DENY");

console.log("Release 18 voice endpoint checks passed: 17");
