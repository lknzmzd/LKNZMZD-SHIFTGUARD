import {calculateShift, amountCents, summarize} from "./core.mjs";

export const KEY = "shiftguard.v1";
export const MAX_BYTES = 2_000_000;
const LIMIT = 5000;
const fields = ["start", "end", "breakMinutes", "hourlyRate", "premium"];
const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
const money = v => (amountCents(v) / 100).toFixed(2);
const idOK = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const bytes = s => new TextEncoder().encode(s).length;
function timestamp(s) {
  if(typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s) ||
      !Number.isFinite(Date.parse(s)) || new Date(s).toISOString() !== s) throw Error("Invalid change timestamp.");
  return s;
}
export function normalizeShift(s, id = s?.id) {
  if(!object(s) || !idOK(id) || fields.some(k=>!Object.hasOwn(s,k))) throw Error("Invalid shift record.");
  const rest = s.breakMinutes;
  if(!(typeof rest === "number" || (typeof rest === "string" && /^\d{1,4}$/.test(rest)))) throw Error("Invalid break minutes.");
  for(const k of ["hourlyRate","premium"]) if(typeof s[k] !== "string" && typeof s[k] !== "number") throw Error("Invalid monetary field.");
  const c = {id, start:s.start, end:s.end, breakMinutes:Number(rest), hourlyRate:money(s.hourlyRate), premium:money(s.premium)};
  calculateShift(c);
  return c;
}
function sorted(map) {return [...map.values()].sort((a,b)=>a.start.localeCompare(b.start));}
function insert(map, s) {
  if(map.has(s.id)) throw Error("Duplicate shift ID.");
  // Canonical date strings have chronological lexical ordering.
  for(const x of map.values()) if(s.start<x.end && s.end>x.start) throw Error("Shift overlaps an existing entry.");
  map.set(s.id,s);
}
function replay(raw) {
  if(!object(raw) || raw.version!==2 || !Array.isArray(raw.baseline) || !Array.isArray(raw.changes)) throw Error("Unsupported backup format.");
  if(raw.baseline.length>LIMIT || raw.changes.length>LIMIT) throw Error("Record or change limit exceeded.");
  const map=new Map(), used=new Set();
  const baseline=raw.baseline.map(s=>{
    const n=normalizeShift(s);insert(map,n);used.add(n.id);return n;
  });
  const changes=raw.changes.map(e=>{
    if(!object(e) || !["add","edit","delete"].includes(e.action) || !idOK(e.id)) throw Error("Invalid change entry.");
    const at=timestamp(e.at);
    if(typeof e.reason!=="string" || e.reason.length>250 || !e.reason.trim()) throw Error("Missing or invalid correction reason.");
    const reason=e.reason.trim(), current=map.get(e.id);
    const before=e.before===null?null:normalizeShift(e.before);
    const after=e.after===null?null:normalizeShift(e.after);
    if((before && before.id!==e.id)||(after && after.id!==e.id)) throw Error("Change ID mismatch.");
    if(e.action==="add"){
      if(before!==null || !after || used.has(e.id)) throw Error("Invalid add history.");
      insert(map,after);used.add(e.id);
    }else{
      if(!current || !before || !same(current,before)) throw Error("Change history does not match previous record.");
      if(e.action==="edit" && (!after || same(before,after))) throw Error("Invalid or unchanged edit.");
      if(e.action==="delete" && after!==null) throw Error("Invalid deletion history.");
      map.delete(e.id);
      if(after)insert(map,after);
    }
    return {action:e.action,id:e.id,at,reason,before,after};
  });
  if(map.size>LIMIT) throw Error("Shift limit exceeded.");
  return {state:{version:2,baseline,changes},shifts:sorted(map)};
}
export function decode(value) {
  if(typeof value !== "string" || bytes(value)>MAX_BYTES) throw Error("Backup exceeds the 2 MB limit.");
  let raw;
  try {raw=JSON.parse(value);} catch {throw Error("Invalid JSON file.");}
  // v0.1 storage was an array; its exported backup was {version:1,shifts}.
  const legacy=Array.isArray(raw)?raw:object(raw)&&raw.version===1?raw.shifts:null;
  if(Array.isArray(legacy)){
    if(legacy.length>LIMIT)throw Error("Shift limit exceeded.");
    const baseline=legacy.map((s,i)=>normalizeShift(s,"legacy-"+(i+1)));
    return replay({version:2,baseline,changes:[]});
  }
  return replay(raw);
}
export function emptyLedger(){return replay({version:2,baseline:[],changes:[]});}
export function encode(ledger) {
  const raw=JSON.stringify(ledger.state);
  if(bytes(raw)>MAX_BYTES) throw Error("Ledger is too large. Export it and keep a separate archive.");
  return raw;
}
export function change(ledger, {action,id,shift,reason,at}) {
  const before=ledger.shifts.find(s=>s.id===id)??null;
  const after=action==="delete"?null:normalizeShift(shift,id);
  const event={action,id,at,reason,before,after};
  return replay({...ledger.state,changes:[...ledger.state.changes,event]});
}
export function monthCSV(ledger, month) {
  summarize(ledger.shifts,month);
  const rows=[["shift_id","start_local","end_local","unpaid_break_minutes","paid_minutes","paid_hours","hourly_rate_eur","base_gross_eur","premium_eur","expected_gross_eur"]];
  for(const s of ledger.shifts) {
    if(!s.start.startsWith(month))continue;
    const c=calculateShift(s);
    rows.push([s.id,s.start,s.end,s.breakMinutes,c.paid,(c.paid/60).toFixed(2),s.hourlyRate,(c.base/100).toFixed(2),s.premium,(c.gross/100).toFixed(2)]);
  }
  // Imported IDs can begin with '-' (spreadsheet formula marker).
  const cell=v=>{
    let s=String(v);
    if(/^[=+\-@\t\r]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  };
  return rows.map(r=>r.map(cell).join(",")).join("\r\n")+"\r\n";
}
export function readStore(storage) {
  const raw=storage.getItem(KEY);
  try {return {raw,ledger:raw===null?emptyLedger():decode(raw),error:null};}
  catch(e){return {raw,ledger:null,error:e.message};}
}
export function writeStore(storage, expectedRaw, ledger) {
  const raw=encode(ledger);
  if(storage.getItem(KEY)!==expectedRaw) throw Error("Records changed in another tab. Reload before saving or restoring.");
  storage.setItem(KEY,raw);
  return raw;
}
