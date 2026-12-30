// 合成資料：同一次失敗收成一列、Slot Map 被拒的結論、別盒的問題不寫成這批的原因、精簡／完整草稿
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.join(__dirname,'..'),ctx={console,document:{addEventListener(){},querySelector(){return {hidden:false}}},setTimeout,clearTimeout,TextDecoder};
ctx.window=ctx;vm.createContext(ctx);
for(const f of ['data/dictionary.js','js/parsers.js','js/diagnostic.js','js/takeout.js','js/spc.js','js/sorter.js','js/flowcheck.js'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'js/app.js'),'utf8').replace(/\r/g,'').replace('    render();\n  }\n\n  /* ================= 衍生資料','  }\n\n  /* ================= 衍生資料').replace('  init();','  window.test={S,rebuild,viewDiagnostic,viewOverview,viewAnomaly};'),ctx);
const {S,rebuild,viewDiagnostic,viewOverview,viewAnomaly}=ctx.test,eq='E0000001',box='DEMO0001',lot='LOTAAA',D='2026-01-01 ';
const cmd=(t,d)=>D+t+' [INFO] [PROCESS] '+JSON.stringify({CMD:'REPORT_MSG',PORTID:'1',CASSETTEID:box,LOT_ID:lot,...d});
const rep=(t,EVENT,ok,d)=>cmd(t,{EVENT,ACTION_RESULT:ok?'True':'False',MESSAGE:'EQP:'+eq+' OK',...d});
const v=(k,x)=>'名稱: '+k+', 型態: STRING, 值: "'+x+'"',T=(t,lv,tag,s)=>D+t+' ['+lv+'] ['+tag+'] '+s;
const li=(t,tag)=>T(t,'INFO',tag,'元件名稱: "ScenarioStart",\n建立劇本LI變數:\n'+[v('EQP_NAME',eq),v('PORTID','1'),v('CASSETTEID',box),v('LOT_ID',lot)].join('\n'));
const sml=(t,way,sf,tid,body)=>D+t+' [INFO] /* '+D+t.replace(',','.')+' '+way+' */\nX: \''+sf+'\' /* Name=N Dir=1 Header=[00] Rcvd=1 Time=10:00:00 TID='+tid+' */\n   <L [2]\n'+body.join('\n')+'\n   >\n.\n';
const s17=(t,tid)=>sml(t,'Sent','S3F17',tid,["      <U4 [1] 1> /* Name=DATAID, Keyword= */","      <A [18] 'ProceedWithCarrier'> /* Name=CARRIERACTION, Keyword= */","      <A [8] '"+box+"'> /* Name=CARRIERID, Keyword= */","      <U1 [1] 1> /* Name=PTN, Keyword= */"]);
const s18=(t,tid)=>sml(t,'Rcvd','S3F18',tid,["      <U1 [1] 2> /* Name=, Keyword= */","      <U8 [1] 16> /* Name=, Keyword= */","      <A [14] 'Invalid status'> /* Name=, Keyword= */"]);
const SLOT='WaitEvent 20010303 SlotMapTimeOut Please Check EQP Status',REMOTE='(Port1)EQP is not in Online Remote mode';
const mvin=(n,tid,t)=>[li(t[0],'MVIN#'+n),T(t[1],'INFO','MVIN#'+n,'元件名稱: "S3F17_1st", 傳送S3F17 PrimaryOut訊息(TID='+tid+').'),T(t[2],'INFO','MVIN#'+n,'元件名稱: "S3F17_1st", 收到S3F18 SecondaryIn訊息(TID='+tid+').'),
 T(t[3],'INFO','MVIN#'+n,'元件名稱: "S6F11_WaitEvent_41013", 等待 S6F11 & S6F13 事件:\n Monitor CEID: 41013'),T(t[4],'WARN','MVIN#'+n,'元件名稱: "S6F11_WaitEvent_41013", 等待事件發生逾時.'),T(t[5],'INFO','MVIN#'+n,'元件名稱: "LG_Timer", '+SLOT)];
const slotFail=(t1,t2)=>[cmd(t1,{CMD:'RUN_FAIL',EVENT:'EAP_EQP_TRACKIN_CHECK',ACTION_RESULT:'FALSE',MESSAGE:SLOT}),rep(t2,'EAP_EQP_TRACKIN_CHECK',0,{MESSAGE:SLOT})];
const C=[rep('10:00:00,000','EAP_FOUP_INSTALL_EQP',1),rep('10:00:01,000','EAP_GET_LOT_INFO',1),cmd('10:00:02,000',{CMD:'MVIN'}),...slotFail('10:03:03,000','10:03:04,000'),
 cmd('10:20:02,000',{CMD:'MVIN'}),...slotFail('10:23:03,000','10:23:04,000'),
 // 一次失敗，CMD 記兩行
 cmd('10:40:00,000',{CMD:'RUN_FAIL',MESSAGE:REMOTE}),rep('10:40:00,500','EAP_EQP_TRACKIN_CHECK',0,{MESSAGE:REMOTE}),
 // 同一段時間、別盒在別的 Port 查不到批號
 rep('10:41:00,000','EAP_GET_LOT_INFO',0,{CASSETTEID:'DEMO0009',PORTID:'2',LOT_ID:'NA',MESSAGE:'call MES GetLotID fail: No Data'}),rep('10:45:00,000','EAP_FOUP_REMOVE',1)];
