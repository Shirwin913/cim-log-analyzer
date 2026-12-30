// 合成資料：搬運指令不重複、搬出對到正確批號、SPC 403 原因、SELECT 等級
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.join(__dirname,'..'),ctx={console,document:{addEventListener(){},querySelector(){return {hidden:false}}},setTimeout,clearTimeout,TextDecoder};
ctx.window=ctx;vm.createContext(ctx);
for(const f of ['data/dictionary.js','js/parsers.js','js/diagnostic.js','js/takeout.js','js/spc.js','js/sorter.js','js/flowcheck.js'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'js/app.js'),'utf8').replace(/\r/g,'').replace('    render();\n  }\n\n  /* ================= 衍生資料','  }\n\n  /* ================= 衍生資料').replace('  init();','  window.test={S,rebuild,viewSpc,viewTakeout,viewDiagnostic};'),ctx);
const {S,rebuild,viewSpc,viewDiagnostic}=ctx.test,eq='E0000001',box='DEMO0001';
const cmd=(t,d)=>'2026-01-01 '+t+' [INFO] [PROCESS] '+JSON.stringify({CMD:'REPORT_MSG',PORTID:'1',CASSETTEID:box,LOT_ID:'NA',...d});
const rep=(t,EVENT,ok,d)=>cmd(t,{EVENT,ACTION_RESULT:ok?'True':'False',MESSAGE:'EQP:'+eq+' OK',...d});
const sel='EQP:'+eq+', RTD Mode不是AUTO, 無法自動派工, Conn_Status:ONLINE_REMOTE | Port_Status:IDLE | Access_Mode:AUTO | RTD_Mode:SELECT';
const C=[rep('10:00:00,000','EAP_FOUP_INSTALL_EQP',1),rep('10:00:01,000','EAP_GET_LOT_INFO',1,{LOT_ID:'LOTAAA'}),cmd('10:00:02,000',{CMD:'SPC_Data_Upload',LOT_ID:'LOTAAA'}),
 rep('10:20:00,000','EAP_EQP_UN_CLAMP',1,{LOT_ID:'LOTAAA'}),rep('10:20:02,000','EAP_TAKEOUT_FOUP',0,{MESSAGE:'EQP:'+eq+' Port:P01 Access Mode不是AUTO'}),
 rep('10:21:00,000','EAP_GET_LOT_INFO',1,{LOT_ID:'LOTBBB'}),rep('10:30:00,000','EAP_GET_LOT_INFO',1,{LOT_ID:'LOTBBB'}),rep('10:40:00,500','EAP_DEMAND_PROD',0,{CASSETTEID:'NA',MESSAGE:sel})];
const v=(k,x)=>'名稱: '+k+', 型態: STRING, 值: "'+x+'"',T=(t,lv,tag,s)=>'2026-01-01 '+t+' ['+lv+'] ['+tag+'] '+s;
const R=[T('10:00:02,010','INFO','SPC_Data_Upload#1','建立劇本LI變數:\n'+[v('EQP_NAME',eq),v('PORTID','1'),v('CASSETTEID',box),v('LOT_ID','LOTAAA')].join('\n')),
 T('10:00:02,300','ERROR','SPC_Data_Upload#1','{"Result":false,"Reason":"HTTP 狀態 403 : Forbidden。AutoSPCService.GetDCOPbyLotCurrentStep(String in_Schedule, Int32 timeout)"}'),
 T('10:00:02,310','INFO','SPC_Data_Upload#1','呼叫的服務名稱: AutoSPCService\n呼叫的方法名稱: GetDCOPbyLotCurrentStep\n執行後回傳: False'),
 T('10:00:02,350','ERROR','SPC_Data_Upload#1','PD[WebService1§out_Message] 無法取得對應的PD變數.'),
 T('10:40:00,000','INFO','DEMAND_PROD#2','建立劇本LI變數:'),
 T('10:40:00,100','INFO','DEMAND_PROD#2','元件名稱: "WS_DemandProd",\n呼叫的服務名稱: X\n呼叫的方法名稱: LoadPortDemandProd\n'+v('in_EQPName',eq)+'\n'+v('in_PortID','P01')+'\n執行後回傳: False\n產生PD變數:\n名稱: out_Message, 型態: STRING, 內容: "'+sel+'"')];
for(const [n,x] of [['CMD_20260101.log.0',C],['Trace_20260101-10.log.0',R]]){const r=ctx.LogParsers.parseFile(n,Buffer.from(x.join('\n')+'\n'));r.info.path='logs/'+n;S.files.push({...r,on:true});}
rebuild();
const ins=S.jobs.filter(j=>j.kind==='in'),outs=S.jobs.filter(j=>j.kind==='out');
assert.equal(ins.length,1,'要貨失敗在 Trace 和 CMD 只能算一筆');assert.equal(ins[0].src,'TRACE');
assert.equal(outs.length,1);assert.equal(outs[0].foup,box);assert.equal(outs[0].lot,'LOTAAA','搬出要對到剛做完的那批，不是下一批');
const d=S.incs.list.filter(i=>i.kind==='dcop');assert.equal(d.length,1);assert(d[0].title.includes('403'));assert(d[0].lots.includes('LOTAAA'));
assert(S.ev.some(e=>e._runFail&&/403/.test(e.title)));
assert.equal(S.incs.list.find(i=>i.kind==='rtd').sev,'normal');
assert(S.ev.filter(e=>e.cat).every(e=>S.incs.of.has(e.id)));
assert.equal(viewSpc().split('SPC 查詢失敗</').length-1,1);
S.diag={key:S.lots.find(L=>L.lot==='LOTAAA').vkey,compare:false};viewDiagnostic();assert.equal((S.diag.full.match(/^SPC：/gm)||[]).length,1);
console.log('jobs: no duplicates, takeout lot, DCOP cause, SELECT severity passed');
