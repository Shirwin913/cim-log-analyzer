// End-to-end parser -> refreshActive -> rendered HTML (Node VM). Synthetic only.
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.join(__dirname,'..');
const ctx={console,window:{},document:{addEventListener(){},querySelector(){return {hidden:false}}},setTimeout,clearTimeout,TextDecoder};
ctx.window=ctx;vm.createContext(ctx);
for(const f of ['data/dictionary.js','js/parsers.js','js/diagnostic.js','js/takeout.js','js/spc.js','js/sorter.js','js/flowcheck.js']) vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);
let code=fs.readFileSync(path.join(root,'js/app.js'),'utf8').replace(/\r/g,'').replace('    render();\n  }\n\n  /* ================= 衍生資料','    /* test: skip DOM */\n  }\n\n  /* ================= 衍生資料').replace('  init();','  window.test={S,rebuild,viewSorter,viewDiagnostic,viewSpc,viewTakeout};');
vm.runInContext(code,ctx);
const t=ctx.test,P=ctx.LogParsers;
const C='EAP_FOUP_INSTALL_EQP_CHECK',I='EAP_FOUP_INSTALL_EQP',M='EAP_SLOTMAP_COMPARE';
function line(sec,event,p,box,extra={}){
 const d={CMD:'REPORT_MSG',EQP_NAME:'E0000001',EVENT:event,ACTION_RESULT:'True',MESSAGE:event+'_SUCCESS',PORTID:p,...(box?{CASSETTEID:box,LOT_ID:'DEMO-LOT'}:{}),...extra};
 return '2026-12-26 08:00:'+String(sec).padStart(2,'0')+',000 [INFO] [PROCESS] '+JSON.stringify(d);
}
const lines=[line(1,C,3,null,{MACH_ID:'B8_SORT_01'}),line(2,I,3,'DEMO0001'),line(3,C,2),line(4,I,2,'DEMO0002'),line(5,M,3,'DEMO0001'),line(6,M,2,'DEMO0002'),line(7,C,1),line(8,I,1,'DEMO0003'),line(9,M,1,'DEMO0003'),line(10,C,4),line(11,I,4,'DEMO0004')];
for(const [name,text] of [['CMD_sort.log',lines.join('\n')],['CMD_other.log',line(12,C,3,null,{EQP_NAME:'E0000002',MACH_ID:'B8_DEVP_01'})]]){
 const r=P.parseFile(name,Buffer.from(text));r.info.path=name;t.S.files.push({...r,on:true});
}
t.rebuild();
assert.equal(t.S.sorterGroups.length,1);
assert.equal(t.S.sorterCases.length,4);
assert.deepEqual(Array.from(t.S.sorterCases,a=>a.status),['pending','review','ok','ok']);
let html=t.viewSorter();assert(html.includes('共 4 筆上貨｜疑似異常 1 筆｜待確認 1 筆｜Log 順序符合 2 筆'));
assert(html.includes('FOSB 換 FOUP（6360）'));assert(html.includes('DEMO0002'));
t.S.sorterView.status='review';t.S.sorterView.q='DEMO0002';html=t.viewSorter();
assert(html.includes('疑似順序異常'));assert(!html.includes('DEMO0004'));
for(const m of html.matchAll(/data-act="ctx" data-id="(\d+)"/g))assert(t.S.all.find(e=>e.id===+m[1]));
t.S.diag={key:t.S.lots.find(l=>l.lot==='DEMO-LOT').vkey,compare:false};
html=t.viewDiagnostic();assert(t.S.diag.full.includes('Sorter：'));assert(html.includes('疑似上貨順序異常'));assert(t.S.diag.brief.includes('上貨順序疑似異常'));
assert(t.viewSpc().includes('SPC 異常查證'));assert(t.viewTakeout().includes('取貨異常查證'));
// 空盒先放：卡片列出之後才放的產品盒，產品批號的診斷也看得到
{const r=P.parseFile('CMD_rev.log',Buffer.from([line(1,C,2,null,{MACH_ID:'B8_SORT_01'}),line(2,I,2,'DEMO0008',{LOT_ID:'NA'}),line(30,C,1),line(31,I,1,'DEMO0009'),line(32,M,1,'DEMO0009')].join('\n')));r.info.path='CMD_rev.log';
const keep=t.S.files.slice();t.S.files.length=0;t.S.files.push({...r,on:true});t.S.sorterView.status='';t.S.sorterView.q='';t.rebuild();const h=t.viewSorter();assert(h.includes('空 FOUP 比產品盒先放'));assert(h.includes('之後才放的 P01 產品 FOUP / DEMO0009'));assert(h.includes('Auto：由系統派工'));
t.S.diag={key:t.S.lots.find(l=>l.lot==='DEMO-LOT').vkey,compare:false};t.viewDiagnostic();assert(t.S.diag.brief.includes('空 FOUP 比產品盒先放'),t.S.diag.brief);
t.S.files.length=0;t.S.files.push(...keep);t.rebuild();}
t.S.files[0].on=false;t.rebuild();assert.equal(t.S.sorterCases.length,0);assert(!t.viewSorter().includes('data-act="ctx"'));
console.log('Sorter integration: parser + active file filter + UI cards + raw IDs + Lot/LINE diagnosis + preserved tabs passed.');