const R=[...mvin(1,7,['10:00:02,100','10:00:03,000','10:00:03,100','10:00:03,120','10:03:02,900','10:03:02,950']),...mvin(2,8,['10:20:02,100','10:20:03,000','10:20:03,100','10:20:03,120','10:23:02,900','10:23:02,950'])];
const TK=[li('10:50:00,000','TAKE_OUT_FOUP#5'),T('10:50:01,000','INFO','TAKE_OUT_FOUP#5','元件名稱: "WS_TakeOutFOUP",\n呼叫的服務名稱: X\n呼叫的方法名稱: LoadPortDemandTakeOutFOUP\n'+v('in_EQPName',eq)+'\n執行後回傳: False\n產生PD變數:\n名稱: out_Message, 型態: STRING, 內容: "盒子不存在指定來源,"'),T('10:50:01,100','WARN','TAKE_OUT_FOUP#5','元件名稱: "WS_TakeOutFOUP",\n走失敗路徑')];
const M=[s17('10:00:03,000',7),s18('10:00:03,100',7),s17('10:20:03,000',8),s18('10:20:03,100',8)];
function load(list){S.files.length=0;for(const [n,x] of list){const r=ctx.LogParsers.parseFile(n,Buffer.from(x.join('\n')+'\n'));r.info.path='logs/'+n;S.files.push({...r,on:true});}rebuild();}
load([['CMD_20260101.log.0',C],['Trace_20260101-10.log.0',R],['SML_20260101-10.log.0',M]]);
const L=S.incs.list,anoms=S.ev.filter(e=>e.cat);
// 每筆異常剛好歸到一個原因
assert.equal(new Set(L.flatMap(i=>i.members.map(e=>e.id))).size,anoms.length);assert.equal(L.reduce((n,i)=>n+i.members.length,0),anoms.length);
// Slot Map：兩次收成一列，排最前面，寫得出機台拒絕的內容
const slot=L.filter(i=>i.kind==='slotmap');assert.equal(slot.length,1);assert.equal(L[0],slot[0]);assert.equal(slot[0].cases.length,2);
assert(/機台拒絕進貨 2 次，造成 Slot Map 等待逾時：Invalid status/.test(slot[0].title),slot[0].title);assert(slot[0].lots.includes(lot));
assert(!L.some(i=>i.kind==='other'&&/Slot ?Map/i.test(i.title)),'Slot Map 逾時不再另外列');
assert(slot[0].steps.some(s=>/S3F18 ACK=2/.test(s.html||s.txt||JSON.stringify(s))));
// 一次失敗的兩行算一列，標題寫原因，不是原始欄位
const other=L.filter(i=>i.kind==='other'&&i.members.some(e=>e.text.includes(REMOTE)));assert.equal(other.length,1);assert.equal(other[0].members.length,2);assert(other[0].title.includes(REMOTE));assert(!/CASSETTEID=/.test(other[0].title));
assert(viewOverview().includes('Invalid status'));S.anom.by='cause';S.anom.openInc=slot[0].key;assert(viewAnomaly().includes('S3F18 ACK=2'));
// 結論和草稿
S.diag={key:S.lots.find(x=>x.lot===lot).vkey,compare:false};let html=viewDiagnostic();const b=S.diag.brief;
assert.equal(S.diag.report,b);assert(b.split('\n').length<=7,b);for(const k of ['【異常回報】'+lot,'機台：','狀況：','原因：機台拒絕進貨','影響：','請協助：'])assert(b.includes(k),k);
assert.equal(b.split('Invalid status').length-1,2,'同一段內容不重複列');assert(!b.includes('DEMO0009'),'別盒的問題不寫進這批的草稿');
assert(html.indexOf('<h2>結論</h2>')<html.indexOf('LINE 回報草稿')&&html.indexOf('LINE 回報草稿')<html.indexOf('異常證據與待確認事項'));
// 精簡和完整各自保留修改
S.diag.drafts.set(S.diag.draftKey,'精簡改過');S.diag.mode='full';html=viewDiagnostic();assert(html.includes('【Lot 異常診斷】')&&!html.includes('精簡改過'));assert.equal((S.diag.full.match(/^Slot Map：/gm)||[]).length,1);
S.diag.drafts.set(S.diag.draftKey,'完整改過');S.diag.mode='short';assert(viewDiagnostic().includes('精簡改過</textarea>'));S.diag.mode='full';assert(viewDiagnostic().includes('完整改過</textarea>'));
// 只有 Trace 的失敗：對方回的原因要寫出來
load([['CMD_20260101.log.0',C.slice(0,3)],['Trace_20260101-10.log.0',TK]]);
{const i=S.incs.list.find(i=>/TAKE_OUT_FOUP/.test(i.title));assert(i,S.incs.list.map(i=>i.title).join('|'));if(i.kind==='other'){assert.equal(i.what,'劇本 TAKE_OUT_FOUP 失敗');assert.equal(i.why,'盒子不存在指定來源');}}
// 只有別盒的問題時，不當成這批的原因
load([['CMD_20260101.log.0',[C[0],C[1],C[2],cmd('10:10:00,000',{CMD:'JOB_STATUS',JOB_STATUS:'JOB_START'}),C[C.length-2],C[C.length-1]]]]);
S.diag={key:S.lots.find(x=>x.lot===lot).vkey,compare:false};viewDiagnostic();assert(S.diag.brief.includes('沒有找到這批的異常原因'),S.diag.brief);assert(!/^原因：/m.test(S.diag.brief));
console.log('summary: one row per failure, slot map cause first, other box excluded, short/full drafts passed');
