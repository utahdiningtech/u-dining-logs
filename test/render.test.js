const fs=require('fs');
const html=fs.readFileSync('public/index.html','utf8');
const code=html.match(/<script>([\s\S]*)<\/script>/)[1];

// minimal DOM so the real render functions can run
function El(id){return{id,innerHTML:"",textContent:"",value:"",style:{},dataset:{},disabled:false,
 classList:{toggle(){},add(){},remove(){},contains(){return false}},
 setAttribute(){},getAttribute(){return""},appendChild(){},focus(){},
 querySelector(){return El("q")},querySelectorAll(){return[]},
 addEventListener(){},onclick:null,onchange:null,oninput:null,onkeydown:null}}
const cache={};
global.document={getElementById:id=>cache[id]||(cache[id]=El(id)),
 querySelector:()=>El("q"),querySelectorAll:()=>[],createElement:t=>El(t),
 addEventListener(){},body:El("body")};
global.window={addEventListener(){},scrollTo(){},location:{hash:"",origin:"https://x",search:""}};
global.location=global.window.location;
global.navigator={onLine:true,clipboard:null};
global.alert=()=>{};
global.setTimeout=(f)=>0; global.setInterval=()=>0;
global.fetch=async()=>({ok:true,json:async()=>({})});

const sandbox={};
const run=new Function(code+`
;this.__t={renderManager,renderAdmin,renderStation,renderGate,instStatus,INST,FORMS,S,LOCS,renderReview,card,periodKeyFor,nowStamp,rebuildInstances,savable,clean,sheet,rowStarted,prefillRows,liveKey,loadLiveForManager,sheetsOn,periodKeyOn,formRunsAt,rowLocked,savable,EDIT_WINDOW_MIN,signableWhen,sheetRows,scopeSheets,needsInitials,badVal,impossible,rowFlagged,rhythmOf,groupedCards,RHYTHMS,fieldCell,shownCols,renderSlots};`);
run.call(sandbox);
const t=sandbox.__t;

let fails=0;
function check(name,fn){try{fn();console.log("  ok  "+name)}catch(e){fails++;console.log("  FAIL "+name+": "+e.message)}}

console.log("instances:",t.INST.length,"forms:",Object.keys(t.FORMS).length);

check("instStatus with no live data",()=>{const st=t.instStatus(t.INST[0]);if(st.txt!=="Not started")throw new Error("expected Not started, got "+st.txt)});
check("station card renders",()=>t.card(t.INST[0]));

check("signed out, dashboard and settings show a notice and no password box",()=>{
 const set=document.getElementById("setBody"),wrap=El("w"),qs=document.querySelector;
 document.querySelector=()=>wrap;t.renderManager();document.querySelector=qs;t.renderAdmin();
 for(const h of[wrap.innerHTML,set.innerHTML]){
  if(!h.includes("For managers only"))throw new Error("notice missing");
  if(h.includes("password\""))throw new Error("sign-in form still blocks the page")}});

// sign a manager in and give them a live sheet
t.S.mgr={email:"m@x.com",name:"M",role:"manager",locations:[t.LOCS[0].id]};
t.S.liveFor="m@x.com";
check("dashboard with zero records",()=>t.renderManager());

const i0=t.INST.find(i=>i.loc.id===t.LOCS[0].id);
const f0=t.FORMS[i0.code];
const key=i0.code+"|"+i0.loc.id+"|"+(f0.scope==="station"?i0.target:"")+"|"+(f0.scope==="asset"?i0.target:"");
t.S.live[key]={id:"SHEET1",form_code:i0.code,location_id:i0.loc.id,
 station:f0.scope==="station"?i0.target:"",asset:f0.scope==="asset"?i0.target:"",
 period_key:t.periodKeyFor(f0.sheet_period),status:"open",entries:2,flagged:1,blocked:0,
 last_entry:new Date().toISOString().slice(0,19).replace("T"," ")};
check("dashboard with an open sheet",()=>t.renderManager());
check("open sheet shows a live status",()=>{const st=t.instStatus(i0);if(st.txt==="Not started")throw new Error("live row ignored")});

t.S.live[key].status="verified";
check("dashboard with a verified sheet",()=>t.renderManager());
check("verified sheet reads as verified",()=>{const st=t.instStatus(i0);if(st.s!=="verified")throw new Error("got "+st.s)});

