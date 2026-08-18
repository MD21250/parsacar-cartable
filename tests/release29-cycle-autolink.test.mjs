import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const root=path.resolve(import.meta.dirname,"..");
const drizzleDir=path.join(root,"drizzle");
function db(){const d=new DatabaseSync(":memory:");d.exec("PRAGMA foreign_keys=ON");for(const file of fs.readdirSync(drizzleDir).filter(x=>/^\d+.*\.sql$/.test(x)).sort())d.exec(fs.readFileSync(path.join(drizzleDir,file),"utf8").replaceAll("--> statement-breakpoint",";"));return d;}
function vehicle(d,id){d.prepare("INSERT INTO vehicles (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold) VALUES (?,?,?,'ورود','موجود','green','داخل',0)").run(id,id,`TEMP-${id}`);d.prepare("INSERT INTO vehicle_ownership_cycles (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by) VALUES (?,?,1,'مالکیتی','2026-03-21','فعال','test')").run(`C-${id}`,id);}

test("writers with explicit business dates attach to the matching cycle",()=>{
 const d=db();vehicle(d,"AUTO-A");
 d.prepare("INSERT INTO business_forms (id,form_type,entry_date,vehicle_id,title,payload_json,created_by) VALUES ('F-A','purchase_contract','2026-03-21','AUTO-A','قرارداد تست','{}','test')").run();
 d.prepare("INSERT INTO domain_records (id,domain_type,status,vehicle_id,created_by,occurred_on) VALUES ('D-A','vehicle_deal','ثبت‌شده','AUTO-A','test','2026-03-21')").run();
 d.prepare("INSERT INTO vehicle_deals (id,source_submission_id,deal_kind,vehicle_id,deal_date,counterparty,total_price_rial,deposit_rial,delivery_status,created_by) VALUES ('D-A','F-A','خرید خودرو','AUTO-A','2026-03-21','فروشنده',1000,0,'تحویل','test')").run();
 d.prepare("INSERT INTO vehicle_expenses (vehicle_id,title,expense_type,amount_rial,expense_date,payment_status,document_status,description,created_by) VALUES ('AUTO-A','هزینه','خدمات',100,'2026-03-22','ثبت‌شده','تستی','','test')").run();
 d.prepare("INSERT INTO tasks (title,description,vehicle_id,assignee,created_by,status) VALUES ('تست','تست','AUTO-A','داریوش سعادتی','test','جدید')").run();
 d.prepare("INSERT INTO inventory_items (name,unit) VALUES ('قطعه تست','عدد')").run();
 d.prepare("INSERT INTO inventory_movements (item_id,vehicle_id,movement_type,quantity,performed_by) VALUES (1,'AUTO-A','نصب',1,'test')").run();
 assert.equal(d.prepare("SELECT ownership_cycle_id FROM vehicle_deal_cycles WHERE deal_id='D-A'").get().ownership_cycle_id,"C-AUTO-A");
 assert.equal(d.prepare("SELECT ownership_cycle_id FROM vehicle_expense_cycles").get().ownership_cycle_id,"C-AUTO-A");
 assert.equal(d.prepare("SELECT COUNT(*) c FROM task_cycles").get().c,0);
 assert.equal(d.prepare("SELECT COUNT(*) c FROM inventory_movement_cycles").get().c,0);
 for (const entityType of ["task","inventory_movement"]) {
  const gap=d.prepare("SELECT * FROM vehicle_cycle_link_gaps_v21 WHERE entity_type=?").get(entityType);
  assert.equal(gap.vehicle_id,"AUTO-A");
 }
 assert.equal(d.prepare("SELECT COUNT(*) c FROM vehicle_cycle_link_mismatches_v21").get().c,0);
});

test("records on a vehicle without active cycle remain visible as integrity gaps",()=>{
 const d=db();d.prepare("INSERT INTO vehicles (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold) VALUES ('NO-C','بدون چرخه','NO-C','ورود','موجود','green','داخل',0)").run();
 d.prepare("INSERT INTO vehicle_expenses (vehicle_id,title,expense_type,amount_rial,expense_date,payment_status,document_status,description,created_by) VALUES ('NO-C','هزینه بدون چرخه','خدمات',100,'2026-03-22','ثبت‌شده','تستی','','test')").run();
 assert.equal(d.prepare("SELECT COUNT(*) c FROM vehicle_expense_cycles").get().c,0);
 const gap=d.prepare("SELECT * FROM vehicle_cycle_link_gaps_v21 WHERE entity_type='vehicle_expense'").get();
 assert.equal(gap.vehicle_id,"NO-C");
});

test("late-recorded expense resolves the cycle at its business date, never the current active cycle",()=>{
 const d=db();
 d.prepare("INSERT INTO vehicles (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold) VALUES ('RETURN-A','خودروی بازگشتی','TEMP-RETURN-A','ورود','موجود','green','داخل',0)").run();
 d.prepare("INSERT INTO vehicle_ownership_cycles (id,vehicle_id,cycle_number,cycle_type,opened_on,closed_on,status,created_by) VALUES ('C-RETURN-1','RETURN-A',1,'مالکیتی','2026-01-01','2026-03-31','بسته','test')").run();
 d.prepare("INSERT INTO vehicle_ownership_cycles (id,vehicle_id,cycle_number,cycle_type,opened_on,status,created_by) VALUES ('C-RETURN-2','RETURN-A',2,'مالکیتی','2026-04-15','فعال','test')").run();
 d.prepare("INSERT INTO vehicle_expenses (vehicle_id,title,expense_type,amount_rial,expense_date,payment_status,document_status,description,created_by) VALUES ('RETURN-A','هزینه دیرهنگام','خدمات',100,'2026-02-10','ثبت‌شده','تستی','','test')").run();
 const link=d.prepare("SELECT ownership_cycle_id FROM vehicle_expense_cycles").get();
 assert.equal(link.ownership_cycle_id,"C-RETURN-1");
 assert.notEqual(link.ownership_cycle_id,"C-RETURN-2");
});
