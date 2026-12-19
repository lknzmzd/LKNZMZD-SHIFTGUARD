import {calculateShift,summarize} from "./core.mjs";
import {KEY,MAX_BYTES,readStore,writeStore,decode,encode,change,monthCSV} from "./ledger.mjs";

const $=id=>document.getElementById(id);
const form=$("shift");
const euro=c=>new Intl.NumberFormat(undefined,{style:"currency",currency:"EUR"}).format(c/100);
const field=name=>form.elements.namedItem(name);
const status=message=>{$("status").textContent=message;};
const backupStatus=message=>{$("backup-status").textContent=message;};
let source, stale=false, unavailable=false, busy=false, editing=null, pending=null, importToken=0, auditLimit=20;
try {source=readStore(localStorage);}
catch {unavailable=true;source={raw:null,ledger:null,error:"Browser storage is not accessible."};}
const now=new Date();
$("month").value=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0");

function allowChanges(){return Boolean(source.ledger)&&!stale&&!unavailable&&!busy;}
function syncControls(){
  $("shift-fields").disabled=!allowChanges();
  $("csv").disabled=!source.ledger||stale||busy;
  $("export").disabled=!source.ledger||stale||busy;
  $("raw-export").hidden=source.ledger!==null||source.raw===null;
  $("raw-export").disabled=busy||stale;
  $("import").disabled=stale||unavailable||busy;
  $("restore").disabled=!pending||!$("ack").checked||stale||unavailable||busy;
  for(const button of $("history").querySelectorAll("button"))button.disabled=!allowChanges();
  $("storage-warning").hidden=!source.error&&!stale;
  $("storage-warning").textContent=stale?"Records changed in another tab. Reload this page before continuing. Unsaved form values may be lost.":unavailable?"Browser storage is not accessible. Enable storage or use another browser profile.":source.error?"Stored records could not be opened: "+source.error+" Download the unreadable data before restoring a valid backup.":"";
}
function node(tag,text,className){
  const element=document.createElement(tag);element.textContent=text;
  if(className)element.className=className;
  return element;
}
function resetEdit(){
  editing=null;$("form-title").textContent="Record a shift";$("submit").textContent="Add shift";
  $("reason-label").hidden=true;field("reason").required=false;field("reason").value="";$("cancel").hidden=true;
}
function beginEdit(s){
  if(!allowChanges())return;
  editing=s.id;
  for(const name of ["start","end","breakMinutes","hourlyRate","premium"])field(name).value=s[name];
  field("reason").value="";field("reason").required=true;
  $("form-title").textContent="Correct recorded shift";$("submit").textContent="Save correction";$("reason-label").hidden=false;$("cancel").hidden=false;
  $("entry").scrollIntoView({block:"start"});field("start").focus();
}
function rowButton(label,action){
  const b=node("button",label,"secondary");b.type="button";b.disabled=!allowChanges();b.addEventListener("click",action);return b;
}
function emptyRow(text){
  const row=document.createElement("tr"),td=node("td",text,"empty");td.colSpan=6;row.append(td);$("history").append(row);
}
function details(s){
  if(!s)return "None";
  const c=calculateShift(s);
  return s.start.replace("T"," ")+" → "+s.end.replace("T"," ")+" · "+s.breakMinutes+" min break · €"+s.hourlyRate+"/h · €"+s.premium+" premium · "+euro(c.gross)+" gross";
}
function renderAudit(){
  const entries=source.ledger?.state.changes??[];
  $("audit").replaceChildren();
  $("audit-count").textContent=source.ledger?entries.length+" recorded change(s) · "+source.ledger.state.baseline.length+" legacy record(s) in baseline":"History unavailable";
  if(source.ledger&&!entries.length)$("audit").append(node("p","No changes recorded yet.","muted"));
  for(const e of entries.slice(-auditLimit).reverse()){
    const item=document.createElement("article");item.className="audit-entry";
    item.append(node("strong",({add:"Added",edit:"Corrected",delete:"Deleted"})[e.action]),node("p",new Date(e.at).toLocaleString()+" · "+e.reason,"muted"));
    if(e.before)item.append(node("p","Before: "+details(e.before)));
    if(e.after)item.append(node("p","After: "+details(e.after)));
    $("audit").append(item);
  }
  $("more").hidden=entries.length<=auditLimit;
}
function render(){
  $("metrics").replaceChildren();$("history").replaceChildren();
  if(!source.ledger){
    $("difference").textContent="Records unavailable.";emptyRow("Restore a validated backup to recover records.");
  }else{
    const month=$("month").value;
    try{
      const summary=summarize(source.ledger.shifts,month);
      for(const [label,value] of [["Shifts",summary.count],["Paid hours",(summary.paid/60).toFixed(2)],["Base gross",euro(summary.base)],["Premiums",euro(summary.extra)],["Expected gross",euro(summary.gross)]]){
        const el=document.createElement("div");el.className="metric";el.append(node("span",label),node("strong",value));$("metrics").append(el);
      }
      try{
        if(!$("actual").validity.valid)throw Error("Enter a valid nonnegative gross amount.");
        const {difference}=summarize(source.ledger.shifts,month,$("actual").value);
        $("difference").textContent=difference===null?"Enter a comparable payslip gross amount to compare.":(difference<0?"Payslip below estimate by ":difference>0?"Payslip above estimate by ":"Difference: ")+euro(Math.abs(difference))+". Check the pay period and included components before drawing conclusions.";
      }catch(e){$("difference").textContent=e.message;}
      const rows=source.ledger.shifts.filter(s=>s.start.startsWith(month));
      for(const s of rows){
        const c=calculateShift(s),row=document.createElement("tr");
        for(const v of [s.start.replace("T"," "),s.end.replace("T"," "),s.breakMinutes+" min",(c.paid/60).toFixed(2),euro(c.gross)])row.append(node("td",v));
        const td=document.createElement("td"),actions=document.createElement("div");actions.className="row-actions";
        actions.append(rowButton("Edit",()=>beginEdit(s)),rowButton("Delete",()=>remove(s)));
        td.append(actions);row.append(td);$("history").append(row);
      }
      if(!rows.length)emptyRow("No shifts recorded for this month.");
    }catch(e){$("difference").textContent=e.message;emptyRow("Select a valid month.");}
  }
  renderAudit();syncControls();
}
async function commit(next){
  if(busy||stale||unavailable)throw Error("Storage is not ready for changes.");
  busy=true;syncControls();
  const expected=source.raw;
  try{
    const persist=()=>{
      if(stale)throw Error("Records changed in another tab. Reload before saving.");
      try{source={raw:writeStore(localStorage,expected,next),ledger:next,error:null};}
      catch(e){if(localStorage.getItem(KEY)!==expected)stale=true;throw e;}
    };
    if(navigator.locks?.request)await navigator.locks.request("shiftguard-ledger",persist);
    else persist();
    if(pending&&next!==pending){discard();backupStatus("Current records changed. Select the backup again before restoring.");}
  }finally{busy=false;render();}
}
function newId(){
  return globalThis.crypto.randomUUID?.()??Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
}
async function remove(s){
  if(!allowChanges())return;
  const reason=prompt("Reason for deleting this shift (required, up to 250 characters):");
  if(reason===null)return;
  try{
    const next=change(source.ledger,{action:"delete",id:s.id,reason,at:new Date().toISOString()});
    await commit(next);if(editing===s.id)resetEdit();status("Shift deleted. Previous values retained in correction history.");
  }catch(e){status(e.message);}
}
form.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!allowChanges())return;
  const shift=Object.fromEntries(new FormData(form)),id=editing??newId(),isEdit=editing!==null;
  try{
    const next=change(source.ledger,{action:isEdit?"edit":"add",id,shift,reason:isEdit?shift.reason:"Shift recorded",at:new Date().toISOString()});
    await commit(next);
    if($("month").value!==shift.start.slice(0,7))$("actual").value="";
    $("month").value=shift.start.slice(0,7);
    resetEdit();field("start").value="";field("end").value="";render();
    status(isEdit?"Correction saved with previous values.":"Shift saved.");
  }catch(e){status(e.message);}
});
$("cancel").addEventListener("click",()=>{resetEdit();field("start").value="";field("end").value="";status("Edit cancelled.");});
$("month").addEventListener("change",()=>{$("actual").value="";render();});
$("actual").addEventListener("input",render);
$("more").addEventListener("click",()=>{auditLimit+=20;renderAudit();});

