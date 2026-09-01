import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createOrReopenVehicleAsset, changeVehiclePlate } from "../src/vehicle-intake-v21.js";
import { resolveVehicleReference } from "../src/vehicle-identity-v21.js";

const root = path.resolve(import.meta.dirname, "..");
const drizzleDir = path.join(root, "drizzle");

class D1Statement {
  constructor(db, sql, args = []) { this.db=db; this.sql=sql; this.args=args; }
  bind(...args) { return new D1Statement(this.db,this.sql,args); }
  async first() { return this.db.prepare(this.sql).get(...this.args) || null; }
  async all() { return { results:this.db.prepare(this.sql).all(...this.args) }; }
  async run() { const r=this.db.prepare(this.sql).run(...this.args); return { success:true, meta:{ changes:Number(r.changes||0), last_row_id:Number(r.lastInsertRowid||0) } }; }
}
class D1Database {
  constructor(db) { this.db=db; }
  prepare(sql) { return new D1Statement(this.db,sql); }
  async batch(statements) {
    this.db.exec("BEGIN");
    try { const out=[]; for (const statement of statements) out.push(await statement.run()); this.db.exec("COMMIT"); return out; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
}
function fullDb() {
  const raw=new DatabaseSync(":memory:"); raw.exec("PRAGMA foreign_keys=ON");
  for (const file of fs.readdirSync(drizzleDir).filter((x)=>/^\d+.*\.sql$/.test(x)).sort()) raw.exec(fs.readFileSync(path.join(drizzleDir,file),"utf8").replaceAll("--> statement-breakpoint",";"));
  raw.exec(fs.readFileSync(path.join(drizzleDir,"pilot","0005_pilot_vehicle_plate_profiles.sql"),"utf8"));
  raw.prepare("INSERT OR IGNORE INTO people (id,full_name,role,access_level,active) VALUES ('pejman','پژمان آقمیان','مدیر مجموعه','full',1)").run();
  return { raw, DB:new D1Database(raw) };
}
const profile={ id:"pejman", fullName:"پژمان آقمیان", isManager:true, canOperate:true, canRegisterVehicle:true };
async function payload(response) { const text=await response.text(); return { status:response.status, body:JSON.parse(text) }; }

test("canonical intake creates immutable VIN asset, active cycle, temporal plate and staff alias", async () => {
  const { raw, DB }=fullDb();
  const result=await payload(await createOrReopenVehicleAsset({DB},profile,{
    vehicleId:"VEH-CANON-A", name:"پیکاپ تست", fullVin:"JN1CPUD22Z0123456", plate:"33 ایران 636 و 75", openedAt:"2026-04-09T09:30:00Z", cycleType:"مالکیتی", modelYear:1392, color:"سفید"
  }));
  assert.equal(result.status,201);
  assert.equal(result.body.vehicleId,"VEH-CANON-A");
  assert.equal(result.body.cycleNumber,1);
  assert.equal(result.body.operationalAlias,"636");
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM vehicle_asset_identities WHERE full_vin='JN1CPUD22Z0123456'").get().c,1);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM vehicle_ownership_cycles WHERE vehicle_id='VEH-CANON-A' AND status='فعال'").get().c,1);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM vehicle_plate_assignments WHERE vehicle_id='VEH-CANON-A' AND valid_to IS NULL").get().c,1);
});

test("canonical intake permits a pending VIN while retaining the required temporal plate identity", async () => {
  const { raw, DB }=fullDb();
  const result=await payload(await createOrReopenVehicleAsset({DB},profile,{
    vehicleId:"VEH-PENDING-VIN",name:"پیکاپ تست بدون VIN",fullVin:"",plate:"11 ایران 111 ب 11",openedAt:"2026-09-01T08:00:00Z"
  }));
  assert.equal(result.status,201);
  assert.equal(result.body.fullVin,null);
  const identity=raw.prepare("SELECT full_vin,vin_last9,identity_status,confirmed_at FROM vehicle_asset_identities WHERE vehicle_id='VEH-PENDING-VIN'").get();
  assert.equal(identity.full_vin,null);
  assert.equal(identity.vin_last9,null);
  assert.equal(identity.identity_status,"نیازمند تکمیل");
  assert.equal(identity.confirmed_at,null);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM vehicle_plate_assignments WHERE vehicle_id='VEH-PENDING-VIN'").get().c,1);
});

