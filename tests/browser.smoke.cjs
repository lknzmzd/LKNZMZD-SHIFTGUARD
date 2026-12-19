const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const http=require("node:http");
const fs=require("node:fs/promises");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const routes={"/":"index.html","/index.html":"index.html","/style.css":"style.css","/src/app.mjs":"src/app.mjs","/src/core.mjs":"src/core.mjs","/src/ledger.mjs":"src/ledger.mjs"};
const server=http.createServer(async(req,res)=>{
  const file=routes[req.url];
  if(!file){res.writeHead(404);res.end();return;}
  const type=file.endsWith(".mjs")?"text/javascript":file.endsWith(".css")?"text/css":"text/html";
  res.writeHead(200,{"Content-Type":type});res.end(await fs.readFile(path.join(root,file)));
});
const key="shiftguard.v1";
const legacy={start:"2026-12-17T15:00",end:"2026-12-18T00:00",breakMinutes:"60",hourlyRate:"20",premium:"15.50"};
const upload=(page,data)=>page.locator("#import").setInputFiles({name:"backup.json",mimeType:"application/json",buffer:Buffer.from(data)});
async function contains(page,selector,pattern){await page.locator(selector).filter({hasText:pattern}).waitFor();assert.match(await page.locator(selector).innerText(),pattern);}
async function count(page,selector,n){await page.waitForFunction(([selector,n])=>document.querySelectorAll(selector).length===n,[selector,n]);}
async function setShift(page,s){for(const [k,v] of Object.entries(s))await page.locator('[name="'+k+'"]').fill(String(v));}
async function main(){
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const origin="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  const context=await browser.newContext({acceptDownloads:true,viewport:{width:1280,height:850}});
  const page=await context.newPage(),errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  try{
    await page.goto(origin);
    await page.evaluate(([key,legacy])=>localStorage.setItem(key,JSON.stringify([legacy])),[key,legacy]);
    await page.reload();await page.locator("#month").fill("2026-12");
    await contains(page,"#history",/175.50/);await contains(page,"#audit-count",/1 legacy record/);
    const originalRaw=await page.evaluate(key=>localStorage.getItem(key),key);
    assert.ok(Array.isArray(JSON.parse(originalRaw)));
    console.log("PASS legacy migration without write");
    await page.getByRole("button",{name:"Edit",exact:true}).click();
    await page.locator('[name="breakMinutes"]').fill("30");
    await page.locator('[name="reason"]').fill("Break correction");
    await page.getByRole("button",{name:"Save correction"}).click();
    await contains(page,"#history",/185.50/);
    await contains(page,"#audit",/Break correction/);await contains(page,"#audit",/Before:/);await contains(page,"#audit",/After:/);
    await page.reload();await page.locator("#month").fill("2026-12");await contains(page,"#history",/185.50/);
    await page.locator("#actual").fill("180");await contains(page,"#difference",/below estimate by/);
    console.log("PASS correction, reload, reconciliation");
    await setShift(page,{...legacy,start:"2026-12-18T00:00",end:"2026-12-18T09:00"});
    await page.getByRole("button",{name:"Add shift"}).click();await count(page,"#history tr",2);
    await contains(page,"#audit",/Shift recorded/);
    await setShift(page,legacy);await page.getByRole("button",{name:"Add shift"}).click();await contains(page,"#status",/overlap/);await count(page,"#history tr",2);
    console.log("PASS add and overlap rejection");
    let download=page.waitForEvent("download");await page.locator("#csv").click();let file=await download;
    assert.equal(file.suggestedFilename(),"shiftguard-2026-12.csv");
    const csv=await fs.readFile(await file.path(),"utf8");assert.match(csv,/185.50/);assert.match(csv,/175.50/);
    download=page.waitForEvent("download");await page.locator("#export").click();file=await download;
    const backup=await fs.readFile(await file.path(),"utf8");assert.equal(JSON.parse(backup).changes.length,2);
    console.log("PASS actual CSV and JSON downloads");
    page.once("dialog",d=>d.accept("Wrong entry"));await page.getByRole("button",{name:"Delete",exact:true}).last().click();
    await count(page,"#history tr",1);await contains(page,"#audit",/Wrong entry/);
    const before=await page.evaluate(key=>localStorage.getItem(key),key);
    await upload(page,"{invalid");await contains(page,"#backup-status",/Backup rejected/);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),before);
    await upload(page,backup);await contains(page,"#preview-text",/2 shift\(s\)/);
    assert.equal(await page.locator("#restore").isEnabled(),false);
    await page.locator("#discard").click();assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),before);
    console.log("PASS delete, rejected and cancelled imports");
    await upload(page,backup);await contains(page,"#preview-text",/2 shift\(s\)/);
    await page.locator("#ack").check();page.once("dialog",d=>d.accept());await page.locator("#restore").click();
    await contains(page,"#backup-status",/restored successfully/);await count(page,"#history tr",2);
    assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),key)).changes.length,2);
    console.log("PASS confirmed restore");
    // Open a second tab before mutation, verify the stale tab locks rather than overwriting.
    const other=await context.newPage();await other.goto(origin);
    await setShift(page,{...legacy,start:"2026-12-19T15:00",end:"2026-12-20T00:00"});
    await page.getByRole("button",{name:"Add shift"}).click();await count(page,"#history tr",3);
    await contains(other,"#storage-warning",/another tab/);assert.equal(await other.locator("#submit").isEnabled(),false);
    console.log("PASS stale tab protection");
    // Corruption recovery and raw download.
    await page.evaluate(key=>localStorage.setItem(key,"broken-data"),key);await page.reload();
    await contains(page,"#storage-warning",/could not be opened/);assert.equal(await page.locator("#submit").isEnabled(),false);
    download=page.waitForEvent("download");await page.locator("#raw-export").click();file=await download;
    assert.equal(await fs.readFile(await file.path(),"utf8"),"broken-data");
    await upload(page,backup);await contains(page,"#preview-text",/unreadable stored data/);
    await page.locator("#ack").check();page.once("dialog",d=>d.accept());await page.locator("#restore").click();await contains(page,"#backup-status",/restored successfully/);
    assert.equal(await page.locator("#submit").isEnabled(),true);
    console.log("PASS corrupted storage recovery");
    await page.evaluate(()=>{Storage.prototype.setItem=function(){throw new DOMException("Test quota failure","QuotaExceededError");};});
    const oldRaw=await page.evaluate(key=>localStorage.getItem(key),key);
    await setShift(page,{...legacy,start:"2026-12-19T15:00",end:"2026-12-20T00:00"});
    await page.getByRole("button",{name:"Add shift"}).click();await contains(page,"#status",/quota failure/);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),oldRaw);
    console.log("PASS storage write failure preserves previous ledger");
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(process.env.SCREENSHOT_PATH)await page.screenshot({path:process.env.SCREENSHOT_PATH,fullPage:true});
    assert.deepEqual(errors,[]);
    console.log("PASS mobile overflow and no unhandled page errors");
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
