// V4.4 synthetic regression. No company logs/IDs.
const assert=require('node:assert/strict'),F=require('../js/flowcheck.js').CimFlowCheck;
let id=0;
const EQ='E0000001',OTHER='E0000002';
const E=(ts,tag,lot,box,p,d={},eqp=EQ,file='CMD_A')=>({id:++id,ts,src:'CMD',file,line:id,tag,lot,cassette:box,port:p,eqp,data:d,text:JSON.stringify(d)});
const req=(t,lot,box,eqp=EQ)=>E(t,'PRE_RUN_CHECK',lot,box,null,{},eqp);
const ok=(t,lot,box,eqp=EQ)=>E(t,'PRE_RUN_CHECK_RESULT',lot,box,null,{RESULT:'OK',MESSAGE:'PPC_SUCCESS'},eqp);
const report=(t,lot,box,n,p,success=true,eqp=EQ,file='CMD_A')=>E(t,'REPORT_MSG',lot,box,p,{EVENT:n,ACTION_RESULT:success?'True':'False'},eqp,file);
const trace=(t,text)=>({id:++id,ts:t,src:'TRACE',file:'Trace_A',line:id,text});
const field=(k,v)=>'名稱: '+k+', 型態: STRING, 值: "'+v+'"';
const out=(k,v)=>'名稱: '+k+', 型態: STRING, 內容: "'+v+'"';
const wr=(t,lot,box,n,p,result)=>trace(t,['呼叫的方法名稱: ReportRTDService_RecordDB',field('in_EQPName',EQ),field('in_Schedule',lot),field('in_FoupID',box),field('in_Event',n),field('in_PortID',p),out('ResultString',result?'Record RTD info success.':'Port:P0NA 不存於系統中'),'執行後回傳: '+(result?'True':'False')].join('\n'));
let events=[req(1000,'DEMO-A','BOX-A'),wr(1500,'DEMO-A','BOX-A','EAP_LIMITTABLE_CHECK','P0NA',false),report(1800,'DEMO-A','BOX-A','EAP_PRE_RUN_CHECK',null),ok(1900,'DEMO-A','BOX-A'),wr(2100,'DEMO-A','BOX-A','EAP_PRE_RUN_CHECK','P0NA',true),req(6000,'DEMO-A','BOX-A'),wr(6500,'DEMO-A','BOX-A','EAP_RMSI_COMPARE','P0NA',false),ok(7000,'DEMO-A','BOX-A'),
req(8000,'DEMO-B','BOX-B'),wr(8500,'DEMO-B','BOX-B','EAP_LIMITTABLE_CHECK','P0NA',false),ok(9000,'DEMO-B','BOX-B'),report(12000,null,'BOX-B','EAP_FOUP_INSTALL_EQP','1'),report(13000,'DEMO-B','BOX-B','EAP_GET_LOT_INFO','1'),E(15000,'JOB_STATUS','DEMO-B','BOX-B','1',{JOB_STATUS:'JOB_START'}),
report(16000,'DEMO-A','BOX-A','EAP_FOUP_INSTALL_EQP','2',true,OTHER,'CMD_B')];
const a=F.buildDispatch({events});
const ca=a.find(x=>x.lot==='DEMO-A'),cb=a.find(x=>x.lot==='DEMO-B');
assert.equal(ca.attempts.length,2);assert.equal(ca.p0na.length,2);assert.equal(ca.status,'pending');assert.equal(ca.comparables,1);
assert.equal(cb.status,'loaded');assert.equal(cb.actualPort,'P01');assert(cb.start);assert.equal(cb.p0na.length,1);
assert(F.dispatchSummary(ca).includes('不等同 PPC 失敗'));
const a2=F.buildDispatch({events:[...events,report(18000,'DEMO-A','BOX-A','EAP_FOUP_INSTALL_EQP','2'),req(30000,'DEMO-A','BOX-A'),ok(31000,'DEMO-A','BOX-A')]});
assert.equal(a2.filter(x=>x.lot==='DEMO-A').length,2);
assert.equal(a2.find(x=>x.lot==='DEMO-A'&&x.last===7000).status,'loaded');
assert.equal(a2.find(x=>x.lot==='DEMO-A'&&x.last===31000).status,'pending');
const fail=E(5000,'PRE_RUN_CHECK_RESULT','DEMO-X','BOX-X',null,{RESULT:'FAIL'});
const after=F.buildDispatch({events:[req(1000,'DEMO-X','BOX-X'),fail,report(6000,'DEMO-X','BOX-X','EAP_FOUP_INSTALL_EQP','1')]});
assert.equal(after[0].status,'fail');assert(!after[0].install);
const plain=(ts,tag,text,way,tid,file='SML_A')=>({id:++id,ts,src:'SML',file,line:id,tag,way,tid,text});
const tr=(ts,component,text)=>({...trace(ts,text),component,tag:'MVIN'});
const li=tr(99000,'ScenarioStart',['建立劇本LI變數',field('EQP_NAME',EQ),field('LOT_ID','DEMO-A'),field('CASSETTEID','BOX-A'),field('PORTID','1')].join('\n'));
const tx=tr(100000,'S3F17_1st','傳送S3F17 PrimaryOut訊息(TID=7)');
const rx=tr(100100,'S3F17_1st','收到S3F18 SecondaryIn訊息(TID=7)');
const wait=tr(100120,'S6F11_WaitEvent_41013','等待 S6F11 & S6F13 事件:\n Monitor CEID: 41013');
const timeout=tr(280120,'S6F11_WaitEvent_41013','等待事件發生逾時.');
const msg=tr(280121,'LG_Timer','WaitEvent 20010303 SlotMapTimeOut Please Check EQP Status');
const cmdfail=E(280200,'RUN_FAIL','DEMO-A','BOX-A','1',{EVENT:'EAP_EQP_TRACKIN_CHECK',ACTION_RESULT:'FALSE',MESSAGE:'WaitEvent 20010303 SlotMapTimeOut'});
const cmdreport=report(281000,'DEMO-A','BOX-A','EAP_EQP_TRACKIN_CHECK','1',false);cmdreport.data.MESSAGE='SlotMapTimeOut';
const q=plain(100000,'S3F17',"<U4 [1] 1> /* Name=DATAID, Keyword= */\n<A [18] 'ProceedWithCarrier'> /* Name=CARRIERACTION, Keyword= */\n<A [5] 'BOX-A'> /* Name=CARRIERID, Keyword= */\n<U1 [1] 1> /* Name=PTN, Keyword= */",'Sent',7);
const res=plain(100100,'S3F18',"<U1 [1] 2>\n<U8 [1] 16>\n<A [14] 'Invalid status'>",'Rcvd',7);
const r={name:'MVIN',lines:[li,tx,rx,wait,timeout,msg],secs:[{out:true,sf:'S3F17',tid:7,ts:tx.ts,comp:tx.component,ev:tx},{out:false,sf:'S3F18',tid:7,ts:rx.ts,comp:rx.component,ev:rx}]};
const files=['Trace_A','CMD_A','SML_A'].map(name=>({info:{name,path:'MachineA/'+name}}));
const base=[li,tx,rx,wait,timeout,msg,cmdfail,cmdreport,q,res];
const run=(events,runs=[r],filesArg=files)=>F.buildSlotMap({events,runs,files:filesArg});
let c=run(base)[0];assert.equal(c.kind,'rejected');assert(c.smlOwnerConfirmed);assert.equal(c.ackCode,2);assert.equal(c.code,16);assert.equal(c.ceid,'41013');assert.equal(c.duration,180000);assert.equal(c.reports.length,2);
assert.equal(run(base.filter(x=>x!==q&&x!==res))[0].kind,'wait');
assert.equal(run([cmdfail,cmdreport],[]).length,1);
assert.equal(run([cmdfail,cmdreport],[])[0].kind,'cmd');
const okAck={...res,text:'<U1 [1] 0>'};
assert.equal(run(base.map(e=>e===res?okAck:e))[0].kind,'ack-ok');
const wrongBox={...q,text:q.text.replace('BOX-A','BOX-B')};
assert.equal(run(base.map(e=>e===q?wrongBox:e))[0].kind,'wait');
const wrongPort={...q,text:q.text.replace('PTN,','PTN,').replace('<U1 [1] 1>','<U1 [1] 2>')};
assert.equal(run(base.map(e=>e===q?wrongPort:e))[0].kind,'wait');
const dupQ={...q,file:'SML_B'},dupR={...res,file:'SML_B'};
assert.equal(run([...base,dupQ,dupR])[0].kind,'wait');
assert(run([...base,dupQ,dupR])[0].ambiguous);
const foreign=E(50000,'SET_PORT_INFO',null,null,'1',{},OTHER,'CMD_B');
const ff=[...files.filter(x=>x.info.name!=='SML_A'),{info:{name:'SML_A',path:'MachineB/SML_A'}},{info:{name:'CMD_B',path:'MachineB/CMD_B'}}];
assert.equal(run([...base,foreign],[r],ff)[0].kind,'wait');
assert.equal(run(base.filter(e=>e!==msg&&e!==cmdfail&&e!==cmdreport),[{...r,lines:[li,tx,rx,wait,timeout]}]).filter(x=>x.wait).length,0,'unrelated WaitEvent cannot be called SlotMap');
// S3F18 代碼
for(const [n,k] of [[1,'rejected'],[3,'rejected'],[4,'ack-ok'],[5,'rejected'],[6,'ack-nonzero']])assert.equal(run(base.map(e=>e===res?{...res,text:res.text.replace('<U1 [1] 2>','<U1 [1] '+n+'>')}:e))[0].kind,k,'CAACK '+n);
// 只有一筆案例，不因補列拒絕而重複
assert.equal(run(base).length,1);
// 已拒絕、log 在逾時前結束
{const pre=report(90000,'DEMO-A','BOX-A','EAP_GET_LOT_INFO','1'),x=run([li,tx,rx,wait,pre,q,res],[{...r,lines:[li,tx,rx,wait]}]);assert.equal(x.length,1);assert(x[0].noWait);assert.equal(x[0].lot,'DEMO-A');assert.equal(x[0].eqp,EQ);assert(F.slotSummary(x[0]).includes('沒有找到 Slot Map 等待逾時'));}
assert.equal(run([li,q,okAck],[]).length,0,'accepted reply is not a case');
// 只有 CMD 和 SML：拒絕補到同一筆
{const x=run([cmdfail,cmdreport,q,res],[]);assert.equal(x.length,1);assert.equal(x[0].kind,'cmd');assert.equal(x[0].ackCode,2);}
// 重疊的兩次 PPC 依序配對；沒帶 Recipe 的結果不拆成兩筆
{const rq=(t)=>{const e=req(t,'DEMO-O','BOX-O');e.recipe='R1';return e},a1=rq(1000),a2=rq(10000),x=F.buildDispatch({events:[a1,a2,report(12000,'DEMO-O','BOX-O','EAP_PRE_RUN_CHECK',null),report(22000,'DEMO-O','BOX-O','EAP_PRE_RUN_CHECK',null)]});
assert.equal(x.length,1);assert.deepEqual(x[0].attempts.map(a=>a.request),[a1,a2]);
// 第一次請求沒有結果時，結果屬於較晚的請求
const b=F.buildDispatch({events:[a1,a2,report(12000,'DEMO-O','BOX-O','EAP_PRE_RUN_CHECK',null)]});assert.equal(b[0].attempts[0].request,a2);}
// 重做後上機；失敗原因；機台由主程式補上
{const x=F.buildDispatch({events:[req(1000,'DEMO-R','BOX-R'),ok(2000,'DEMO-R','BOX-R'),req(3000000,'DEMO-R','BOX-R'),ok(3001000,'DEMO-R','BOX-R'),report(3060000,'DEMO-R','BOX-R','EAP_FOUP_INSTALL_EQP','1')]});
assert.deepEqual(x.map(c=>c.status),['loaded','retried']);assert(F.dispatchSummary(x[1]).includes('不必再查派工'));
const f=E(5000,'PRE_RUN_CHECK_RESULT','DEMO-F','BOX-F',null,{RESULT:'FAIL',MESSAGE:'項目比對失敗!_系統設定值_(_2_)_機台實際值_(_1_)'},null);
assert.equal(F.buildDispatch({events:[f]})[0].eqp,'');const y=F.buildDispatch({events:[f],eqpOf:()=>EQ})[0];assert.equal(y.eqp,EQ);assert(F.dispatchSummary(y).includes('系統設定值 (2) 機台實際值 (1)'));}
console.log('V4.4: PPC report/result dedup, retry, common P0NA, cross-EQP, real port, new cycle; Slot Map rejection, ACK 0, missing logs, duplicate TID, wrong box/Port/EQP, unrelated wait, CAACK codes, reject without timeout, overlapping PPC, retry, fail reason passed');