t.S.filter="verified";
check("verified filter",()=>t.renderManager());
t.S.filter="all";

t.S.review=i0.id;t.S.revSheet="SHEET1";
t.S.rev={id:"SHEET1",sheet:{id:"SHEET1",period_key:"2026-12-07",status:"verified",verified_by:"m@x.com",verified_at:"2026-12-07 23:15:13"},
 entries:[{id:1,data:{p:"Chicken",t1:"168"},initials:"LR",flagged:0,corrective:null,created_at:"2026-12-07 23:15:13"},
          {id:2,data:{p:"Chili",t1:"120"},initials:"DL",flagged:1,corrective:"Reheated to 168",created_at:"2026-12-07 23:45:00"}]};
check("review screen renders real entries",()=>{const h=t.renderReview();
 if(!h.includes("Chicken"))throw new Error("entry data missing from review");
 if(!h.includes("Reheated to 168"))throw new Error("corrective action missing")});

t.S.review=null;t.S.revSheet=null;
check("station tablet renders",()=>{t.S.unlocked=true;t.S.staPicked=true;t.renderStation()});


// 01:30 UTC on 1 Jan is still 6:30 pm on 31 Dec in Utah; July checks daylight time
const src=fs.readFileSync('src/index.js','utf8');
const periodKey=new Function(src.match(/const UTAH[\s\S]*?\n}\n/)[0]+"return periodKey")();
const eq=(a,b)=>{if(a!==b)throw new Error("expected "+b+", got "+a)};
check("sheet periods follow Utah time on page and server",()=>{
 for(const[iso,day,week,month]of[["2027-01-01T01:30:00Z","2026-12-31","2026-W1228","2026-12"],
   ["2026-07-02T05:59:00Z","2026-07-01","2026-W0629","2026-07"],["2026-07-02T06:00:00Z","2026-07-02","2026-W0629","2026-07"]])
  for(const key of[t.periodKeyFor,periodKey]){const d=new Date(iso);
   eq(key("day",d),day);eq(key("week",d),week);eq(key("month",d),month)}});
check("row stamp is Utah time",()=>{const s=t.nowStamp(new Date("2027-01-01T01:30:00Z"));eq(s.date+" "+s.time+" "+s.ampm,"12/31 6:30 pm")});


// Forms switched off for a location must not appear anywhere for that unit.
check("a form switched off disappears from that location only", () => {
  const A = t.LOCS[0], B = t.LOCS[1];
  const code = "QAF-27";
  const before = t.INST.filter(i => i.code === code).length;
  const inA = t.INST.filter(i => i.code === code && i.loc.id === A.id).length;
  if (!inA) throw new Error("expected " + code + " at " + A.id + " to start switched on");
  A.off = [code];
  t.rebuildInstances();
  const after = t.INST.filter(i => i.code === code);
  if (after.some(i => i.loc.id === A.id)) throw new Error("still present at the location it was switched off for");
  if (!after.some(i => i.loc.id === B.id)) throw new Error("switching it off at one location removed it everywhere");
  if (after.length !== before - inA) throw new Error("wrong number removed");
  A.off = [];
  t.rebuildInstances();
  if (t.INST.filter(i => i.code === code).length !== before) throw new Error("ticking it back on did not restore it");
});


// Autosave: a started row is savable, a blank one is not, and bookkeeping
// fields never reach the record.
check("autosave sends started rows only, without internal fields", () => {
  const i = t.INST.find(x => t.FORMS[x.code].layout !== "cards" && t.FORMS[x.code].layout !== "checklist");
  const f = t.FORMS[i.code];
  t.S.open = i.id; t.S.sheets = {};
  const sh = t.sheet(i.id);
  sh.rows = [{}, {}];
  if (t.savable(f, sh).length !== 0) throw new Error("blank rows should not be sent");
  const col = (f.columns || []).find(c => c.key !== "date" && c.key !== "time" && c.key !== "ampm");
  if (!col) throw new Error("no writable column on " + i.code);
  sh.rows[0][col.key] = "something";
  sh.rows[0]._auto = true; sh.rows[0]._id = 41; sh.rows[0]._state = "saved"; sh.rows[0]._sig = "x";
  const recs = t.savable(f, sh);
  if (recs.length !== 1) throw new Error("expected exactly the started row, got " + recs.length);
  if (recs[0].src !== sh.rows[0]) throw new Error("record must point back at its row so an edit updates it");
  const keys = Object.keys(recs[0].data);
  if (keys.some(k => k.charAt(0) === "_")) throw new Error("internal fields leaked into the record: " + keys.join(","));
  if (recs[0].data[col.key] !== "something") throw new Error("typed value missing from the record");
  t.S.open = null; t.S.sheets = {};
});

