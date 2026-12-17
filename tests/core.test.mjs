import {wallMinutes,amountCents,calculateShift,addShift,summarize} from "../src/core.mjs";
import assert from "node:assert/strict";
function runChecks(assert) {
  const s={start:"2026-12-17T15:00",end:"2026-12-18T00:00",breakMinutes:60,hourlyRate:"20.00",premium:"15.50"};
  const a=calculateShift(s);
  assert(a.paid===480,"overnight and break"); assert(a.base===16000,"base pay"); assert(a.gross===17550,"premium");
  assert(summarize([s],"2026-12","170").difference===-550,"shortfall");
  assert(summarize([s],"2027-01").gross===0,"month filter"); assert(summarize([s],"2026-12").difference===null,"missing payslip");
  assert(amountCents("0.01")===1,"exact cents");
  assert(calculateShift({...s,end:"2026-12-17T16:01",breakMinutes:0,hourlyRate:"10",premium:"0"}).base===1017,"cent rounding");
  assert(addShift([s],{...s,start:s.end,end:"2026-12-18T01:00",breakMinutes:0}).length===2,"adjacent shifts");
  for(const [name,fn] of [["overlap",()=>addShift([s],s)],["negative break",()=>calculateShift({...s,breakMinutes:-1})],["break equals duration",()=>calculateShift({...s,breakMinutes:540})],["invalid calendar",()=>wallMinutes("2026-02-30T12:00")],["reverse shift",()=>calculateShift({...s,end:s.start})],["invalid money",()=>amountCents("1.234")],["zero rate",()=>calculateShift({...s,hourlyRate:"0"})]]){
    let rejected=false;try{fn()}catch{rejected=true}assert(rejected,name);
  }
}
let count=0; runChecks((ok,name)=>{assert.ok(ok,name);count++}); console.log(`${count} checks passed`);
