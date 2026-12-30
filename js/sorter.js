/* B8_SORT_01 操作順序規則（2026-12-30 作業規則）。
 * 1. 連續上貨：前一盒 Slot Map 成功後，才可放下一盒。
 * 2. P2 空 FOUP：機台上要先有產品 FOUP（P1）或 FOSB（P3、P4），而且它的 Slot Map 成功後才可放。
 * 只查證已載入的 EAP 回報；不控制機台、不推定 HMI 畫面。
 * 同一台依實際上貨回報時間排序，所有 Port 都適用；缺少回報不是違規證明。 */
(function(root){
'use strict';
const TARGET='B8_SORT_01';
const ROLE={P01:'產品 FOUP',P02:'空 FOUP',P03:'FOSB',P04:'FOSB'};
const s=v=>String(v??'').trim();
const useful=v=>!!s(v)&&! /^(?:NA|N\/A|NULL|0|NONE)$/i.test(s(v));
const upper=v=>s(v).toUpperCase();
const port=v=>{const m=s(v).match(/^P?0*([1-4])$/i);return m?'P0'+m[1]:'';};
const name=v=>/^B\d+_[A-Z0-9]+_\d+$/i.test(s(v))?upper(v):'';
const eqp=v=>/^E\d{7}$/i.test(s(v))?upper(v):'';
const one=a=>a.size===1?[...a][0]:'';
const evName=e=>upper(e.data?.EVENT||e.data?.Event);
const state=e=>{
 if(e.cat==='fail'||[e.data?.ACTION_RESULT,e.data?.Status,e.data?.RESULT].some(v=>/^(?:FALSE|FAIL|NG)$/i.test(s(v))))return 'fail';
 if([e.data?.ACTION_RESULT,e.data?.Status,e.data?.RESULT].some(v=>/^(?:TRUE|OK|PASS|SUCCESS)$/i.test(s(v))))return 'ok';
 return 'unknown';
};
const isReport=e=>e.tag==='REPORT_MSG'&&['EAP_FOUP_INSTALL_EQP_CHECK','EAP_FOUP_INSTALL_EQP','EAP_FOUP_REMOVE','EAP_SLOTMAP_COMPARE'].includes(evName(e));
const boxOf=e=>useful(e.cassette)?s(e.cassette):'';
const lotOf=e=>useful(e.lot)?s(e.lot):'';
const original=e=>e.traceEv||e;
function groups(events,files=[]){
 // Only explicit equipment name/ID in CMD or Trace's exact reconstructed CMD. Never guess from unrelated nearby events.
 const owners=new Map(), pathBy=new Map(files.map(f=>[f.info.name,f.info.path||'']));
 for(const e of events){
  if(e.src!=='CMD')continue;
  let a=owners.get(e.file);if(!a)owners.set(e.file,a={names:new Set(),ids:new Set(),events:[]});
  for(const v of [e.data?.MACH_ID,e.data?.MACH_NAME,e.data?.EQP_NAME,e.data?.EQP_Name,e.eqp]){
   if(name(v))a.names.add(name(v));if(eqp(v))a.ids.add(eqp(v));
  }
  if(isReport(e))a.events.push(e);
 }
 const byId=new Map();
 for(const a of owners.values())if(a.ids.size===1&&a.names.size){
  const id=one(a.ids);let v=byId.get(id);if(!v)byId.set(id,v=new Set());for(const n of a.names)v.add(n);
 }
 const grouped=new Map();
 for(const [file,a] of owners){
  if(a.names.size>1||a.ids.size>1)continue;
  const id=one(a.ids),known=byId.get(id);
  if(known?.size>1)continue;
  const n=one(a.names)||one(known||new Set())||((pathBy.get(file)||'').split(/[\\/]/).some(x=>upper(x)===TARGET)?TARGET:'');
  if(n&&n!==TARGET)continue; // Never apply Sorter rules to known other equipment.
  const key=n===TARGET?TARGET:id||'file:'+file;
  let g=grouped.get(key);if(!g)grouped.set(key,g={key,eqp:id||'',confirmed:n===TARGET,files:[],events:[]});
  if(id&&g.eqp&&id!==g.eqp){g.conflict=true;continue;}
  if(id)g.eqp=id;g.files.push(file);g.events.push(...a.events);
 }
 return [...grouped.values()].filter(g=>!g.conflict&&g.events.length).sort((a,b)=>Number(b.confirmed)-Number(a.confirmed)||a.key.localeCompare(b.key));
}
function build(g){
 if(!g)return [];
 const byPort=new Map(),attempts=[],early=new Map(),seen=new Set(); // early：Log 開始前就在 Port 上的盒子（沒有上貨紀錄，卻有比對或移走回報）
 const before=p=>{let x=early.get(p);if(!x)early.set(p,x={port:p,removed:null,first:null});return x;};
 const events=g.events.slice().sort((a,b)=>a.ts-b.ts||Number(!!a.synth)-Number(!!b.synth));
 for(const e of events){
  const p=port(e.port);if(!p)continue;
  const kind=evName(e),st=state(e),box=boxOf(e),lot=lotOf(e);
  let a=byPort.get(p);
  const compatible=a&&(!box||!a.box||box===a.box)&&(!lot||!a.lot||lot===a.lot);
  if(kind==='EAP_FOUP_REMOVE'){
   if(st==='ok'&&!seen.has(p)&&before(p).removed==null)before(p).removed=e.ts;
   // Clear only an unambiguous matching Port/box; a failed remove does not close an attempt.
   if(st==='ok'&&compatible){a.removed=e;byPort.delete(p);}continue;
  }
  if(kind==='EAP_SLOTMAP_COMPARE'){
   if(st!=='unknown'&&!seen.has(p))before(p);
   // A Slot Map with no preceding arrival in the loaded log is not a new arrival or reusable success.
   if(compatible&&a&&e.ts>=a.ev.ts&&st!=='unknown'){
    if(box&&!a.box)a.box=box;if(lot&&!a.lot)a.lot=lot;
    a.maps.push({ev:e,state:st,identity:!!box&&!!a.box&&box===a.box?'同 Port／盒號':'同 Port，盒號未完整記錄'});
   }continue;
  }
  // A failed install/check is not proof of physical loading.
  if(st!=='ok')continue;
  if(kind==='EAP_FOUP_INSTALL_EQP'){
   // CHECK is earlier, INSTALL is the later identification report for that same placement.
   if(a&&!a.install&&compatible&&e.ts-a.ev.ts<=90000){
    a.install=e;if(box)a.box=box;if(lot)a.lot=lot;continue;
   }
   // Exact duplicated report: keep one.
   if(a?.install&&compatible&&box&&box===a.box&&e.ts-a.install.ts<=2000)continue;
  }else if(a&&compatible&&a.check&&e.ts-a.check.ts<=2000){continue;}
  // A second check on the same Port is an observed new attempt, not a successful continuation.
  // If removal was not captured, surface that ambiguity in the card.
  if(a)a.replaced=e;
  a={ev:e,port:p,role:ROLE[p],box,lot,check:kind.endsWith('_CHECK')?e:null,install:kind==='EAP_FOUP_INSTALL_EQP'?e:null,maps:[],priorMissingRemoval:!!byPort.get(p)};
  attempts.push(a);byPort.set(p,a);if(!seen.has(p)){seen.add(p);if(early.has(p))early.get(p).first=e.ts;}
 }
 for(let i=0;i<attempts.length;i++){
  const a=attempts[i],prev=i?attempts[i-1]:null,r=against(prev,a);
  Object.assign(a,{prev,from:prev,source:null,sourceBefore:null,sourceAfter:null,later:null,reversed:false,status:r.status,reason:r.reason,mapBefore:r.mapBefore,mapAfter:r.mapAfter});
  if(a.port==='P02')checkEmpty(a,i,attempts,early,r);
  else if(prev?.reversed&&a.status==='ok'){a.status='pending';a.reason='空 FOUP 已經先放在 P02（見該筆）；前盒 Slot Map 雖然成功，本次不列為順序符合。';}
 }
 return attempts;
}
// 本次上貨 a 之前，prev 這一盒的 Slot Map 有沒有成功
function against(prev,a){
 const r={status:'pending',reason:'開頭沒有前一盒上貨紀錄，無法確認前置 Slot Map。',mapBefore:null,mapAfter:null};
 if(!prev)return r;
 if(a.priorMissingRemoval){r.reason='同 Port 未見前次移走回報，可能重複回報或新上貨；先確認作業邊界。';return r;}
 if(a.ev.ts===prev.ev.ts){r.reason='兩筆上貨回報時間相同，無法判斷先後。';return r;}
 // Compare the latest result at loading time; a newer failure invalidates an earlier success.
 r.mapBefore=prev.maps.filter(m=>m.ev.ts<a.ev.ts).at(-1)||null;
 r.mapAfter=prev.maps.find(m=>m.ev.ts>a.ev.ts&&m.state==='ok')||null;
 if(prev.removed&&prev.removed.ts<a.ev.ts&&r.mapBefore?.state!=='ok'){r.reason='前盒已有移走回報，但沒有 Slot Map 完成紀錄；可能為中止或缺資料，待確認。';return r;}
 if(prev.maps.some(m=>m.ev.ts===a.ev.ts)){
  r.reason='前盒比對與本次上貨回報時間相同，無法確認先後。';
 }else if(r.mapBefore?.state==='ok'){
  r.status='ok';r.reason='前盒 Slot Map 比對成功回報早於本次上貨回報；Log 順序符合。';
 }else if(r.mapBefore?.state==='fail'){
  r.status='review';r.reason='本次上貨前，前盒最近一次 Slot Map 比對回報失敗；疑似未等成功即上貨。';
 }else if(r.mapAfter){
  r.status='review';r.reason='本次上貨回報早於前盒 Slot Map 比對成功回報；疑似上貨順序異常。';
 }else{
  r.reason='尚未找到前盒 Slot Map 比對成功回報；需補 Log 或核對機台畫面，不能直接判定違規。';
 }
 // Later FOUP_INSTALL alone can be delayed; make the evidence limitation explicit.
 if(!a.check)r.reason+=' 本次僅有較晚的 Install 回報，非實際放置時間。';
 return r;
}
// P2 空 FOUP：除了前一盒，還要對到當時在機台上的產品 FOUP／FOSB
function checkEmpty(a,i,attempts,early,cur){
 const RANK={ok:0,pending:1,review:2},at=a.ev.ts,gone=(x,t)=>(x.removed&&x.removed.ts<=t)||(x.replaced&&x.replaced.ts<=t);
 const on=attempts.slice(0,i).filter(x=>x.port!=='P02'&&!gone(x,at));
 if(on.length){
  const src=a.source=on.at(-1),r=src===a.prev?cur:against(src,a);
  a.sourceBefore=r.mapBefore;a.sourceAfter=r.mapAfter;
  if(src!==a.prev&&RANK[r.status]>=RANK[cur.status]){a.status=r.status;a.reason=r.reason.replace(/前盒/g,src.port+' '+src.role+' 的');a.from=src;}
  const open=on.slice(0,-1).filter(x=>x.maps.filter(m=>m.ev.ts<at).at(-1)?.state!=='ok');
  if(a.status==='ok'&&open.length){a.status='pending';a.reason=open.map(x=>x.port+' '+x.role).join('、')+' 也還在機台上，但沒有看到 Slot Map 成功；無法確認空 FOUP 對應哪一盒。';}
  return;
 }
 if(cur.status==='review')return;
 a.status='pending';a.from=null;
 const later=attempts.slice(i+1).find(x=>x.port!=='P02'&&x.ev.ts>at&&!gone(a,x.ev.ts))||null;
 // Log 開始前就在機台上：之後才移走，或只看到比對、還沒有新的上貨
 const there=[...early.values()].filter(x=>x.port!=='P02'&&(x.removed!=null?x.removed>at:x.first==null||x.first>at));
 if(there.length){a.reason=there.map(x=>x.port).join('、')+' 在 Log 開始前就有盒子，看不到它的上貨紀錄，無法確認空 FOUP 有沒有等到 Slot Map 成功；請補前面的 Log。';return;}
 if(!later){a.reason='空 FOUP 放上時，Log 裡 P1、P3、P4 都沒有盒子，找不到對應的產品 FOUP 或 FOSB；可能 Log 沒有載入完整。';return;}
 a.later=later;
 // 只有 Install 回報時可能晚 90 秒內，太接近就分不出先後
 if(!(a.check&&later.check)&&later.ev.ts-at<=90000){a.reason='空 FOUP 和 '+later.port+' '+later.role+' 的上貨回報時間接近，而且有一筆只有較晚的 Install 回報，無法確認誰先放。';return;}
 a.status='review';a.reversed=true;
 a.reason='空 FOUP 比產品盒先放：放上時 Log 裡 P1、P3、P4 都沒有盒子，之後才在 '+later.port+' 放'+later.role+'；疑似上貨順序異常。'+(a.prev?'':' Log 從這裡開始，若之前已有產品盒，請補前面的 Log。');
}
function summary(a){return (a.from?a.from.port+' → ':'')+a.port+'（'+a.role+'）：'+a.reason;}
root.CimSorter={TARGET,ROLE,groups,build,summary,original};
})(typeof module==='object'?module.exports:window);