check("there is no Submit button left on a sheet", () => {
  if (code.indexOf('id="submitBtn"') >= 0) throw new Error("submitBtn still rendered");
  if (/function submitSheet/.test(code)) throw new Error("submitSheet still defined");
});


// The tablet knows its station, so the station column fills itself — but a
// filled station must not turn a blank row into a record.
check("station column autofills without making the row a record", () => {
  const i = t.INST.find(x => x.code === "QAF-03");
  const f = t.FORMS[i.code];
  t.S.open = i.id; t.S.sheets = {};
  const sh = t.sheet(i.id);
  t.prefillRows(f, sh, i);
  const r0 = sh.rows[0];
  if (r0.station_unit !== i.target) throw new Error("station not filled: " + r0.station_unit);
  if (t.rowStarted(f, r0)) throw new Error("an autofilled row must not count as started");
  if (t.savable(f, sh).length !== 0) throw new Error("autofilled rows must not be saved");
  // a real reading makes it a record, and the station rides along
  const col = (f.columns || []).find(c => c.key === "product") || (f.columns || []).find(c => !["date","time","ampm","station_unit","corrective"].includes(c.key));
  r0[col.key] = "Chili"; delete r0._auto;
  const recs = t.savable(f, sh);
  if (recs.length !== 1) throw new Error("expected the started row to save");
  if (recs[0].data.station_unit !== i.target) throw new Error("station missing from the saved record");
  t.S.open = null; t.S.sheets = {};
});


// A sheet from an earlier day must not land on today's key, or a station that
// recorded this morning reads "Not started".
check("yesterday's sheet does not hide today's", async () => {
  const i = t.INST.find(x => t.FORMS[x.code].scope === "station" && t.FORMS[x.code].sheet_period === "day");
  const f = t.FORMS[i.code];
  const today = t.periodKeyFor("day");
  const now = new Date().toISOString().slice(0, 19).replace("T", " ");
  const served = [
    {id:"s_today", form_code:i.code, location_id:i.loc.id, station:i.target, asset:"",
     period_key:today, status:"open", entries:4, flagged:0, blocked:0, last_entry:now},
    {id:"s_yesterday", form_code:i.code, location_id:i.loc.id, station:i.target, asset:"",
     period_key:"2026-11-02", status:"verified", entries:6, flagged:1, blocked:0, last_entry:"2026-11-02 20:00:00"},
  ];
  const realFetch = global.fetch;
  global.fetch = async (u) => ({ok:true, json: async () => (String(u).indexOf("/sheets") >= 0 ? {sheets: served} : {})});
  t.S.live = {}; t.S.all = [];
  await t.loadLiveForManager();
  const kept = t.S.live[t.liveKey(i.code, i.loc.id, i.target, "")];
  if (!kept) throw new Error("today's sheet was dropped entirely");
  if (kept.id !== "s_today") throw new Error("an older sheet overwrote today's: kept " + kept.id);
  if (t.instStatus(i).txt === "Not started") throw new Error("today's entries are invisible on the dashboard");
  if (t.S.all.length !== 2) throw new Error("both sheets must stay available for the date picker");
  global.fetch = realFetch;
});

check("picking a date brings back that day's sheets", () => {
  const dayForm = t.INST.find(x => t.FORMS[x.code].sheet_period === "day");
  const monForm = t.INST.find(x => t.FORMS[x.code].sheet_period === "month");
  t.S.all = [
    {id:"d1", form_code:dayForm.code, location_id:dayForm.loc.id, station:dayForm.target, asset:"",
     period_key:"2026-11-02", status:"verified", entries:3},
    {id:"d2", form_code:dayForm.code, location_id:dayForm.loc.id, station:dayForm.target, asset:"",
     period_key:"2026-11-03", status:"open", entries:1},
    {id:"m1", form_code:monForm.code, location_id:monForm.loc.id, station:monForm.target, asset:"",
     period_key:"2026-11", status:"open", entries:9},
    {id:"empty", form_code:dayForm.code, location_id:dayForm.loc.id, station:dayForm.target, asset:"",
     period_key:"2026-11-02", status:"open", entries:0},
  ];
  const got = t.sheetsOn("2026-11-02").map(x => x.id).sort();
  if (got.join(",") !== "d1,m1") throw new Error("expected the day sheet and the month covering it, got " + got.join(","));
  if (t.periodKeyOn("month", "2026-11-02") !== "2026-11") throw new Error("month mapping wrong");
  if (t.periodKeyOn("day", "2026-11-02") !== "2026-11-02") throw new Error("day mapping wrong");
  if (!/^2026-W/.test(t.periodKeyOn("week", "2026-11-02"))) throw new Error("week mapping wrong");
  t.S.all = [];
});


