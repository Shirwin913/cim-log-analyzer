/* SPC 查證：區分開工前 DCOP 查詢、量測資料上傳及 RTD 回報。
 * 只使用同一劇本 LI 身分、唯一相符的 CMD 觸發、同機台/Port/盒號作業邊界。 */
(function(root){
'use strict';
const non=v=>v!=null&&!/^(?:|NA|N\/A|0|null)$/i.test(String(v).trim());
const port=v=>{const m=String(v??'').match(/^P?0*(\d+)$/i);return m&&+m[1]>0?'P'+String(+m[1]).padStart(2,'0'):'';};
const field=(s,k)=>((s||'').match(new RegExp('名稱:\\s*'+k+',\\s*型態:\\s*\\w+,\\s*值:\\s*"([^"]*)"','i'))||[])[1]||'';
const out=(s,k)=>((s||'').match(new RegExp('名稱:\\s*'+k+',\\s*型態:\\s*\\w+,\\s*內容:\\s*"([^"]*)"','i'))||[])[1]||'';
const pass=e=>/^true$/i.test(String(e?.data?.ACTION_RESULT??''));
const evIs=(e,n)=>e.tag==='REPORT_MSG'&&e.data?.EVENT===n;
const latest=a=>a.length?a[a.length-1]:null;
const first=a=>a.length?a[0]:null;
const close=(a,b,n)=>Math.abs(a-b)<=n;
const failure=t=>/執行後回傳:\s*False\b|"Result"\s*:\s*false\b|HTTP\s*(?:狀態|status)?\s*[:：]?\s*[45]\d\d\b/i.test(t);
const httpOf=t=>((t||'').match(/HTTP\s*(?:狀態|status)?\s*[:：]?\s*([45]\d\d)\b/i)||[])[1]||'';
const method=t=>(t.match(/呼叫的方法名稱:\s*(\S+)/)||[])[1]||(t.match(/AutoSPCService\.([\w]+)\s*\(/)||[])[1]||'';
const service=t=>(t.match(/呼叫的服務名稱:\s*(\S+)/)||[])[1]||(/AutoSPCService\./.test(t)?'AutoSPCService':'');
function build({events,runs,eqpOf}){
 const cmd=events.filter(e=>e.src==='CMD').sort((a,b)=>a.ts-b.ts), trace=events.filter(e=>e.src==='TRACE').sort((a,b)=>a.ts-b.ts);
 const eq=e=>e.eqp||eqpOf(e)||'';
 const requests=cmd.filter(e=>/^SPC_Data_Upload$/i.test(e.tag));
 const related=[];
 for(const r of runs.filter(r=>/^SPC_Data_Upload$/i.test(r.name))){
  const li=r.lines.find(e=>/建立劇本LI變數/.test(e.text||''));
  const t=li?.text||'';
  const c={run:r,identity:li||null,eqp:field(t,'EQP_NAME')||field(t,'EQP_ID')||'',port:port(field(t,'PORTID')),box:field(t,'CASSETTEID'),lot:field(t,'LOT_ID'),mach:field(t,'MACH_ID'),oper:field(t,'LOT_OPER')};
  const matches=requests.filter(e=>non(c.eqp)&&eq(e)===c.eqp&&non(c.lot)&&e.lot===c.lot&&non(c.box)&&e.cassette===c.box&&!!c.port&&port(e.port)===c.port&&close(e.ts,r.ts,2000));
  c.candidates=matches;
  const failed=r.lines.filter(e=>failure(e.text||'')&&/AutoSPCService|GetDCOPbyLotCurrentStep|out_DCOPList/i.test(e.text||''));
  // 同一次呼叫可能先記 HTTP 錯誤、再記一行「執行後回傳: False」：2 秒內只有一行帶 HTTP 碼的算同一次，留帶 HTTP 碼的；兩行都有 HTTP 碼就是兩次
  c.failures=[];
  for(const e of failed){
   const p=latest(c.failures);
   if(p&&close(p.ts,e.ts,2000)&&!!httpOf(p.text)!==!!httpOf(e.text)){if(httpOf(e.text))c.failures[c.failures.length-1]=e;continue;}
   c.failures.push(e);
  }
  related.push(c);
 }
 const cases=[];
 for(const c of related){
  c.request=c.candidates.length===1&&related.filter(x=>x.candidates.includes(c.candidates[0])).length===1?c.candidates[0]:null;
  // Keep each DCOP request failure separately; do not claim lack of configuration from HTTP 403.
  for(const ev of c.failures){
   const t=ev.text||'', http=httpOf(t);
   const dep=c.run.lines.find(e=>e.ts>=ev.ts&&/PD\[WebService\w*§out_Message\]/i.test(e.text||'')&&/無法取得對應的PD變數|Exception/.test(e.text||''))||null;
   const end=dep?c.run.lines.find(e=>e.ts>=dep.ts&&/走失敗路徑/.test(e.text||''))||null:null;
   cases.push({...c,ev,src:'TRACE',http,service:service(t),method:method(t),dep,end,kind:'dcop',message:out(t,'out_Message')||out(t,'ref_Message')});
  }
 }
 // CMD alone establishes a trigger only, not the WebService result.
 for(const e of requests){
  if(related.some(c=>c.request===e))continue;
  cases.push({ev:e,request:e,src:'CMD',kind:'unknown',eqp:eq(e),box:e.cassette||'',lot:e.lot||'',port:port(e.port),mach:e.data?.MACH_ID||'',oper:e.data?.LOT_OPER||'',ambiguous:related.some(c=>c.candidates.includes(e))});
 }
 for(const c of cases){
  const t=c.ev.ts, whole=non(c.eqp)&&non(c.box)&&non(c.lot)&&!!c.port;
  c.install=c.getLot=c.ppc=c.jobStart=c.remove=c.nextInstall=null;c.reports=[];c.timeouts=[];c.offline=[];
  if(whole){
   const samePort=e=>eq(e)===c.eqp&&port(e.port)===c.port;
   const sameBox=e=>samePort(e)&&e.cassette===c.box;
   const sameLot=e=>sameBox(e)&&e.lot===c.lot;
   const installs=cmd.filter(e=>samePort(e)&&evIs(e,'EAP_FOUP_INSTALL_EQP')&&pass(e));
   const prev=latest(installs.filter(e=>e.ts<=t));
   const sinceRemove=latest(cmd.filter(e=>samePort(e)&&evIs(e,'EAP_FOUP_REMOVE')&&pass(e)&&e.ts<=t));
   if(prev&&prev.cassette===c.box&&t-prev.ts<=600000&&(!sinceRemove||sinceRemove.ts<prev.ts))c.install=prev;
   const lo=c.install?.ts??c.request?.ts??t;
   c.nextInstall=first(installs.filter(e=>e.ts>t));
   c.remove=first(cmd.filter(e=>sameBox(e)&&evIs(e,'EAP_FOUP_REMOVE')&&pass(e)&&e.ts>t&&(!c.nextInstall||e.ts<c.nextInstall.ts)));
   const hi=Math.min(c.remove?.ts??Infinity,c.nextInstall?.ts??Infinity,t+3600000);
   c.getLot=latest(cmd.filter(e=>sameLot(e)&&evIs(e,'EAP_GET_LOT_INFO')&&pass(e)&&e.ts>=lo&&e.ts<=t));
   if(c.install)c.jobStart=first(cmd.filter(e=>sameLot(e)&&e.tag==='JOB_STATUS'&&e.data?.JOB_STATUS==='JOB_START'&&e.ts>=lo&&e.ts<hi));
   // PPC may intentionally lack Port; must carry exact EQP, FOUP, Lot and follow previous same-cargo removal.
   const prevRemove=latest(cmd.filter(e=>sameBox(e)&&evIs(e,'EAP_FOUP_REMOVE')&&pass(e)&&e.ts<lo));
   const ppc=latest(cmd.filter(e=>eq(e)===c.eqp&&e.cassette===c.box&&e.lot===c.lot&&evIs(e,'EAP_PRE_RUN_CHECK')&&(!port(e.port)||port(e.port)===c.port)&&e.ts<=lo&&lo-e.ts<=1800000&&(!prevRemove||e.ts>prevRemove.ts)));
   c.ppc=pass(ppc)?ppc:null;
   if(c.ppc){
    c.reports=trace.filter(e=>{const s=e.text||'';return close(e.ts,c.ppc.ts,15000)&&/呼叫的方法名稱:\s*ReportRTDService_RecordDB/.test(s)&&failure(s)&&field(s,'in_EQPName')===c.eqp&&field(s,'in_FoupID')===c.box&&field(s,'in_Schedule')===c.lot&&/^(?:P0NA|PNA|NA)$/i.test(field(s,'in_PortID'))&&/不存於系統中/.test(out(s,'ResultString'));});
   }
   // Equipment-level context, never a proven cargo-specific cause.
   const from=t-1800000,to=Math.min(t+1800000,c.remove?.ts??Infinity,c.nextInstall?.ts??Infinity);
   c.timeouts=trace.filter(e=>eq(e)===c.eqp&&e.ts>=from&&e.ts<=to&&/等待S\d+F\d+ SecondaryIn訊息\(TID=\d+\)發生逾時/.test(e.text||''));
   c.offline=trace.filter(e=>e.ts>=from&&e.ts<=to&&/呼叫的方法名稱:\s*SetPortInfo/.test(e.text||'')&&field(e.text,'eqpName')===c.eqp&&port(field(e.text,'portId'))===c.port&&field(e.text,'connStatus')==='OFFLINE'&&/執行後回傳:\s*True\b/i.test(e.text||''));
  }
 }
 return cases.sort((a,b)=>b.ev.ts-a.ev.ts);
}
function summary(c){
 if(c.kind==='unknown')return 'CMD 已觸發 SPC_Data_Upload，'+(c.ambiguous?'Trace 配對不唯一':'未找到可唯一配對的 Trace 劇本')+'，不能判定查詢成功或失敗。';
 const msg=c.http?'HTTP '+c.http+(c.http==='403'?' Forbidden（服務拒絕請求）':''):c.message||'服務回傳失敗';
 return (c.service||'SPC 服務')+(c.method?'.'+c.method:'')+'：'+msg+'。'+(c.dep?'後續 out_Message 變數無法取得'+(c.end?'，劇本走失敗路徑':'')+'。':'')+(c.install?'已確認 FOUP Install 成功；':'未確認 FOUP Install；')+(c.jobStart?'同一次上機有 JOB_START 紀錄。':c.install?'同次上機未見 JOB_START；是否因此未開工待查。':'不能判定開工狀態。');
}
root.CimSpc={build,summary};
})(typeof module==='object'?module.exports:window);
