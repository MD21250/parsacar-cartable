import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root=path.resolve(import.meta.dirname,"..");
const routing=fs.readFileSync(path.join(root,"worker","index.ts"),"utf8");

test("canonical vehicle routing consumes authorization flags without named-user rules",()=>{
  for (const namedIdentity of ["pejman","mobin","alireza","amir","پژمان","مبین","علیرضا","امیر"]) {
    assert.doesNotMatch(routing,new RegExp(namedIdentity,"iu"));
  }
  assert.match(routing,/canRegisterVehicle:\s*Boolean\(user\.canRegisterVehicle\)/);
  assert.match(routing,/canOperate:\s*Boolean\(user\.canOperate\)/);
  assert.match(routing,/isManager:\s*Boolean\(user\.isManager\)/);
});