test("same VIN reopens the same asset as cycle 2 instead of creating another vehicle", async () => {
  const { raw, DB }=fullDb();
  const first=(await payload(await createOrReopenVehicleAsset({DB},profile,{ vehicleId:"VEH-RETURN",name:"پیکاپ برگشتی",fullVin:"JNKCP01D7PT100001",plate:"20 ایران 345 ل 73",openedAt:"2026-03-24T09:00:00Z" }))).body;
  raw.prepare("UPDATE vehicle_ownership_cycles SET status='بسته',closed_on='2026-04-14' WHERE id=?").run(first.ownershipCycleId);
  raw.prepare("UPDATE vehicle_plate_assignments SET status='فک‌شده',valid_to='2026-04-14T10:00:00Z' WHERE ownership_cycle_id=?").run(first.ownershipCycleId);
  raw.prepare("UPDATE vehicle_operational_aliases SET status='پایان‌یافته',valid_to='2026-04-14T10:00:00Z' WHERE ownership_cycle_id=?").run(first.ownershipCycleId);
  const second=await payload(await createOrReopenVehicleAsset({DB},profile,{ name:"همان پیکاپ برگشتی",fullVin:"jnk-cp01d7-pt100001",plate:"66 ایران 777 د 21",openedAt:"2026-06-01T09:00:00Z" }));
  assert.equal(second.status,201);
  assert.equal(second.body.vehicleId,"VEH-RETURN");
  assert.equal(second.body.cycleNumber,2);
  assert.equal(second.body.reopenedExistingAsset,true);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM vehicles").get().c,1);
  assert.equal(raw.prepare("SELECT COUNT(*) c FROM vehicle_ownership_cycles WHERE vehicle_id='VEH-RETURN'").get().c,2);
});

test("a detached plate can later be reused on a different VIN but overlapping reuse is rejected", async () => {
  const { raw, DB }=fullDb();
  const a=await payload(await createOrReopenVehicleAsset({DB},profile,{ vehicleId:"VEH-PA",name:"A",fullVin:"1N6AD0EV9FN700001",plate:"61 ایران 657 و 65",openedAt:"2026-03-25T08:00:00Z" }));
  assert.equal(a.status,201);
  const overlap=await payload(await createOrReopenVehicleAsset({DB},profile,{ vehicleId:"VEH-PB",name:"B",fullVin:"1N6AD0EV9FN700002",plate:"61 ایران 657 و 65",openedAt:"2026-04-01T08:00:00Z" }));
  assert.equal(overlap.status,409);
  raw.prepare("UPDATE vehicle_plate_assignments SET status='فک‌شده',valid_to='2026-05-01T10:00:00Z' WHERE vehicle_id='VEH-PA'").run();
  raw.prepare("UPDATE vehicle_operational_aliases SET status='پایان‌یافته',valid_to='2026-05-01T10:00:00Z' WHERE vehicle_id='VEH-PA'").run();
  raw.prepare("UPDATE vehicle_ownership_cycles SET status='بسته',closed_on='2026-05-01' WHERE vehicle_id='VEH-PA'").run();
  const later=await payload(await createOrReopenVehicleAsset({DB},profile,{ vehicleId:"VEH-PB",name:"B",fullVin:"1N6AD0EV9FN700002",plate:"61 ایران 657 و 65",openedAt:"2026-07-01T08:00:00Z" }));
  assert.equal(later.status,201);
  assert.equal(later.body.vehicleId,"VEH-PB");
});

test("plate change keeps the asset/cycle and closes previous assignment at the exact timestamp", async () => {
  const { raw, DB }=fullDb();
  const created=(await payload(await createOrReopenVehicleAsset({DB},profile,{ vehicleId:"VEH-CHANGE",name:"پیکاپ",fullVin:"1N6AD0EV9FN700003",plate:"20 ایران 345 ل 73",openedAt:"2026-03-24T08:00:00Z" }))).body;
  const changed=await payload(await changeVehiclePlate({DB},profile,"VEH-CHANGE",{ plate:"33 ایران 636 و 75",occurredAt:"2026-04-09T10:15:00Z",reason:"تعویض پلاک مهندس" }));
  assert.equal(changed.status,201);
  assert.equal(changed.body.ownershipCycleId,created.ownershipCycleId);
  const rows=raw.prepare("SELECT plate_display,valid_from,valid_to,status FROM vehicle_plate_assignments WHERE vehicle_id='VEH-CHANGE' ORDER BY valid_from").all();
  assert.equal(rows.length,2);
  assert.equal(rows[0].valid_to,"2026-04-09T10:15:00.000Z");
  assert.equal(rows[1].valid_from,"2026-04-09T10:15:00.000Z");
  const before=await resolveVehicleReference(DB,{reference:"20 ایران 345 ل 73",occurredOn:"2026-04-09T10:14:59Z"});
  const after=await resolveVehicleReference(DB,{reference:"33 ایران 636 و 75",occurredOn:"2026-04-09T10:15:01Z"});
  assert.equal(before.vehicleId,"VEH-CHANGE");
  assert.equal(after.vehicleId,"VEH-CHANGE");
});