// Switching a form off at a location stops it being chased. It must never
// hide entries already recorded against it — those are safety records.
check("a switched-off form keeps its already-recorded entries visible", () => {
  const i = t.INST.find(x => t.FORMS[x.code].scope === "station" && t.FORMS[x.code].sheet_period === "day");
  const loc = i.loc, code = i.code, station = i.target;
  const today = t.periodKeyFor("day");
  t.S.all = [{id:"rec", form_code:code, location_id:loc.id, station:station, asset:"",
              period_key:today, status:"open", entries:2, flagged:0, blocked:0,
              last_entry:new Date().toISOString().slice(0,19).replace("T"," ")}];

  if (!t.sheetsOn(today).some(x => x.id === "rec")) throw new Error("sheet missing before switch-off");

  loc.off = [code];
  t.rebuildInstances();
  if (t.INST.some(x => x.code === code && x.loc.id === loc.id))
    throw new Error("switching off should remove it from the catalogue");
  if (t.formRunsAt(loc, code)) throw new Error("formRunsAt should report it off");

  // the record itself must still be reachable
  if (!t.sheetsOn(today).some(x => x.id === "rec"))
    throw new Error("a switched-off form hid entries already recorded against it");

  loc.off = [];
  t.rebuildInstances();
  t.S.all = [];
});


// A recorded line stays editable only briefly. After that the record stands.
check("a line closes for edits after the window", () => {
  const i = t.INST.find(x => t.FORMS[x.code].scope === "station");
  const f = t.FORMS[i.code];
  const ago = m => new Date(Date.now() - m*60000).toISOString().slice(0,19).replace("T"," ");

  const fresh = {_id: 1, _ts: ago(2),  _state: "saved"};
  const old   = {_id: 2, _ts: ago(45), _state: "saved"};
  const unsent= {         _ts: ago(99), _state: "saving"};

  if (t.rowLocked(fresh)) throw new Error("a line from 2 minutes ago must still be editable");
  if (!t.rowLocked(old))  throw new Error("a line from 45 minutes ago must be closed");
  if (t.rowLocked(unsent)) throw new Error("a line that never reached the server must not be locked out");
  if (t.EDIT_WINDOW_MIN !== 20) throw new Error("window changed unexpectedly: " + t.EDIT_WINDOW_MIN);

  // and a closed line is never sent again
  t.S.open = i.id; t.S.sheets = {};
  const sh = t.sheet(i.id);
  const col = (f.columns || []).find(c => !["date","time","ampm","station_unit","corrective"].includes(c.key));
  sh.rows = [Object.assign({}, old, {[col.key]: "edited after the fact"})];
  const recs = t.savable(f, sh).filter(r => !t.rowLocked(r.src));
  if (recs.length !== 0) throw new Error("a closed line was queued for saving");
  t.S.open = null; t.S.sheets = {};
});


// A sheet is signed once it is finished. Signing one still being written on
// leaves the station nowhere to record for the rest of its period.
check("a sheet cannot be signed while its period is still running", () => {
  const today = t.periodKeyFor("day");
  const thisMonth = t.periodKeyFor("month");
  const thisWeek = t.periodKeyFor("week");

  const nowDay = t.signableWhen(today);
  if (!nowDay || nowDay.when !== "tomorrow") throw new Error("today's sheet should say sign tomorrow");
  if (t.signableWhen("2026-11-02")) throw new Error("a finished day must be signable");

  const nowMonth = t.signableWhen(thisMonth);
  if (!nowMonth || nowMonth.kind !== "month") throw new Error("this month's sheet should not be signable");
  if (t.signableWhen("2026-10")) throw new Error("a finished month must be signable");

  const nowWeek = t.signableWhen(thisWeek);
  if (!nowWeek || nowWeek.kind !== "week") throw new Error("this week's sheet should not be signable");
  if (t.signableWhen("2026-W1005")) throw new Error("a finished week must be signable");
});


