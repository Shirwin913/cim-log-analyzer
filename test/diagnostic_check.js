const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.join(__dirname,'..');
const ctx={console,window:{},document:{addEventListener(){},querySelector(){return {hidden:false}}},setTimeout,clearTimeout,TextDecoder};
ctx.window=ctx; vm.createContext(ctx);
for(const f of ['data/dictionary.js','js/parsers.js','js/diagnostic.js','js/takeout.js','js/spc.js','js/sorter.js','js/flowcheck.js']) vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);
let code=fs.readFileSync(path.join(root,'js/app.js'),'utf8').replace(/\r/g,'').replace('    render();\n  }\n\n  /* ================= 衍生資料','    /* test: skip DOM */\n  }\n\n  /* ================= 衍生資料').replace('  init();','  window.test={S,rebuild,smlPair,smlReq,scopedSpec,paramIndex,ecTableHtml,viewDiagnostic,viewTakeout};');
vm.runInContext(code,ctx);
const t=ctx.window.test,P=ctx.window.LogParsers;
const dir=process.argv[2];
if(dir){for(const name of fs.readdirSync(dir)){const r=P.parseFile(name,fs.readFileSync(path.join(dir,name)));r.info.path=name;t.S.files.push({...r,on:true});}const start=Date.now();t.rebuild();t.paramIndex();console.log('analysis events',t.S.ev.length,'lots',t.S.lots.length,'elapsed ms',Date.now()-start);assert(t.S.ev.length>0);}
const q={id:1,ts:1,tid:7,src:'SML',file:'a',tag:'S2F13',way:'Sent'}, q2={...q,id:2,ts:2}, r={...q,id:3,ts:3,tag:'S2F14',way:'Rcvd'};
t.S.tidIdx=new Map([[7,[q,q2,r]]]);assert.equal(t.smlPair(q,'S2F14'),undefined);assert.equal(t.smlPair(q2,'S2F14'),r);assert.equal(t.smlReq(r,'S2F13'),q2);console.log('TID reuse regression passed');

if(dir){for(const L of t.S.lots){t.S.diag={key:L.vkey,compare:true};const html=t.viewDiagnostic();assert(html.includes('LINE 回報草稿'));assert(html.includes('自動異常診斷'));
// 要處理的原因不能漏，草稿不能出現內部代碼
for(const i of t.S.incs.list)if(i.sev==='problem'&&i.lots.includes(L.lot)&&(!i.eqp||!L.mach||i.eqp===L.mach)&&i.te>=L.first&&i.ts<=L.last)assert(html.includes('data-key="'+i.key+'"'),L.vkey+' 漏列 '+i.title);
assert(!/：(missing|nocov|notyet|value|path|content)(\n|<)/.test(html));
t.S.diag.drafts.set(t.S.diag.draftKey,'我改的');t.S.diag.compare=false;assert(t.viewDiagnostic().includes('我改的</textarea>'));}console.log('diagnostic rendering passed for',t.S.lots.length,'visits');}
// 認不出機台時：只有一台有這個規格才採用；兩台都有就不判定
t.S.specCache=new Map();t.S.specHistory=new Map([['E1|S2F13|1',[{target:'2',ev:{ts:5}}]]]);t.S.specOwner=new Map([['S2F13|1','E1'],['S2F13|2','']]);
assert.equal(t.scopedSpec('','S2F13','1',9).target,'2');assert.equal(t.scopedSpec('','S2F13','1',1),undefined);assert.equal(t.scopedSpec('','S2F13','2',9),undefined);console.log('spec owner fallback passed');
const D=ctx.CimDiagnosis;const rows=D.inspect({events:[{id:1,ts:1,tag:'REPORT_MSG',cat:'fail',data:{EVENT:'EAP_PRE_RUN_CHECK',MESSAGE:'failure'}}],flow:{steps:[{k:'MVIN',st:'missing'}]}});assert(rows.some(r=>r.level==='已確認紀錄'));assert(rows.some(r=>r.level==='資料不足'));assert(rows.some(r=>r.level==='待確認'));console.log('diagnostic classification passed');