test("date-only lookup is intentionally ambiguous if a plate was detached and reassigned during that day", async () => {
  const { raw, DB }=fullDb();
  const a=(await payload(await createOrReopenVehicleAsset({DB},profile,{ vehicleId:"VEH-DAY-A",name:"A",fullVin:"1N6AD0EV9FN700004",plate:"44 ایران 888 ب 44",openedAt:"2026-05-01T08:00:00Z" }))).body;
  raw.prepare("UPDATE vehicle_plate_assignments SET status='فک‌شده',valid_to='2026-05-10T10:00:00Z' WHERE vehicle_id='VEH-DAY-A'").run();
  raw.prepare("UPDATE vehicle_operational_aliases SET status='پایان‌یافته',valid_to='2026-05-10T10:00:00Z' WHERE vehicle_id='VEH-DAY-A'").run();
  raw.prepare("UPDATE vehicle_ownership_cycles SET status='بسته',closed_on='2026-05-10' WHERE id=?").run(a.ownershipCycleId);
  const b=await payload(await createOrReopenVehicleAsset({DB},profile,{ vehicleId:"VEH-DAY-B",name:"B",fullVin:"1N6AD0EV9FN700005",plate:"44 ایران 888 ب 44",openedAt:"2026-05-10T14:00:00Z" }));
  assert.equal(b.status,201);
  const byDate=await resolveVehicleReference(DB,{reference:"44 ایران 888 ب 44",occurredOn:"2026-05-10"});
  assert.equal(byDate.status,"ambiguous");
  assert.equal(byDate.requiresConfirmation,true);
  assert.equal(byDate.candidates.length,2);
});

test("D1 guard rejects overlapping temporal plate assignments even if application checks are bypassed", () => {
  const { raw }=fullDb();
  raw.prepare("INSERT INTO vehicles (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold) VALUES ('RAW-A','A','RAW-A','ورود','موجود','green','داخل',0)").run();
  raw.prepare("INSERT INTO vehicles (id,name,plate,lifecycle_stage,status,status_tone,current_location,sold) VALUES ('RAW-B','B','RAW-B','ورود','موجود','green','داخل',0)").run();
  raw.prepare("INSERT INTO vehicle_plate_assignments (id,vehicle_id,plate_display,normalized_plate,valid_from,status,created_by) VALUES ('RAW-PA','RAW-A','55 ایران 555 ج 55','55ایران555ج55','2026-05-01T00:00:00Z','فعال','test')").run();
  assert.throws(()=>raw.prepare("INSERT INTO vehicle_plate_assignments (id,vehicle_id,plate_display,normalized_plate,valid_from,status,created_by) VALUES ('RAW-PB','RAW-B','55 ایران 555 ج 55','55ایران555ج55','2026-05-02T00:00:00Z','فعال','test')").run(),/overlapping plate assignment/);
});

test("date-only intake preserves explicit date precision without inventing a UTC time", async () => {
  const { raw, DB }=fullDb();
  const result=await payload(await createOrReopenVehicleAsset({DB},profile,{
    vehicleId:"VEH-DATE-ONLY",name:"پیکاپ تاریخ‌دار",fullVin:"1N6AD0EV9FN700099",plate:"22 ایران 222 ب 22",entryDate:"2026-06-10"
  }));
  assert.equal(result.status,201);
  assert.equal(raw.prepare("SELECT valid_from FROM vehicle_plate_assignments WHERE vehicle_id='VEH-DATE-ONLY'").get().valid_from,"2026-06-10");
  assert.equal(raw.prepare("SELECT valid_from FROM vehicle_operational_aliases WHERE vehicle_id='VEH-DATE-ONLY'").get().valid_from,"2026-06-10");
});

test("canonical intake rejects a missing entry date instead of silently using current time", async () => {
  const { raw, DB }=fullDb();
  const result=await payload(await createOrReopenVehicleAsset({DB},profile,{
    vehicleId:"VEH-NO-DATE",name:"پیکاپ بدون تاریخ",fullVin:"1N6AD0EV9FN700098",plate:"11 ایران 111 ب 11"
  }));
  assert.equal(result.status,400);
  assert.match(result.body.error,/تاریخ\/زمان ورود/);
  assert.equal(raw.prepare("SELECT COUNT(*) AS c FROM vehicles WHERE id='VEH-NO-DATE'").get().c,0);
});
