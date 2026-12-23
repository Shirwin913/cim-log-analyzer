// Synthetic regression (no production data). Optional actual-log directory is read, never packaged.
const assert=require('assert'),D=require('../js/takeout.js').CimTakeout;
const now=Date.parse('2026-01-01T10:22:57.706'), day='2026-01-01';
const mk=(id,ts,src,extra)=>({id,ts,src,file:src+'-a',line:id, ...extra});
const eq='E0000001',box='TEST0001',lot='LOT-TEST';
const t=mk(10,now,'TRACE',{component:'WS_TakeOutFOUP', text:`呼叫的服務名稱: ExampleService
呼叫的方法名稱: LoadPortDemandTakeOutFOUP
Timeout設定: 60 秒
名稱: in_EQPName, 型態: STRING, 值: "${eq}"
名稱: in_PortID, 型態: STRING, 值: "P01"
名稱: in_FoupID, 型態: STRING, 值: "${box}"
Call WebService MQTT拋送時間 :${day} 10:22:57,676 , 收到的回覆時間 : ${day} 10:22:57,704 , Topic : /example
產生PD變數:
名稱: out_TransferJobID, 型態: STRING, 內容: ""
名稱: out_Message, 型態: STRING, 內容: ""
執行後回傳: False`});
const cmd=(id,ts,port,tag,data,eqp=eq)=>mk(id,ts,'CMD',{tag,eqp,cassette:box,port,lot:data.lot||'',data});
const request=cmd(1,now-10400,'1','TAKE_OUT_FOUP',{});
const unclamp=cmd(2,now-10450,'1','REPORT_MSG',{EVENT:'EAP_EQP_UN_CLAMP',ACTION_RESULT:'TRUE',lot});
const fail=cmd(11,now+110,'1','REPORT_MSG',{EVENT:'EAP_TAKEOUT_FOUP',ACTION_RESULT:'False'});
const wrong=cmd(3,now-10400,'2','REPORT_MSG',{EVENT:'EAP_EQP_UN_CLAMP',ACTION_RESULT:'TRUE',lot:'WRONG'});
const prim=mk(4,now-10500,'TRACE',{tagRaw:'PrimaryIn',tid:99,text:'S6F11 (TID:99) 開始執行處理程序'});
const logic=mk(5,now-10499,'TRACE',{tagRaw:'PrimaryIn',text:'CEID:555 對應的邏輯元件:"LG_Unclamp1_555"'});
const sml=mk(6,now-10501,'SML',{tag:'S6F11',way:'Rcvd',ceid:'555',tid:99,leaves:[{type:'A',value:box}]});
const dupSml={...sml,id:7,file:'SML-b'};
const r={name:'TAKE_OUT_FOUP',ts:now-10400,lines:[t],prim:{sf:'S6F11',tid:99,ceid:'555',logic:'LG_Unclamp1_555',ts:prim.ts,ev:prim}};
let c=D.build({events:[request,unclamp,wrong,prim,logic,sml,dupSml,t,fail],runs:[r],eqpOf:e=>e.eqp,smlEqpOf:e=>e.file==='SML-b'?'E0000002':eq});
assert.equal(c.length,1);assert.equal(c[0].latency,28);assert.equal(c[0].id,'');assert.equal(c[0].message,'');assert.equal(c[0].lot,lot);assert.equal(c[0].sml.id,6);assert.equal(c[0].unclamp.id,2);assert.equal(c[0].failReport.id,11);assert(D.summary(c[0]).includes('28 ms'));
c=D.build({events:[request,unclamp,fail],runs:[],eqpOf:e=>e.eqp,smlEqpOf:()=>''});assert.equal(c.length,1);assert.equal(c[0].src,'CMD');assert.equal(c[0].lot,lot);assert(!D.summary(c[0]).includes('回傳 False'));
c=D.build({events:[t],runs:[],eqpOf:()=>'',smlEqpOf:()=>''});assert.equal(c.length,1);assert.equal(c[0].lot,'');assert(!c[0].sml);
const wrongEq=cmd(13,now-10400,'1','REPORT_MSG',{EVENT:'EAP_EQP_UN_CLAMP',ACTION_RESULT:'TRUE',lot:'WRONG'},'E0000002');
c=D.build({events:[wrongEq,t,fail,request],runs:[r],eqpOf:e=>e.eqp,smlEqpOf:()=>''});assert.equal(c[0].lot,'');assert.equal(c[0].unclamp,null);
// 元件名稱沒有 UNCLAMP（例如 LG_4009）也要對得到 SML；被截斷的訊息要補完整
const logic2=mk(5,now-10499,'TRACE',{tagRaw:'PrimaryIn',text:'CEID:555 對應的邏輯元件:"LG_555"'}), cut={...t,text:t.text.replace('out_Message, 型態: STRING, 內容: ""','out_Message, 型態: STRING, 內容: "Reject, Carrier does not ......"')};
const tail=mk(12,now+5,'TRACE',{text:'設定 TV[MSG_TO_REPORT] = "Reject, Carrier does not exist here,"'});
c=D.build({events:[request,unclamp,prim,logic2,sml,cut,tail,fail],runs:[{...r,lines:[cut,tail],prim:{...r.prim,logic:'LG_555'}}],eqpOf:e=>e.eqp,smlEqpOf:()=>eq});
assert.equal(c[0].sml.id,6);assert.equal(c[0].unclamp.id,2);assert.equal(c[0].message,'Reject, Carrier does not exist here');
const P=require('../js/parsers.js');assert.equal(P.parseCMD('2026-01-01 10:00:00,001 [INFO] [PROCESS] {"CMD":"REPORT_MSG","ACTION_RESULT":false}','CMD')[0].cat,'fail');
console.log('takeout: explicit empty outputs, 28 ms, exact machine/port/box, CMD-only and missing-data regression passed');
