const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.join(__dirname,'..');
const ctx={console,window:{},document:{addEventListener(){},querySelector(){return {hidden:false}}},setTimeout,clearTimeout,TextDecoder};
ctx.window=ctx; vm.createContext(ctx);
for(const f of ['data/dictionary.js','js/parsers.js','js/takeout.js','js/spc.js','js/sorter.js','js/flowcheck.js']) vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);
let code=fs.readFileSync(path.join(root,'js/app.js'),'utf8').replace(/\r/g,'').replace('    render();\n  }\n\n  /* ================= 衍生資料','    /* test: skip DOM */\n  }\n\n  /* ================= 衍生資料').replace('  init();','  window.test={S,rebuild,smlPair,smlReq,scopedSpec,paramIndex,ecTableHtml};');
vm.runInContext(code,ctx);
const t=ctx.window.test,P=ctx.window.LogParsers;
const dir=process.argv[2];
if(dir){for(const name of fs.readdirSync(dir)){const r=P.parseFile(name,fs.readFileSync(path.join(dir,name)));r.info.path=name;t.S.files.push({...r,on:true});}const start=Date.now();t.rebuild();t.paramIndex();console.log('analysis events',t.S.ev.length,'lots',t.S.lots.length,'elapsed ms',Date.now()-start);assert(t.S.ev.length>0);}
const q={id:1,ts:1,tid:7,src:'SML',file:'a',tag:'S2F13',way:'Sent'}, q2={...q,id:2,ts:2}, r={...q,id:3,ts:3,tag:'S2F14',way:'Rcvd'};
t.S.tidIdx=new Map([[7,[q,q2,r]]]);assert.equal(t.smlPair(q,'S2F14'),undefined);assert.equal(t.smlPair(q2,'S2F14'),r);assert.equal(t.smlReq(r,'S2F13'),q2);console.log('TID reuse regression passed');