function download(name,content,type){
  const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement("a");
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
$("export").addEventListener("click",()=>{
  if(!source.ledger||stale)return;
  try{download("shiftguard-backup.json",encode(source.ledger),"application/json");backupStatus("Backup download requested. Keep the file somewhere private.");}catch(e){backupStatus(e.message);}
});
$("raw-export").addEventListener("click",()=>{if(source.raw!==null&&!stale)download("shiftguard-unreadable.json",source.raw,"application/json");});
$("csv").addEventListener("click",()=>{
  if(!source.ledger||stale)return;
  try{download("shiftguard-"+$("month").value+".csv",monthCSV(source.ledger,$("month").value),"text/csv;charset=utf-8");status("CSV download requested.");}catch(e){status(e.message);}
});
function discard(){
  ++importToken;pending=null;$("preview").hidden=true;$("ack").checked=false;$("import").value="";syncControls();
}
$("discard").addEventListener("click",()=>{discard();backupStatus("Restore cancelled. Current records unchanged.");});
$("import").addEventListener("change",async()=>{
  const file=$("import").files[0],token=++importToken;pending=null;$("preview").hidden=true;$("ack").checked=false;syncControls();
  if(!file)return;
  backupStatus("Validating backup…");
  try{
    if(file.size>MAX_BYTES)throw Error("Backup exceeds the 2 MB limit.");
    const ledger=decode(await file.text());
    encode(ledger); // Ensure the normalized format also fits storage limits.
    if(token!==importToken||stale)return;
    pending=ledger;
    const current=source.ledger?source.ledger.shifts.length+" current shift(s)":source.raw!==null?"unreadable stored data":"no current records";
    $("preview-text").textContent="Backup validated: "+ledger.shifts.length+" shift(s) and "+ledger.state.changes.length+" change(s). Restoring will replace "+current+".";
    $("preview").hidden=false;backupStatus("Verify the counts and confirm replacement.");
  }catch(e){if(token===importToken)backupStatus("Backup rejected: "+e.message);}
  finally{syncControls();}
});
$("ack").addEventListener("change",syncControls);
$("restore").addEventListener("click",async()=>{
  if(!pending||!$("ack").checked||stale||busy)return;
  if(!confirm("Replace all current shifts and correction history with this backup?"))return;
  try{await commit(pending);discard();resetEdit();form.reset();$("actual").value="";render();backupStatus("Backup restored successfully.");status("Ledger restored.");}
  catch(e){backupStatus("Restore failed: "+e.message);}
});
window.addEventListener("storage",event=>{
  if(event.key!==KEY&&event.key!==null)return;
  try{if(localStorage.getItem(KEY)===source.raw)return;}catch{}
  stale=true;discard();render();
});
render();
