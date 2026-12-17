import {calculateShift,addShift,summarize} from "./core.mjs";
const $=id=>document.getElementById(id);
const key="shiftguard.v1";
let shifts=[], locked=false;
const euro=c=>new Intl.NumberFormat(undefined,{style:"currency",currency:"EUR"}).format(c/100);
function status(message){$("status").textContent=message;}
try {
 const raw=localStorage.getItem(key);
 if(raw!==null){const parsed=JSON.parse(raw);if(!Array.isArray(parsed))throw Error("Invalid data");for(const s of parsed)shifts=addShift(shifts,s);}
}catch{locked=true;shifts=[];status("Storage could not be read. Changes are disabled to protect existing records.");}
function save(next){if(locked)throw Error("Storage is locked.");localStorage.setItem(key,JSON.stringify(next));shifts=next;}
const now=new Date();$("month").value=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0");
function render(){
 let summary;try{summary=summarize(shifts,$("month").value,$("actual").value);}catch(e){$("difference").textContent=e.message;return;}
 $("metrics").replaceChildren();
 for(const [label,value] of [["Shifts",summary.count],["Paid hours",(summary.paid/60).toFixed(2)],["Base gross",euro(summary.base)],["Premiums",euro(summary.extra)],["Expected gross",euro(summary.gross)]]){
 const el=document.createElement("div");el.className="metric";const title=document.createElement("span");title.textContent=label;const number=document.createElement("strong");number.textContent=value;el.append(title,number);$("metrics").append(el);}
 $("difference").textContent=summary.difference===null?"Enter a comparable payslip gross amount to compare.":(summary.difference<0?"Payslip below estimate by ":summary.difference>0?"Payslip above estimate by ":"Difference: ")+euro(Math.abs(summary.difference))+". Check the pay period and included components before drawing conclusions.";
 $("history").replaceChildren();
 shifts.forEach((s,i)=>{if(!s.start.startsWith($("month").value))return;const c=calculateShift(s),row=document.createElement("tr");for(const v of [s.start.replace("T"," "),s.end.replace("T"," "),(c.paid/60).toFixed(2),euro(c.gross)]){const td=document.createElement("td");td.textContent=v;row.append(td);}const td=document.createElement("td"),btn=document.createElement("button");btn.type="button";btn.className="secondary";btn.textContent="Delete";btn.disabled=locked;btn.addEventListener("click",()=>{if(!confirm("Delete this shift?"))return;try{save(shifts.filter((_,index)=>index!==i));render();status("Shift deleted.");}catch(e){status(e.message);}});td.append(btn);row.append(td);$("history").append(row);});
}
$("shift").querySelector("button").disabled=locked;
$("shift").addEventListener("submit",event=>{event.preventDefault();try{const shift=Object.fromEntries(new FormData(event.currentTarget));save(addShift(shifts,shift));$("month").value=shift.start.slice(0,7);$("actual").value="";render();status("Shift saved.");}catch(e){status(e.message);}});
$("month").addEventListener("change",()=>{$("actual").value="";render();});
$("actual").addEventListener("input",render);
$("export").disabled=locked;
$("export").addEventListener("click",()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,shifts},null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="shiftguard-export.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
render();