// Removing a station or a location must not remove its records. The list is
// drawn from the sheets, so a sheet whose place no longer exists still shows,
// still names itself, and still opens.
check("records survive their station or location being removed", () => {
  const gone = {
    id: "QAF-03|closed_cafe|Grill||2026-11-02", form_code: "QAF-03",
    location_id: "closed_cafe", location_name: "Closed Cafe", location_active: -1,
    station: "Grill", asset: "", period_key: "2026-11-02",
    status: "verified", entries: 5, flagged: 1, blocked: 0,
  };
  if (t.LOCS.some(l => l.id === "closed_cafe")) throw new Error("test assumed this location is gone");

  t.S.limit = 25;
  t.sheetRows([gone], "nothing");
  const html = document.getElementById("mgTable").innerHTML;

  if (html.indexOf("Closed Cafe") < 0) throw new Error("a removed location must still name itself: " + html.slice(0, 200));
  if (html.indexOf("removed") < 0) throw new Error("a removed location should be marked as such");
  if (html.indexOf('data-day="' + gone.id + '"') < 0) throw new Error("the record must still be openable");
  if (html.indexOf("Grill") < 0) throw new Error("the station it was recorded at must still show");
  if (html.indexOf("5 entries") < 0) throw new Error("its entry count must still show");
});


// A reading with nobody's initials against it still saves — a temperature
// with no initials beats no temperature — but it must be visible.
check("a row saved without initials is flagged, not blocked", () => {
  const i = t.INST.find(x => (t.FORMS[x.code].columns || []).some(c => c.type === "initials")
                          && t.FORMS[x.code].layout !== "cards" && t.FORMS[x.code].layout !== "checklist");
  const f = t.FORMS[i.code];
  const initCol = (f.columns || []).find(c => c.type === "initials");
  const dataCol = (f.columns || []).find(c => !["date","time","ampm","station_unit","corrective"].includes(c.key) && c.type !== "initials");

  t.S.open = i.id; t.S.sheets = {};
  const sh = t.sheet(i.id);
  sh.rows = [{}];
  if (t.needsInitials(f, sh.rows[0])) throw new Error("a blank row is not missing initials");

  sh.rows[0][dataCol.key] = "168";
  if (!t.needsInitials(f, sh.rows[0])) throw new Error("a started row with no initials must be flagged");
  if (t.savable(f, sh).length !== 1) throw new Error("it must still save — flagging is not blocking");

  sh.rows[0][initCol.key] = "LR";
  if (t.needsInitials(f, sh.rows[0])) throw new Error("initials present, should not be flagged");
  t.S.open = null; t.S.sheets = {};
});


// "Hot held at or above 140F" is satisfied by 9,709,809F. A typo must never
// read as a good temperature.
check("an impossible reading is wrong, not good", () => {
  const hot = {type:"temp_f", key:"t", min:140};
  if (!t.impossible(hot, "9709809")) throw new Error("9,709,809F should be impossible");
  if (!t.badVal(hot, "9709809"))     throw new Error("it must not pass the >=140 rule");
  if (t.badVal(hot, "168"))          throw new Error("168F is a normal hot-holding temperature");
  if (t.impossible(hot, "168"))      throw new Error("168F is plausible");
  if (t.badVal(hot, "90") !== true)  throw new Error("90F should still fail the rule");
  if (t.impossible(hot, "90"))       throw new Error("90F is plausible, just wrong");
  if (t.impossible(hot, ""))         throw new Error("blank is not impossible");

  const cold = {type:"temp_f", key:"c", max:40};
  if (!t.impossible(cold, "-999"))   throw new Error("-999F should be impossible");
  if (t.impossible(cold, "-10"))     throw new Error("-10F is a real freezer reading");

  const ppm = {type:"number", key:"ppm", suffix:"ppm", band:[200,400]};
  if (!t.impossible(ppm, "99999"))   throw new Error("99,999 ppm should be impossible");
  if (t.impossible(ppm, "400"))      throw new Error("400 ppm is the target");

  // and it reaches the row, so the manager sees it flagged
  const i = t.INST.find(x => t.FORMS[x.code].layout === "slots");
  if (i) {
    const f = t.FORMS[i.code];
    const row = {}; row.s0 = "9709809";
    if (!t.rowFlagged(f, row)) throw new Error("an impossible slot reading must flag the row");
  }
});


