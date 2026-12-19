import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {KEY,decode} from "../src/ledger.mjs";

// Lightweight DOM event harness (not a browser). Exercises the actual module's
// event handlers and persistence boundary when no Chromium runtime is available.
class Element {
  constructor(tag="div"){this.tag=tag;this.children=[];this.handlers={};this.value="";this.checked=false;this.hidden=false;this.disabled=false;this.validity={valid:true};this.textContent="";this.className="";this.files=[];}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  addEventListener(name,fn){(this.handlers[name]??=[]).push(fn);}
  async fire(name){for(const fn of this.handlers[name]??[])await fn({currentTarget:this,preventDefault(){}});}
  querySelectorAll(tag){return this.children.flatMap(c=>[...(c.tag===tag?[c]:[]),...c.querySelectorAll(tag)]);}
  scrollIntoView(){}
  focus(){}
  reset(){for(const e of this.inputs.values())e.value="";}
  get text(){return this.textContent+" "+this.children.map(c=>c.text).join(" ");}
}
test("actual application handlers preserve data on invalid imports, correct and restore a ledger",async()=>{
  const html=await fs.readFile(new URL("../index.html",import.meta.url),"utf8");
  const elements=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Element()]));
  const fields=new Map([...html.matchAll(/\bname="(start|end|breakMinutes|hourlyRate|premium|reason)"/g)].map(m=>[m[1],new Element("input")]));
  const form=elements.get("shift");form.inputs=fields;form.elements={namedItem:k=>fields.get(k)};
  const original=JSON.stringify([{start:"2026-12-17T15:00",end:"2026-12-18T00:00",breakMinutes:60,hourlyRate:"20",premium:"15.50"}]);
  let raw=original;const listeners={};
  const globals={
    document:{getElementById:id=>{assert.ok(elements.has(id),"Missing HTML ID "+id);return elements.get(id);},createElement:tag=>new Element(tag)},
    localStorage:{getItem:key=>{assert.equal(key,KEY);return raw;},setItem:(key,v)=>{assert.equal(key,KEY);raw=v;}},
    navigator:{locks:{request:async(_name,fn)=>fn()}},
    window:{addEventListener:(name,fn)=>{listeners[name]=fn;}},
    FormData:class{constructor(f){this.entries=[...f.inputs.entries()].map(([key,v])=>[key,v.value]);}[Symbol.iterator](){return this.entries[Symbol.iterator]();}},
    confirm:()=>true,prompt:()=>"Wrong entry",
  };
  const saved=new Map();
  for(const [k,v] of Object.entries(globals)){saved.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});}
  const el=id=>elements.get(id);
  try{
    await import("../src/app.mjs");
    assert.equal(raw,original);
    el("month").value="2026-12";await el("month").fire("change");
    assert.match(el("history").text,/175.50/);
    const editButton=el("history").querySelectorAll("button").find(b=>b.textContent==="Edit");
    await editButton.fire("click");fields.get("breakMinutes").value="30";fields.get("reason").value="Correct break";await form.fire("submit");
    assert.equal(decode(raw).shifts[0].breakMinutes,30);assert.match(el("audit").text,/Correct break/);
    const backup=raw;
    const delButton=el("history").querySelectorAll("button").find(b=>b.textContent==="Delete");
    await delButton.fire("click");assert.equal(decode(raw).shifts.length,0);assert.match(el("audit").text,/Wrong entry/);
    const before=raw;el("import").files=[{size:5,text:async()=>"{bad"}];await el("import").fire("change");
    assert.match(el("backup-status").text,/rejected/);assert.equal(raw,before);
    el("import").files=[{size:backup.length,text:async()=>backup}];await el("import").fire("change");
    assert.equal(el("restore").disabled,true);assert.match(el("preview-text").text,/1 shift/);
    el("ack").checked=true;await el("ack").fire("change");assert.equal(el("restore").disabled,false);
    await el("restore").fire("click");assert.equal(decode(raw).shifts.length,1);assert.match(el("backup-status").text,/restored successfully/);
    raw=original;listeners.storage({key:KEY});assert.equal(el("shift-fields").disabled,true);assert.match(el("storage-warning").text,/another tab/);
  }finally{for(const [k,d] of saved){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}}
});
