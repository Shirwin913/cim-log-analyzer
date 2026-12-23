/* 取貨異常：以直接證據串聯 CMD、Trace WebService 和原始 SML。
 * 不依 CEID 常數猜測機台、不把空白錯誤訊息當作根因，也不把報告成功等同搬運成功。 */
(function(root){
'use strict';
const port = p => {const m=String(p??'').match(/^(?:P)?0*(\d+)$/i);return m?'P'+String(+m[1]).padStart(2,'0'):'';};
const nonempty = v => v!=null && !/^(?:|NA|N\/A|0|null)$/i.test(String(v).trim());
const result = e => String(e?.data?.ACTION_RESULT??'').trim().toLowerCase();
const isFail = e => e?.tag==='REPORT_MSG' && e.data?.EVENT==='EAP_TAKEOUT_FOUP' && result(e)==='false';
const isUnclamp = e => e?.tag==='REPORT_MSG' && e.data?.EVENT==='EAP_EQP_UN_CLAMP' && result(e)==='true';
const field = (s,k,mode) => {const m=String(s||'').match(new RegExp('名稱:\\s*'+k+',\\s*型態:\\s*\\w+,\\s*'+mode+':\\s*"([^"]*)"','i'));return m ? m[1] : undefined;};
function ws(e){
 const t=e.text||'', [pre,pd='']=t.split('產生PD變數');
 const input=k=>field(pre,k,'值'), out=k=>field(pd,k,'內容');
 const times=t.match(/MQTT拋送時間\s*:\s*(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d[,.]\d{3})\s*,\s*收到的回覆時間\s*:\s*(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d[,.]\d{3})\s*,/);
 const parse=s=>Date.parse(s.trim().replace(' ','T').replace(',','.'));
 const wait=times?parse(times[2])-parse(times[1]):NaN;
 return {ev:e,eqp:input('in_EQPName')||input('in_Eqp')||'',port:port(input('in_PortID')),box:input('in_FoupID')||input('in_Foup')||'',
 method:(t.match(/呼叫的方法名稱:\s*(\S+)/)||[])[1]||'',service:(t.match(/呼叫的服務名稱:\s*(\S+)/)||[])[1]||'',
 ret:(t.match(/執行後回傳:\s*(\S+)/)||[])[1]||'',id:out('out_TransferJobID'),message:out('out_Message'),atoMessage:out('ref_Message')??out('out_Sys_Msg'),latency:Number.isFinite(wait)&&wait>=0?wait:null,topic:(t.match(/Topic\s*:\s*(\S+)/)||[])[1]||'',timeout:(t.match(/Timeout設定:\s*(\d+)/)||[])[1]||''};
}
// PD 裡太長的訊息會被截成「......」：同一個劇本後面組回報訊息時有完整的，用開頭相同的那一段補回來
function whole(m,r){
 if(!m||!r||!/\.{3,}\s*$/.test(m))return m;
 const head=m.replace(/\s*\.{3,}\s*$/,'');if(head.length<8)return m;
 for(const e of r.lines)for(const x of (e.text||'').matchAll(/"([^"]+)"/g)){const i=x[1].indexOf(head);if(i>=0&&x[1].length-i>head.length&&!/\.{3,}\s*$/.test(x[1]))return x[1].slice(i).trim().replace(/[,，]$/,'');}
 return m;
}
function build({events,runs,eqpOf,smlEqpOf}) {
 const cmd=events.filter(e=>e.src==='CMD'), trace=events.filter(e=>e.src==='TRACE'), sml=events.filter(e=>e.src==='SML'&&e.tag==='S6F11'&&e.way==='Rcvd');
 const failures=cmd.filter(isFail), cases=[], claimed=new Set(), runBy=new Map();
 for(const r of runs)for(const e of r.lines)runBy.set(e.id,r);
 const getEqp=e=>e.eqp||eqpOf(e)||'';
 const same=(e,c)=>nonempty(c.eqp)&&getEqp(e)===c.eqp&&nonempty(c.box)&&e.cassette===c.box&&!!c.port&&port(e.port)===c.port;
 const unique=a=>a.length===1?a[0]:null;
 const near=(a,b,n)=>Math.abs(a-b)<=n;
 const before=(e,t,n)=>e.ts<=t&&t-e.ts<=n;
 const knownLot=e=>nonempty(e?.lot)?e.lot:'';
 const atos=trace.filter(e=>e.component&&/^WS_/.test(e.component)&&/AutoTrackOut/i.test(e.component)&&/執行後回傳:/.test(e.text||'')).map(e=>({w:ws(e),r:runBy.get(e.id)}));
 for(const e of trace){
  if(!/呼叫的方法名稱:\s*LoadPortDemandTakeOutFOUP\b/.test(e.text||''))continue;
  const w=ws(e);
  if(w.ret.toLowerCase()!=='false')continue;
  const c={...w,src:'TRACE',run:runBy.get(e.id),failReport:null};
  c.message=whole(c.message,c.run);
  cases.push(c);
 }
 for(const c of cases){
  const matches=failures.filter(f=>same(f,c)&&near(f.ts,c.ev.ts,3000));
  if(matches.length===1&&cases.filter(x=>same(matches[0],x)&&near(matches[0].ts,x.ev.ts,3000)).length===1){c.failReport=matches[0];claimed.add(matches[0].id);}
  else if(matches.length)c.ambiguousReport=true;
 }
 for(const f of failures)if(!claimed.has(f.id)){
  // 沒有 Trace 時獨立保留 CMD 的失敗回報，不猜 WebService 或 Transfer Job。
  cases.push({ev:f,src:'CMD',eqp:getEqp(f),port:port(f.port),box:f.cassette||'',failReport:f});
 }
 for(const c of cases){
  const t=c.ev.ts,r=c.run, p=r?.prim;
  c.waitEnd=r?.lines.find(e=>/ScenarioWait_10S/.test(e.component||'')&&/暫停 .*秒已結束/.test(e.text||'')&&before(e,t,180000))||null;
  c.request=null;c.unclamp=null;c.jobEnd=null;c.mvout=null;c.ato=null;c.logic=null;c.sml=null;c.smlCandidate=null;c.lot=knownLot(c.failReport);
  if(p?.sf==='S6F11'&&p.ceid&&p.logic&&before(p.ev,t,120000)&&p.ev.file===c.ev.file){
   // 不看元件名稱：有些機台叫 LG_4009，沒有 UNCLAMP 字樣。
   // 真正觸發這次劇本的 PrimaryIn，找同一筆 CEID 邏輯，不取附近其他事件。
   const next=trace.filter(e=>e.file===p.ev.file&&e.tagRaw==='PrimaryIn'&&e.line>p.ev.line&&e.ts-p.ev.ts<=1500).sort((a,b)=>a.line-b.line);
   for(const e of next){if(e.tid!=null&&e.tid!==p.tid)break;if((e.text||'').includes('CEID:'+p.ceid+' 對應的邏輯元件:')&&(e.text||'').includes('"'+p.logic+'"')){c.logic={ev:e,ceid:p.ceid,tid:p.tid,name:p.logic};break;}}
   if(c.logic&&nonempty(c.box)){
    const m=sml.filter(e=>e.tid===p.tid&&String(e.ceid)===String(p.ceid)&&near(e.ts,p.ts,2000)&&(e.leaves||[]).some(x=>x.type==='A'&&x.value===c.box));
    const exact=m.filter(e=>nonempty(c.eqp)&&smlEqpOf(e)===c.eqp);
    if(exact.length===1)c.sml=exact[0];
    else if(!exact.length&&m.length===1&&!smlEqpOf(m[0]))c.smlCandidate=m[0];
   }
  }
  // CMD 啟動時間必須屬於同機台、Port 和盒號，且有近鄰劇本時間。
  const req=cmd.filter(e=>e.tag==='TAKE_OUT_FOUP'&&same(e,c)&&before(e,t,180000)&&(!r||near(e.ts,r.ts,2000)));
  c.request=unique(req);
  const anchor=c.logic?.ev.ts??c.request?.ts;
  if(anchor!=null){
   c.unclamp=unique(cmd.filter(e=>same(e,c)&&isUnclamp(e)&&near(e.ts,anchor,1500)&&e.ts<=t));
   const l=knownLot(c.unclamp); if(l&&(!c.lot||c.lot===l))c.lot=l; else if(l&&c.lot!==l)c.lot='';
  }
  // 只取同一 lot、同一盒與 Port 的近期作業，避免跨批或跨機台借用。
  if(c.lot){
   const related=cmd.filter(e=>same(e,c)&&e.lot===c.lot&&before(e,anchor??t,600000));
   c.jobEnd=related.filter(e=>e.tag==='JOB_STATUS'&&e.data?.JOB_STATUS==='JOB_END').pop()||null;
   c.mvout=related.filter(e=>e.tag==='MVOUT').pop()||null;
   if(c.jobEnd&&c.mvout&&c.jobEnd.ts>c.mvout.ts)c.mvout=null;
   if(c.mvout){
    const aa=atos.filter(({w,r})=>w.eqp===c.eqp&&w.port===c.port&&w.box===c.box&&r?.name==='MVOUT'&&near(r.ts,c.mvout.ts,2000)&&before(w.ev,t,600000)&&field(r.lines[0]?.text,'LOT_?ID','值')===c.lot);
    if(aa.length===1){
     const w=aa[0].w, m=w.atoMessage||'';
     c.ato={...w,ok:/^true$/i.test(w.ret)&&/track\s*out\s*success|出帳成功|過帳成功/i.test(m)&&!/fail|not auto track out|失敗/i.test(m)};
    }
   }
  }
  c.smlCoverage=events.some(e=>e.src==='SML'&&near(e.ts,anchor??t,10000)&&smlEqpOf(e)===c.eqp&&nonempty(c.eqp));
 }
 return cases.sort((a,b)=>a.ev.ts-b.ev.ts);
}
function summary(c){
 if(c.src==='CMD'){const msg=String(c.failReport?.data?.MESSAGE??'').trim();return 'CMD 記錄取貨失敗；'+(msg?'回報訊息：'+msg+'。':'錯誤訊息空白。')+'沒有可唯一配對的 WebService 失敗紀錄，詳細原因待確認。';}
 return '取貨 WebService 回傳 False；'+(c.id===undefined?'未見 TransferJobID 欄位':c.id===''?'TransferJobID 空白':'服務回傳 TransferJobID '+c.id)+'；'+(c.message===undefined?'未見錯誤訊息欄位':c.message===''?'錯誤訊息空白，後端原因待查':'回覆訊息：'+c.message)+(c.latency!=null?'（回覆 '+c.latency+' ms'+(c.timeout&&c.latency<Number(c.timeout)*1000?'，不是設定的 '+c.timeout+' 秒等待逾時':'')+'）':'')+'。';
}
root.CimTakeout={build,summary,port,ws};
})(typeof module==='object'?module.exports:window);
