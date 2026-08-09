import assert from "node:assert/strict";
import worker from "../src/worker-v18.js";

let draft = null;
let task = null;
let taskInsertCount = 0;
const notifications = [];

function statement(sql) {
  const normalized = String(sql).replace(/\s+/g, " ").trim();
  return {
    bind(...values) {
      return {
        sql: normalized,
        values,
        async first() {
          if (normalized.includes("FROM auth_sessions")) return { person_id:"pejman" };
          if (normalized === "SELECT * FROM action_drafts WHERE id=?") return draft && draft.id === values[0] ? { ...draft } : null;
          if (normalized.startsWith("SELECT status,created_entity_type,created_entity_id FROM action_drafts")) return draft ? { status:draft.status, created_entity_type:draft.created_entity_type, created_entity_id:draft.created_entity_id } : null;
          if (normalized.startsWith("SELECT created_entity_id FROM action_drafts")) return draft?.status === "تأییدشده" ? { created_entity_id:draft.created_entity_id } : null;
          if (normalized.startsWith("SELECT id,title,description,assignee,priority FROM tasks")) return task && String(task.id) === String(values[0]) ? { ...task } : null;
          throw new Error(`Unexpected first query: ${normalized}`);
        },
        async run() {
          if (normalized.startsWith("INSERT INTO action_drafts")) {
            draft = { id:values[0], created_by:values[1], source_type:"دستیار پارساکار", action_type:values[2], title:values[3], payload_json:values[4], confidence:values[5], status:"پیش‌نویس", created_entity_type:null, created_entity_id:null };
            return { success:true, meta:{ changes:1 } };
          }
          if (normalized.startsWith("UPDATE action_drafts SET status='در حال ثبت'")) {
            if (draft?.id === values[0] && draft.status === "پیش‌نویس") {
              draft.status = "در حال ثبت";
              return { success:true, meta:{ changes:1 } };
            }
            return { success:true, meta:{ changes:0 } };
          }
          if (normalized.startsWith("UPDATE action_drafts SET status='پیش‌نویس'")) {
            if (draft?.id === values[0] && draft.status === "در حال ثبت" && !draft.created_entity_id) draft.status = "پیش‌نویس";
            return { success:true, meta:{ changes:1 } };
          }
          if (normalized.startsWith("INSERT INTO app_notifications")) {
            notifications.push({ target:values[1], actor:values[2], eventType:values[3], title:values[4], link:values[6], entityId:values[8] });
            return { success:true, meta:{ changes:1 } };
          }
          throw new Error(`Unexpected run statement: ${normalized}`);
        },
      };
    },
  };
}

const env = {
  DB: {
    prepare: statement,
    async batch(statements) {
      for (const item of statements) {
        if (item.sql.startsWith("INSERT INTO tasks")) {
          taskInsertCount += 1;
          task = { id:501, title:item.values[0], description:item.values[1], assignee:item.values[2], created_by:item.values[3], due_at:item.values[4], priority:item.values[5] };
        } else if (item.sql.startsWith("UPDATE action_drafts SET status='تأییدشده'")) {
          assert.equal(draft.status, "در حال ثبت");
          draft.status = "تأییدشده";
          draft.confirmed_by = item.values[0];
          draft.created_entity_type = "task";
          draft.created_entity_id = String(task.id);
        } else if (item.sql.startsWith("INSERT INTO audit_logs")) {
          assert.equal(draft.status, "تأییدشده");
        } else {
          throw new Error(`Unexpected batch statement: ${item.sql}`);
        }
      }
      return statements.map(() => ({ success:true, meta:{ changes:1 } }));
    },
  },
};

function post(path, body) {
  return new Request(`https://cartable.example${path}`, {
    method:"POST",
    headers:{ cookie:"parsacar_session=assistant-test", origin:"https://cartable.example", "content-type":"application/json; charset=utf-8" },
    body:JSON.stringify(body),
  });
}

let checks = 0;
const proposed = await worker.fetch(post("/api/assistant", { message:"برای داریوش وظیفه پیگیری تحویل خودرو را فوری تعریف کن" }), env, {});
assert.equal(proposed.status, 200); checks += 1;
const proposedBody = await proposed.json();
assert.equal(proposedBody.actions.length, 1); checks += 1;
assert.equal(proposedBody.actions[0].requiresConfirmation, true); checks += 1;
assert.equal(taskInsertCount, 0, "assistant does not mutate tasks before confirmation"); checks += 1;

const draftId = proposedBody.actions[0].id;
const confirmed = await worker.fetch(post(`/api/assistant/drafts/${draftId}/confirm`, {}), env, {});
assert.equal(confirmed.status, 200); checks += 1;
const confirmedBody = await confirmed.json();
assert.equal(confirmedBody.entityType, "task"); checks += 1;
assert.equal(confirmedBody.entityId, "501"); checks += 1;
assert.equal(taskInsertCount, 1); checks += 1;
assert.equal(notifications.length, 1); checks += 1;
assert.deepEqual({ target:notifications[0].target, link:notifications[0].link }, { target:"dariush", link:"/employee-v18#tasks" }); checks += 1;

const repeated = await worker.fetch(post(`/api/assistant/drafts/${draftId}/confirm`, {}), env, {});
assert.equal(repeated.status, 200); checks += 1;
const repeatedBody = await repeated.json();
assert.equal(repeatedBody.entityId, "501"); checks += 1;
assert.equal(taskInsertCount, 1, "repeated confirmation is idempotent"); checks += 1;
assert.equal(notifications.length, 1, "repeated confirmation does not notify twice"); checks += 1;

console.log(`Release 18 assistant confirmation checks passed: ${checks}`);