// Grouped by rhythm, never by sheet period: Sanitization is a monthly sheet
// but a two-hourly job, and a "Monthly" heading would tell a cook otherwise.
check("station logs group by how often they are done", () => {
  const want = {
    "QAF-03": "often",      // every 2 hours
    "QAF-10": "often",      // every 2 hours, on a monthly sheet
    "LOC-COOLER": "spread", // 8 fixed checks a day
    "QAF-04": "spread",     // 3x a day
    "LOC-EQUIP": "daily",
    "QAF-11": "weekly",
    "QAF-39": "event",
  };
  Object.keys(want).forEach(code => {
    const i = t.INST.find(x => x.code === code);
    if (!i) return;
    const got = t.rhythmOf(i);
    if (got !== want[code]) throw new Error(code + " grouped as " + got + ", expected " + want[code]);
  });

  // the monthly sanitization sheet must not be labelled monthly anywhere
  const sani = t.INST.find(x => x.code === "QAF-10");
  if (t.FORMS["QAF-10"].sheet_period !== "month") throw new Error("test assumed QAF-10 is a monthly sheet");
  const html = t.groupedCards([sani], "none");
  if (/month/i.test(html)) throw new Error("the tablet must not show a sheet period: " + html.slice(0, 200));
  if (html.indexOf("Every couple of hours") < 0) throw new Error("expected the two-hourly heading");
});

// A freezer pull date and a case expiry are not today. Typed MM/DD drops the
// year, so both have to open the tablet's calendar.
check("dates that are not today open a calendar", () => {
  [["QAF-22", "pull"], ["QAF-02", "exp"]].forEach(pair => {
    const f = t.FORMS[pair[0]];
    const col = f.columns.find(c => c.key === pair[1]);
    if (!col) throw new Error(pair[0] + " lost its " + pair[1] + " column");
    if (col.type !== "datepick") throw new Error(pair[0] + "." + pair[1] + " is " + col.type);
    const html = t.fieldCell(col, {}, 0);
    if (html.indexOf('type="date"') < 0) throw new Error("no calendar input: " + html);
    if (html.indexOf("MM/DD") >= 0) throw new Error("still a typed MM/DD box: " + html);
  });
  // the stamped "Date" column stays a plain box, because it is filled in already
  const d = t.FORMS["QAF-03"].columns.find(c => c.key === "date");
  if (d && d.type !== "date") throw new Error("today's date column should not have changed");
});

// The station name sits in the header already. Repeating it down a column is
// noise, but it must still be written into each saved entry.
check("a station sheet does not redraw the station on every row", () => {
  const i = t.INST.find(x => x.code === "QAF-03");
  const f = t.FORMS[i.code];
  if (!f.columns.some(c => c.key === "station_unit")) throw new Error("QAF-03 lost its station column");
  if (t.shownCols(f).some(c => c.key === "station_unit")) throw new Error("the station column is still drawn");
  t.S.open = i.id; t.S.sheets = {};
  const sh = t.sheet(i.id);
  t.prefillRows(f, sh, i);
  const html = t.renderSlots(f, sh);
  if (html.indexOf(i.target) >= 0) throw new Error("the station name is still in the grid");
  // but a real entry still carries it
  sh.rows[0].product = "Mac and cheese"; delete sh.rows[0]._auto;
  const recs = t.savable(f, sh);
  if (!recs.length || recs[0].data.station_unit !== i.target)
    throw new Error("the saved entry lost its station");
  // a location-scoped sheet keeps the column, because its rows differ
  const loc = Object.keys(t.FORMS).map(k => t.FORMS[k])
    .find(x => x.scope !== "station" && (x.columns || []).some(c => c.key === "station_unit"));
  if (loc && !t.shownCols(loc).some(c => c.key === "station_unit"))
    throw new Error("a non-station sheet must keep its station column");
  t.S.open = null; t.S.sheets = {};
});

setTimeout(() => {
  console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
  process.exit(fails ? 1 : 0);
}, 50);
