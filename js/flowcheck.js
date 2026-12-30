/* V4.4 EAP 派工與 Slot Map 查證。只比對已載入證據；不控制機台或創造搬運指令。
 * 同批、同盒、同機台且時間相符才關聯；缺紀錄、重複 TID 或機台不明皆標示待確認。 */
(function(root){
'use strict';
const str=v=>String(v??'').trim(), valid=v=>!!str(v)&&!/^(?:NA|N\/A|NULL|NONE|0)$/i.test(str(v));
const eqid=v=>/^E\d{7}$/i.test(str(v))?str(v).toUpperCase():'';
const port=v=>{const m=str(v).match(/^P?0*(\d+)$/i);return m&&+m[1]>0?'P'+String(+m[1]).padStart(2,'0'):''};
const field=(t,k)=>((t||'').match(new RegExp('名稱:\\s*'+k+',\\s*型態:\\s*\\w+,\\s*值:\\s*"([^"\\n]*)"','i'))||[])[1]||'';
const out=(t,k)=>((t||'').match(new RegExp('名稱:\\s*'+k+',\\s*型態:\\s*\\w+,\\s*內容:\\s*"([^"\\n]*)"','i'))||[])[1]||'';
const method=t=>(t.match(/呼叫的方法名稱:\s*(\w+)/)||[])[1]||'';
const ret=t=>(t.match(/執行後回傳:\s*(True|False)\b/i)||[])[1]||'';
const evName=e=>str(e.data?.EVENT||e.data?.Event).toUpperCase();
const pass=e=>[e?.data?.ACTION_RESULT,e?.data?.RESULT,e?.data?.Status].some(v=>/^(?:true|ok|pass|success)$/i.test(str(v)));
const fail=e=>[e?.data?.ACTION_RESULT,e?.data?.RESULT,e?.data?.Status].some(v=>/^(?:false|fail|ng|error)$/i.test(str(v)));
const raw=e=>e?.traceEv||e;
const order=(a,b)=>a.ts-b.ts||a.line-b.line;
const first=a=>a[0]||null,last=a=>a.at(-1)||null;
const isReport=(e,k)=>e.tag==='REPORT_MSG'&&evName(e)===k;
const isInstall=e=>isReport(e,'EAP_FOUP_INSTALL_EQP')&&pass(e)&&!!port(e.port)&&valid(e.cassette);
const isCheck=e=>isReport(e,'EAP_FOUP_INSTALL_EQP_CHECK')&&pass(e)&&!!port(e.port);
const isRemove=e=>isReport(e,'EAP_FOUP_REMOVE')&&pass(e)&&!!port(e.port);
const job=(e,k)=> e.tag==='JOB_STATUS'&&str(e.data?.JOB_STATUS)===k&&valid(e.lot)&&!!port(e.port)&&!fail(e);
const identity=e=>valid(e.lot)&&valid(e.cassette);
const complete=c=>!!c.eqp&&valid(c.lot)&&valid(c.box);
const close=(a,b,ms)=>Math.abs(a-b)<=ms;
const ownKey=(e,eq)=>[eq(e)||('FILE:'+e.file),e.lot,e.cassette].join('|');
const dateDir=p=>str(p).replace(/[^/\\]*$/,'');
function owners(events,files=[],eqpOf){
 const by=new Map(), names=new Map(), paths=new Map(files.map(f=>[f.info.name,f.info.path||f.info.name]));
 const add=(f,v)=>{const k=eqid(v);if(!k)return;let a=by.get(f);if(!a)by.set(f,a=new Set());a.add(k)};
 for(const e of events){
   if(e.src==='CMD'){
     const id=eqid(e.eqp)||eqid(e.data?.EQP_NAME)||eqid(e.data?.EQP_Name);
     add(e.file,id);
     if(id&&/^B\d+_[A-Z0-9]+_\d+$/i.test(str(e.data?.MACH_ID))){if(!names.has(id))names.set(id,new Set());names.get(id).add(e.data.MACH_ID);}
   }else if(e.src==='TRACE'){
     // Only named machine parameters, not arbitrary E-numbers in error messages.
     for(const k of ['EQP_NAME','EQP_ID','in_EQPName','eqpName'])add(e.file,field(e.text,k));
     const id=eqid(field(e.text,'EQP_NAME')),n=field(e.text,'MACH_ID');
     if(id&&/^B\d+_[A-Z0-9]+_\d+$/i.test(n)){if(!names.has(id))names.set(id,new Set());names.get(id).add(n);}
   }
 }
 // 紀錄本身沒寫機台時，採用主程式由整份檔案認出的機台；檔案內有多台時仍不判定。
 if(eqpOf)for(const e of events)if(e.src!=='SML'&&!by.has(e.file)){const id=eqid(eqpOf(e));by.set(e.file,new Set(id?[id]:[]))}
 const one=s=>s?.size===1?[...s][0]:'';
 const eq=e=>eqid(e.eqp)||eqid(e.data?.EQP_NAME)||one(by.get(e.file));
 const smlEq=e=>{if(!paths.has(e.file))return '';const d=dateDir(paths.get(e.file));const ids=new Set();for(const [f,p] of paths){if(dateDir(p)===d)for(const x of by.get(f)||[])ids.add(x)}return one(ids)};
 return {eq,smlEq,mach:id=>one(names.get(id)),by};
}
function parseReport(e){
 const t=e.text||'';if(method(t)!=='ReportRTDService_RecordDB')return null;
 const eqp=eqid(field(t,'in_EQPName')),lot=field(t,'in_Schedule'),box=field(t,'in_FoupID'),p=field(t,'in_PortID');
 if(!eqp||!valid(lot)||!valid(box))return null;
 return {e,eqp,lot,box,port:p,event:field(t,'in_Event').toUpperCase(),ret:ret(t),message:out(t,'ResultString')};
}
function portSnapshot(e){
 const t=e.text||'';if(method(t)!=='SetPortInfo')return null;
 const eqp=eqid(field(t,'eqpName')),p=port(field(t,'portId'));
 if(!eqp||!p)return null;
 return {e,eqp,port:p,connection:field(t,'connStatus'),status:field(t,'portIdStatus'),mode:field(t,'portAccessMode'),ret:ret(t),same:/All status are the same/i.test(t)};
}
const reasonOf=e=>str(e?.data?.MESSAGE||e?.data?.StatusDesc).replace(/_\(_/g,' (').replace(/_\)_?/g,') ').trim();
function buildDispatch({events=[],cmdTrace=[],files=[],eqpOf}){
 const own=owners(events,files,eqpOf),eq=own.eq, trace=events.filter(e=>e.src==='TRACE'),cmd=events.filter(e=>e.src==='CMD').sort(order);
 // Only add reconstructed reports for trace-only equipment; avoids ambiguity and double-counting across machines.
 const cmdEq=new Set(cmd.map(eq).filter(Boolean));
 const seenCmd=new Set();
 const cs=cmd.concat(cmdTrace.filter(e=>eq(e)&&!cmdEq.has(eq(e)))).sort(order).filter(e=>{const id=eq(e);if(!id)return true;const k=[id,e.ts,e.tag,e.text||JSON.stringify(e.data)].join('|');if(seenCmd.has(k))return false;seenCmd.add(k);return true});
 const rr=trace.map(parseReport).filter(Boolean),snap=trace.map(portSnapshot).filter(Boolean),devices=new Map(),byIdentity=new Map(),results=new Map(),requests=new Map(),groups=[];
 const uniq=new Set();
 for(const e of cs){
   const id=eq(e);if(id){let a=devices.get(id);if(!a)devices.set(id,a=[]);a.push(e)}
   if(!identity(e))continue;
   const key=ownKey(e,eq);
   if(e.tag==='PRE_RUN_CHECK'){let a=requests.get(key);if(!a)requests.set(key,a=[]);a.push(e)}
   if(e.tag==='PRE_RUN_CHECK_RESULT'||isReport(e,'EAP_PRE_RUN_CHECK')){let a=results.get(key);if(!a)results.set(key,a=[]);a.push(e)}
 }
 for(const [key,res] of results){
   // RESULT and REPORT_MSG represent one outcome. Prefer RESULT and retain REPORT_MSG only if no closely matching RESULT.
   const actual=res.filter(e=>e.tag==='PRE_RUN_CHECK_RESULT');
   const outcomes=res.filter(e=>e.tag==='PRE_RUN_CHECK_RESULT'||!actual.some(x=>close(e.ts,x.ts,3000)&&pass(e)===pass(x)&&fail(e)===fail(x))).sort(order);
   const reqs=requests.get(key)||[],attempts=[],usedReq=new Set();let prevTs=-Infinity;
   const valids=outcomes.filter(e=>{if(!pass(e)&&!fail(e))return false;const sig=[key,e.ts,pass(e)].join('|');if(uniq.has(sig))return false;uniq.add(sig);return true});
   for(let i=0;i<valids.length;i++){
     const e=valids[i];
     // 兩次檢查重疊時，結果依請求順序回來；請求比結果多，代表較早的請求沒有結果。
     const cand=reqs.filter(x=>!usedReq.has(x)&&x.ts<=e.ts&&e.ts-x.ts<=120000),newest=last(cand),nextReq=reqs.find(x=>x.ts>e.ts);
     const waiting=newest?valids.slice(i).filter(x=>x.ts-newest.ts<=120000&&(!nextReq||x.ts<nextReq.ts)).length:0;
     const req=cand[Math.max(0,cand.length-waiting)]||null;
     for(const x of cand)if(req&&x.ts<=req.ts)usedReq.add(x);
     const previousOutcome=prevTs;prevTs=e.ts;
     const eqp=eq(e),p=port(e.port||req?.port);
     const a={e,request:req,eqp,box:e.cassette,lot:e.lot,recipe:e.recipe||req?.recipe||'',port:p,ok:pass(e)&&!fail(e),reports:[]};
     a.reason=a.ok?'':reasonOf(e)||reasonOf(res.find(x=>close(x.ts,e.ts,3000)&&fail(x)&&reasonOf(x)));
     if(complete(a)){
       const lo=Math.max(req?.ts??e.ts-30000,previousOutcome+1);
       a.reports=rr.filter(r=>r.eqp===eqp&&r.lot===a.lot&&r.box===a.box&&r.e.ts>=lo&&r.e.ts<=e.ts+3000&&/^EAP_(?:PRE_RUN_CHECK|LIMITTABLE_CHECK|RMSI_COMPARE|ECS_COMPARE|RECIPE_CHECK|RECIPE_COMPARE|PPID_CHECK)$/.test(r.event));
     }
     attempts.push(a);
   }
   byIdentity.set(key,attempts);
   let group=null;
   for(const a of attempts){
     const dev=devices.get(a.eqp)||cs.filter(e=>e.file===a.e.file);
     const boundary=group&&dev.some(e=>e.ts>=group.last&&e.ts<a.e.ts&&e.cassette===a.box&&(isInstall(e)||isRemove(e)));
     if(!group||boundary||a.e.ts-group.last>1800000||group.attempts.at(-1).ok!==a.ok||(group.recipe&&a.recipe&&group.recipe!==a.recipe)){
       group={key,eqp:a.eqp,mach:own.mach(a.eqp),lot:a.lot,box:a.box,recipe:a.recipe,ev:a.e,first:a.request?.ts??a.e.ts,last:a.e.ts,attempts:[],ok:a.ok,sourceFile:a.e.file};groups.push(group)
     }
     group.recipe=group.recipe||a.recipe;group.attempts.push(a);group.last=a.e.ts;group.ev=a.e;
   }
 }
 // Per equipment context from actual evidence; do not infer physical failure from absence.
 for(const c of groups){
   const dev=devices.get(c.eqp)||cs.filter(e=>e.file===c.sourceFile),a=c.attempts.at(-1);
   const next=first(groups.filter(x=>x.key===c.key&&x.first>c.last).sort((a,b)=>a.first-b.first));
   const ceiling=Math.min(c.last+3600000,next?.first??Infinity);
   const sameBox=e=>e.cassette===c.box&&(!valid(e.lot)||e.lot===c.lot);
   const sameLot=e=>sameBox(e)&&e.lot===c.lot;
   const coverage=[...dev,...trace.filter(e=>c.eqp?own.eq(e)===c.eqp:e.file===c.sourceFile)].filter(e=>e.ts>=c.first&&e.ts<=ceiling).sort(order);
   c.end=Math.min(ceiling,last(coverage)?.ts??c.last);
   c.install=first(dev.filter(e=>e.ts>=c.last&&e.ts<ceiling&&sameBox(e)&&isInstall(e)));
   c.actualPort=c.install?port(c.install.port):'';
   // No second attempt's installation is used for a failed prior PPC.
   if(!c.ok||!c.eqp){c.install=null;c.actualPort=''}
   const p=c.actualPort;
   const finish=c.install?first(dev.filter(e=>e.ts>c.install.ts&&port(e.port)===p&&(isRemove(e)||isInstall(e))&&(!isRemove(e)||sameBox(e)))):null;
   const hi=Math.min(ceiling,finish?.ts??Infinity);
   c.check=c.install?last(dev.filter(e=>isCheck(e)&&port(e.port)===p&&e.ts<=c.install.ts&&e.ts>=Math.max(c.last,c.install.ts-30000)&&(!valid(e.cassette)||sameBox(e)))):null;
   c.getLot=c.install?first(dev.filter(e=>e.ts>=c.install.ts&&e.ts<hi&&sameLot(e)&&port(e.port)===p&&isReport(e,'EAP_GET_LOT_INFO')&&pass(e))):null;
   c.start=c.install?first(dev.filter(e=>e.ts>=c.install.ts&&e.ts<hi&&sameLot(e)&&port(e.port)===p&&job(e,'JOB_START'))):null;
   c.remove=finish&&isRemove(finish)?finish:null;
   c.reports=c.attempts.flatMap(x=>x.reports);
   c.p0na=c.reports.filter(r=>/^(?:P0NA|PNA|NA)$/i.test(r.port)&&/^false$/i.test(r.ret)&&/不存於系統中/.test(r.message));
   c.finalRTD=c.reports.filter(r=>r.event==='EAP_PRE_RUN_CHECK');
   c.context=[];
   for(const att of c.attempts){
     const time=att.request?.ts??att.e.ts;
     const state=new Map();
     for(const x of dev){
       if(x.ts>time)break;
       if(job(x,'JOB_START'))state.set(port(x.port),x);
       else if(job(x,'JOB_END')||isRemove(x)){const prev=state.get(port(x.port));if(prev&&(prev.cassette===x.cassette||prev.lot===x.lot))state.delete(port(x.port))}
       else if(isInstall(x)){const prev=state.get(port(x.port));if(prev&&prev.cassette!==x.cassette)state.delete(port(x.port))}
     }
     const other=[...state.values()].filter(x=>x.lot!==c.lot&&time-x.ts<=86400000);
     const nearest=new Map();
     for(const s of snap.filter(s=>s.eqp===c.eqp&&s.e.ts>=time-600000&&s.e.ts<=time+120000)){
       const prior=nearest.get(s.port);
       // Prefer a preceding snapshot; otherwise closest following snapshot (label actual time).
       if(!prior||(s.e.ts<=time&&(prior.e.ts>time||s.e.ts>prior.e.ts))||(s.e.ts>time&&prior.e.ts>time&&s.e.ts<prior.e.ts))nearest.set(s.port,s);
     }
     c.context.push({attempt:att,other,ports:[...nearest.values()].sort((x,y)=>x.port.localeCompare(y.port))});
   }
   c.portHistory={};
   for(const x of dev.filter(isInstall)){const p=port(x.port);if(!c.portHistory[p])c.portHistory[p]={count:0,last:null};c.portHistory[p].count++;c.portHistory[p].last=x}
   // Only exact batch/box fields qualify as cargo-specific demand; generic calls remain machine-level.
   c.demands=trace.filter(e=>e.ts>=c.last&&e.ts<=Math.min(ceiling,c.install?.ts??Infinity)&&/^(?:LoadPortDemandProd|LoadPortDemandProdByCriteria)$/.test(method(e.text||''))&&eqid(field(e.text,'in_EQPName'))===c.eqp).map(e=>({e,port:port(field(e.text,'in_PortID')),lot:field(e.text,'in_LotID')||field(e.text,'in_Schedule')||field(e.text,'in_BondingSchedule'),box:field(e.text,'in_FoupID')||field(e.text,'in_CASSETTEID'),id:out(e.text,'out_TransferJobID'),ret:ret(e.text),message:out(e.text,'out_Message')})).filter(x=>x.lot===c.lot&&x.box===c.box);
   c.status=!c.ok?'fail':c.install?'loaded':'pending';
   c.comparables=0;
 }
 // 同批、同盒、同機台、同 Recipe 之後重做並已上機：前面那次不必再查派工。
 for(const c of groups){
   c.retry=c.eqp&&!c.install?first(groups.filter(x=>x!==c&&x.key===c.key&&x.install&&x.first>c.last&&x.first-c.last<=86400000&&(!x.recipe||!c.recipe||x.recipe===c.recipe)).sort((a,b)=>a.first-b.first)):null;
   if(c.retry&&c.status==='pending')c.status='retried';
 }
 for(const c of groups)c.comparables=groups.filter(x=>x!==c&&c.eqp&&x.eqp===c.eqp&&x.lot!==c.lot&&x.p0na.length&&x.install).length;
 return groups.sort((a,b)=>b.last-a.last)
}
const hms=t=>{const d=new Date(t),z=n=>String(n).padStart(2,'0');return z(d.getHours())+':'+z(d.getMinutes())+':'+z(d.getSeconds())};
function dispatchSummary(c){
 let t=c.attempts.length+' 次 PPC '+(c.ok?'成功':'失敗')+'；';
 if(c.p0na.length)t+=c.p0na.length+' 筆 P0NA RTD 上報失敗'+(c.comparables?'（同機台另有 '+c.comparables+' 筆同類錯誤後仍上機）':'')+'，不等同 PPC 失敗。';
 if(c.finalRTD.length)t+='最後 PPC RTD 上報：'+(last(c.finalRTD).ret||'回傳未知')+'。';
 const again=c.retry?'同批同盒於 '+hms(c.retry.first)+' 重做 PPC，'+hms(c.retry.install.ts)+' 已在 '+c.retry.actualPort+' 上機':'';
 if(!c.ok){const why=last(c.attempts).reason;return t+(why?'原因：'+why+'。':'Log 沒有寫失敗原因。')+(again?again+'。':'')}
 if(again)return t+'這次之後未見上機；'+again+'，這次不必再查派工。';
 if(!c.eqp)return t+'機台身分未確認，無法可靠核對上貨與派工。';
 if(c.install)return t+'已見 '+c.actualPort+' FOUP Install SUCCESS'+(c.start?'、JOB_START。':'；開工另待確認。');
 return t+'在已載入的查證區間未見同機台、同盒號上機回報；需核對 RTD/MCS 的派工及目的 Port，不能由 PPC 成功或 P0NA 推定已派車、Port 故障或機台斷線。';
}
const slotMessage=e=>/Slot\s*Map\s*Time\s*Out/i.test(e.data?.MESSAGE||e.data?.StatusDesc||e.text||'');
const slotFail=e=>(e.tag==='RUN_FAIL'||isReport(e,'EAP_EQP_TRACKIN_CHECK'))&&evName(e)==='EAP_EQP_TRACKIN_CHECK'&&fail(e)&&slotMessage(e)&&identity(e)&&!!port(e.port);
function smlValues(e){
 const vals=[];
 for(const line of (e.text||'').split(/\r?\n/)){
   const m=line.match(/^\s*<(A|B|U1|U2|U4|U8|I1|I2|I4|I8)\s*\[\d+\]\s*(.*?)>\s*(?:\/\*\s*Name=([^,\s]*).*\*\/)?\s*$/);
   if(m)vals.push({type:m[1],value:m[2].replace(/^'(.*)'$/,'$1'),name:m[3]||''})
 }
 return vals
}
const nval=x=>/^0x[\da-f]+$/i.test(str(x))?parseInt(x,16):/^\d+$/.test(str(x))?Number(x):NaN;
function requestFields(e){
 const vals=smlValues(e),get=k=>vals.find(x=>x.name===k)?.value;
 return {action:get('CARRIERACTION')||vals[1]?.value,box:get('CARRIERID')||vals[2]?.value,port:port(get('PTN')||vals[3]?.value)}
}
function ackFields(e){
 const vals=smlValues(e),ack=vals[0];return {ack:ack&&ack.type!=='A'?nval(ack.value):NaN,code:vals[1]?.type!=='A'&&Number.isFinite(nval(vals[1]?.value))?nval(vals[1].value):null,message:vals.find(x=>x.type==='A')?.value||''}
}
// SEMI E87 CAACK：4 是已接受、完成後另以事件通知，不是拒絕。
const CAACK={0:'已接受並執行',1:'拒絕：指令無效',2:'拒絕：目前無法執行',3:'拒絕：資料或參數錯誤',4:'已接受，稍後執行並以事件通知',5:'拒絕：狀態不允許',6:'已執行但有錯誤'};
const ackKind=n=>n===0||n===4?'ack-ok':[1,2,3,5].includes(n)?'rejected':'ack-nonzero';
const ackText=c=>'S3F18 ACK='+c.ackCode+(CAACK[c.ackCode]?'（'+CAACK[c.ackCode]+'）':'')+(c.code!=null?'、錯誤 '+c.code:'')+(c.ackMessage?' '+c.ackMessage:'');
function buildSlotMap({events=[],runs=[],files=[],eqpOf}){
 const own=owners(events,files,eqpOf),eq=own.eq,cmd=events.filter(e=>e.src==='CMD').sort(order), sml=events.filter(e=>e.src==='SML').sort(order), cases=[],smlByTid=new Map();
 for(const e of sml)if(e.tid!=null&&(e.tag==='S3F17'||e.tag==='S3F18')){let a=smlByTid.get(e.tid);if(!a)smlByTid.set(e.tid,a=[]);a.push(e)}
 const failCmd=cmd.filter(slotFail),claimed=new Set();
 for(const r of runs){
   const li=r.lines.find(e=>/建立劇本LI變數/.test(e.text||'')), t=li?.text||'';
   const c0={eqp:eqid(field(t,'EQP_NAME'))||eqid(field(t,'EQP_ID'))||own.eq(li||r.lines[0]),lot:field(t,'LOT_ID')||field(t,'LOTID'),box:field(t,'CASSETTEID'),port:port(field(t,'PORTID')),mach:field(t,'MACH_ID'),oper:field(t,'LOT_OPER')||field(t,'MACH_OPER')};
   if(!complete(c0)||!c0.port)continue;
   const lines=r.lines.slice().sort(order), usedStarts=new Set();
   for(const ev of lines.filter(e=>/等待事件發生逾時/.test(e.text||'')&&/WaitEvent/i.test(e.component||''))){
     const wait=last(lines.filter(e=>e.ts<=ev.ts&&e.component===ev.component&&/Monitor CEID\s*:\s*\d+/.test(e.text||'')&&!usedStarts.has(e)));
     if(!wait)continue;
     const ceid=(wait.text.match(/Monitor CEID\s*:\s*(\d+)/)||[])[1]||'';
     const failure=first(lines.filter(e=>e.ts>=ev.ts&&e.ts-ev.ts<=5000&&slotMessage(e)));
     const reports=failCmd.filter(e=>eq(e)===c0.eqp&&e.lot===c0.lot&&e.cassette===c0.box&&port(e.port)===c0.port&&e.ts>=ev.ts&&e.ts-ev.ts<=15000);
     if(!failure&&!reports.length)continue; // Other EAP WaitEvent timeouts are not necessarily Slot Map.
     usedStarts.add(wait);reports.forEach(e=>claimed.add(e));
     const c={...c0,run:r,identity:li,ev,wait,ceid,failure,reports,duration:ev.ts-wait.ts,kind:'wait',req:null,ack:null,ackCode:null,ackMessage:'',code:null,smlOwnerConfirmed:false,traceSend:null,traceRecv:null};
     const sends=(r.secs||[]).filter(s=>s.out&&s.sf==='S3F17'&&s.ts<=wait.ts&&wait.ts-s.ts<=30000);
     const send=last(sends);
     const rec=send?first((r.secs||[]).filter(s=>!s.out&&s.sf==='S3F18'&&s.tid===send.tid&&s.ts>=send.ts&&s.ts<=wait.ts&&s.comp===send.comp)):null;
     if(send)c.traceSend=send.ev;if(rec)c.traceRecv=rec.ev;
     if(send&&rec){
       const tx=smlByTid.get(send.tid)||[],pairs=[];
       for(const q of tx.filter(x=>x.tag==='S3F17'&&x.way==='Sent'&&close(x.ts,send.ts,1000))){
         const owner=own.smlEq(q);if(owner&&owner!==c.eqp)continue;
         const f=requestFields(q);if(f.action!=='ProceedWithCarrier'||f.box!==c.box||f.port!==c.port)continue;
         // Same SML file, unique reply before next reuse of TID.
         const next=first(tx.filter(x=>x.file===q.file&&x.tag==='S3F17'&&x.way==='Sent'&&x.ts>q.ts));
         const replies=tx.filter(x=>x.file===q.file&&x.tag==='S3F18'&&x.way==='Rcvd'&&x.ts>=q.ts&&(!next||x.ts<next.ts)&&close(x.ts,rec.ts,1000));
         if(replies.length===1)pairs.push({q,a:replies[0],owner});
       }
       if(pairs.length===1){
         const pair=pairs[0],d=ackFields(pair.a);
         c.req=pair.q;c.ack=pair.a;c.smlOwnerConfirmed=pair.owner===c.eqp;
         if(Number.isFinite(d.ack)){c.ackCode=d.ack;c.code=d.code;c.ackMessage=d.message;
           c.kind=ackKind(d.ack);
         }
       }else if(pairs.length>1)c.ambiguous=true;
     }
     const dev=cmd.filter(e=>eq(e)===c.eqp&&port(e.port)===c.port&&e.cassette===c.box&&(!valid(e.lot)||e.lot===c.lot));
     const install=last(dev.filter(e=>isInstall(e)&&e.ts<=wait.ts&&wait.ts-e.ts<=600000));
     const prevRemove=last(dev.filter(e=>isRemove(e)&&e.ts<=wait.ts));
     c.install=install&&(!prevRemove||prevRemove.ts<install.ts)?install:null;
     c.ppc=c.install?last(cmd.filter(e=>eq(e)===c.eqp&&e.lot===c.lot&&e.cassette===c.box&&(e.tag==='PRE_RUN_CHECK_RESULT'||isReport(e,'EAP_PRE_RUN_CHECK'))&&e.ts<=c.install.ts&&c.install.ts-e.ts<=1800000&&(!prevRemove||e.ts>prevRemove.ts))):null;
     if(c.ppc&&(!pass(c.ppc)||fail(c.ppc)))c.ppc=null;
     c.mvin=last(dev.filter(e=>/^MVIN/.test(e.tag)&&e.ts<=wait.ts&&wait.ts-e.ts<600000&&e.lot===c.lot));
     const nextInstall=first(dev.filter(e=>isInstall(e)&&e.ts>ev.ts));
     c.remove=first(dev.filter(e=>isRemove(e)&&e.ts>=ev.ts&&e.ts-ev.ts<=600000&&(!nextInstall||e.ts<nextInstall.ts)));
     c.takeout=first(dev.filter(e=>e.tag==='TAKE_OUT_FOUP'&&e.ts>=ev.ts&&e.ts<(c.remove?.ts??ev.ts+600000)));
     c.takeoutReport=first(dev.filter(e=>isReport(e,'EAP_TAKEOUT_FOUP')&&e.ts>=ev.ts&&e.ts<(c.remove?.ts??ev.ts+600000)));
     cases.push(c);
   }
 }
 // CMD-only: collapse RUN_FAIL + REPORT_MSG twins, not independent attempts.
 const remaining=failCmd.filter(e=>!claimed.has(e));
 for(const e of remaining){
   const prior=last(cases.filter(c=>c.kind==='cmd'&&c.eqp===eq(e)&&c.sourceFile===e.file&&c.lot===e.lot&&c.box===e.cassette&&c.port===port(e.port)&&e.ts-c.ev.ts<=5000&&e.ts>=c.ev.ts));
   if(prior){prior.reports.push(e);continue}
   cases.push({eqp:eq(e),mach:own.mach(eq(e)),sourceFile:e.file,lot:e.lot,box:e.cassette,port:port(e.port),ev:e,reports:[e],kind:'cmd'});
 }
 // 已被拒絕、但沒有 Trace 逾時可對的：補到只有 CMD 的案例，否則單獨列出，避免 log 提早結束就漏掉。
 const seenReject=new Set();
 for(const q of sml.filter(e=>e.tag==='S3F17'&&e.way==='Sent'&&e.tid!=null)){
   const f=requestFields(q);if(f.action!=='ProceedWithCarrier'||!valid(f.box)||!f.port)continue;
   const tx=smlByTid.get(q.tid)||[],next=first(tx.filter(x=>x.file===q.file&&x.tag==='S3F17'&&x.way==='Sent'&&x.ts>q.ts));
   const replies=tx.filter(x=>x.file===q.file&&x.tag==='S3F18'&&x.way==='Rcvd'&&x.ts>=q.ts&&x.ts-q.ts<=60000&&(!next||x.ts<next.ts));
   if(replies.length!==1)continue;
   const a=replies[0],d=ackFields(a);if(ackKind(d.ack)!=='rejected')continue;
   const sig=[q.ts,q.tid,f.box,f.port].join('|');if(seenReject.has(sig))continue;seenReject.add(sig);
   const owner=own.smlEq(q),same=cases.filter(c=>c.box===f.box&&c.port===f.port&&(!owner||!c.eqp||owner===c.eqp));
   if(same.some(c=>c.req===q||(c.traceSend&&close(c.traceSend.ts,q.ts,1000))))continue;
   const info={req:q,ack:a,ackCode:d.ack,code:d.code,ackMessage:d.message};
   const cmdCase=first(same.filter(c=>c.kind==='cmd'&&!c.ack&&c.ev.ts>=a.ts&&c.ev.ts-a.ts<=600000).sort((x,y)=>x.ev.ts-y.ev.ts));
   if(cmdCase){Object.assign(cmdCase,info,{smlOwnerConfirmed:!!owner&&owner===cmdCase.eqp});continue}
   // 批號與機台只取同盒號最近 60 分鐘的紀錄。
   const near=last(cmd.filter(e=>e.cassette===f.box&&valid(e.lot)&&e.ts<=a.ts&&a.ts-e.ts<=3600000&&(!owner||!eq(e)||eq(e)===owner)));
   const eqp=owner||(near?eq(near):'');
   cases.push({eqp,mach:own.mach(eqp),sourceFile:q.file,lot:near?near.lot:'',box:f.box,port:f.port,ev:a,reports:[],kind:'rejected',noWait:true,smlOwnerConfirmed:!!owner,...info});
 }
 return cases.sort((a,b)=>b.ev.ts-a.ev.ts)
}
function slotSummary(c){
 if(c.kind==='cmd')return (c.ack?'同盒號、Port 的 '+ackText(c)+'，之後 ':'')+'CMD 回報 Slot Map 等待逾時；需補 Trace 確認監看 CEID 與等待時長'+(c.ack?'':'、SML 確認 S3F18 ACK')+'。不能直接判為 SECS T3 Timeout。';
 const scope=c.ack&&!c.smlOwnerConfirmed?'（SML 的 TID、時間、盒號及 Port 唯一相符，機台檔案來源待確認）':'';
 if(c.noWait)return ackText(c)+'：機台拒絕 ProceedWithCarrier；之後沒有找到 Slot Map 等待逾時的紀錄（log 可能在逾時前就結束，或 Trace 未載入）。'+(c.smlOwnerConfirmed?'':'批號與機台取自同盒號最近的 CMD 紀錄，請核對。');
 const wait='EAP 劇本等待 CEID '+c.ceid+' 逾時（'+(c.duration/1000).toFixed(1)+' 秒），不是等待 SECS Secondary 回覆的 T3 Timeout。';
 if(c.kind==='rejected')return ackText(c)+'：'+(c.smlOwnerConfirmed?'機台拒絕 ProceedWithCarrier':'相符 SML 候選回覆拒絕 ProceedWithCarrier')+scope+'，後續仍進入 Slot Map 等待。'+wait;
 if(c.kind==='ack-ok')return ackText(c)+scope+'；未見這筆指令被拒絕，仍有 '+wait;
 if(c.kind==='ack-nonzero')return ackText(c)+(CAACK[c.ackCode]?'':'（標準未定義，需依機台定義確認）')+scope+'。'+wait;
 return wait+' S3F18 '+(c.ambiguous?'配對不唯一':'ACK 未核實')+'，前置原因待確認。';
}
root.CimFlowCheck={ackText,CAACK,buildDispatch,buildSlotMap,dispatchSummary,slotSummary,raw};
})(typeof module==='object'?module.exports:window);
