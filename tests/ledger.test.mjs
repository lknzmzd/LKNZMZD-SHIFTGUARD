import test from "node:test";
import assert from "node:assert/strict";
import {KEY,decode,encode,emptyLedger,change,monthCSV,readStore,writeStore} from "../src/ledger.mjs";
import {calculateShift,summarize} from "../src/core.mjs";
const shift={start:"2026-12-17T15:00",end:"2026-12-18T00:00",breakMinutes:"60",hourlyRate:"20",premium:"15.50"};
const next={...shift,start:"2026-12-18T00:00",end:"2026-12-18T09:00"};
const at="2026-12-19T13:00:00.000Z";
const add=(ledger,id="s1",s=shift)=>change(ledger,{action:"add",id,shift:s,reason:"Recorded",at});
const edit=(ledger,id="s1",s={...shift,breakMinutes:"30"})=>change(ledger,{action:"edit",id,shift:s,reason:"Corrected break",at});
const del=(ledger,id="s1")=>change(ledger,{action:"delete",id,reason:"Duplicate",at});
const memory=initial=>{let value=initial;return {getItem:key=>{assert.equal(key,KEY);return value;},setItem:(key,raw)=>{assert.equal(key,KEY);value=raw;}};};
test("old browser arrays and exported version-1 JSON migrate with equal calculations",()=>{
  for(const raw of [JSON.stringify([shift,next]),JSON.stringify({version:1,shifts:[shift,next]})]){
    const x=decode(raw);
    assert.equal(x.shifts.length,2);
    assert.equal(x.state.changes.length,0);
    assert.equal(x.shifts[0].id,"legacy-1");
    assert.deepEqual(summarize(x.shifts,"2026-12"),summarize([shift,next],"2026-12"));
    assert.deepEqual(decode(encode(x)),x);
  }
});
test("migration reads but does not mutate prior storage",()=>{
  const raw=JSON.stringify([shift]);const storage=memory(raw);
  assert.equal(readStore(storage).ledger.shifts.length,1);assert.equal(storage.getItem(KEY),raw);
});
test("add, edit, delete retain before-and-after values and stable ID",()=>{
  const first=add(emptyLedger()), corrected=edit(first), deleted=del(corrected);
  assert.equal(corrected.shifts[0].id,"s1");
  assert.equal(first.shifts[0].breakMinutes,60);
  assert.equal(corrected.shifts[0].breakMinutes,30);
  assert.equal(corrected.state.changes[1].before.breakMinutes,60);
  assert.equal(corrected.state.changes[1].after.breakMinutes,30);
  assert.equal(deleted.shifts.length,0);
  assert.equal(deleted.state.changes[2].before.breakMinutes,30);
  assert.equal(deleted.state.changes[2].after,null);
  assert.deepEqual(decode(encode(deleted)),deleted);
});
test("legacy shift can be edited with historical baseline retained",()=>{
  const l=decode(JSON.stringify([shift]));const n=edit(l,"legacy-1");
  assert.equal(n.state.baseline[0].breakMinutes,60);assert.equal(n.shifts[0].breakMinutes,30);
});
test("overlap, duplicate/reused IDs, missing IDs and no-op edits are rejected",()=>{
  const l=add(emptyLedger());
  assert.throws(()=>add(l,"s2",shift),/overlap/);
  assert.throws(()=>add(l,"s1",next),/history/);
  assert.throws(()=>add(del(l)),/history/);
  assert.throws(()=>edit(l,"missing"),/previous record/);
  assert.throws(()=>del(l,"missing"),/previous record/);
  assert.throws(()=>edit(l,"s1",shift),/unchanged/);
  assert.equal(add(l,"s2",next).shifts.length,2);
});
test("overlapping edit is rejected without changing source",()=>{
  const l=add(add(emptyLedger()),"s2",next), snapshot=encode(l);
  assert.throws(()=>edit(l,"s2",{...next,start:"2026-12-17T23:00"}),/overlap/);
  assert.equal(encode(l),snapshot);
});
test("month-crossing edit changes totals without changing the prior record",()=>{
  const l=add(emptyLedger());
  const n=edit(l,"s1",{...shift,start:"2027-01-01T15:00",end:"2027-01-02T00:00"});
  assert.equal(summarize(n.shifts,"2026-12").gross,0);
  assert.equal(summarize(n.shifts,"2027-01").gross,17550);
});
test("strict import rejects malformed, hostile, oversized, invalid and overlapping data",()=>{
  for(const value of ["{","null","[]".repeat(1_000_001),JSON.stringify({version:99}),JSON.stringify({version:1,shifts:null}),JSON.stringify([shift,shift]),JSON.stringify([null]),JSON.stringify([{...shift,breakMinutes:null}]),JSON.stringify([{...shift,breakMinutes:true}]),JSON.stringify([{...shift,breakMinutes:" "}]),JSON.stringify([{...shift,hourlyRate:"-20"}]),JSON.stringify([{...shift,premium:"0.001"}]),JSON.stringify([{...shift,start:"2026-02-30T12:00"}]),JSON.stringify([{...shift,end:shift.start}]),JSON.stringify([{...shift,premium:{}}])]) assert.throws(()=>decode(value));
});
test("import rejects inconsistent or malformed history, IDs and timestamps",()=>{
  const good=edit(add(emptyLedger())).state;
  for(const corrupt of [
    {...good,changes:[good.changes[1]]},
    {...good,changes:[good.changes[0],{...good.changes[1],before:{...good.changes[1].before,breakMinutes:20}}]},
    {...good,changes:[{...good.changes[0],at:"not-a-date"}]},
    {...good,changes:[{...good.changes[0],reason:" "}]},
    {...good,changes:[{...good.changes[0],id:"different"}]},
    {...good,changes:[{...good.changes[0],action:"destroy"}]},
    {...good,changes:[{...good.changes[0],before:good.changes[0].after}]},
    {...good,changes:[good.changes[0],good.changes[0]]},
    {...good,baseline:[good.changes[0].after,good.changes[0].after]},
  ])assert.throws(()=>decode(JSON.stringify(corrupt)));
});
test("export CSV uses selected month, exact cents and formula-safe IDs",()=>{
  let l=add(emptyLedger(),"-1");
  l=add(l,"s2",{...next,start:"2027-01-01T00:00",end:"2027-01-01T09:00"});
  const csv=monthCSV(l,"2026-12");assert.match(csv,/"'-1","2026-12-17T15:00","2026-12-18T00:00","60","480","8.00","20.00","160.00","15.50","175.50"/);
  assert.equal(csv.trim().split("\r\n").length,2);
  assert.equal(monthCSV(l,"2026-11").trim().split("\r\n").length,1);
  assert.throws(()=>monthCSV(l,"not-month"));
});
test("storage failure or stale source cannot silently replace records",()=>{
  const storage=memory(null);const original=readStore(storage);
  const a=add(original.ledger);
  const raw=writeStore(storage,original.raw,a);assert.equal(readStore(storage).raw,raw);
  assert.throws(()=>writeStore(storage,original.raw,emptyLedger()),/another tab/);
  assert.equal(readStore(storage).ledger.shifts.length,1);
  const fail={getItem:()=>raw,setItem:()=>{throw Error("Quota exceeded");}};
  assert.throws(()=>writeStore(fail,raw,a),/Quota exceeded/);
});
test("unreadable data remains available and validated recovery works",()=>{
  const storage=memory("broken");const source=readStore(storage);
  assert.equal(source.ledger,null);assert.equal(source.raw,"broken");
  const valid=add(emptyLedger());writeStore(storage,source.raw,valid);
  assert.deepEqual(readStore(storage).ledger,valid);
});
test("direct core invalid break values fail",()=>{
  for(const breakMinutes of [null,true," ","1e1",{},[]])assert.throws(()=>calculateShift({...shift,breakMinutes}));
});
