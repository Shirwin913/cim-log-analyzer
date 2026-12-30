// 合成資料：MES 片號清單完整／被截斷時的逐片比對
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.join(__dirname,'..'),ctx={console,document:{addEventListener(){},querySelector(){return {hidden:false}}},setTimeout,clearTimeout,TextDecoder};
ctx.window=ctx;vm.createContext(ctx);
for(const f of ['data/dictionary.js','js/parsers.js','js/diagnostic.js','js/takeout.js','js/spc.js','js/sorter.js','js/flowcheck.js'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'js/app.js'),'utf8').replace(/\r/g,'').replace('    render();\n  }\n\n  /* ================= 衍生資料','  }\n\n  /* ================= 衍生資料').replace('  init();','  window.test={S,rebuild,waferDetail};'),ctx);
const {S,rebuild,waferDetail}=ctx.test,ids=Array.from({length:12},(_,i)=>'GB6000'+String(i+10)+'PEA'+(i%10));
// Trace 只記前 80 個字，超過就接「 ......」
const log=list=>{const s=list.join('|');return s.length>80?s.slice(0,80)+' ......':s};
function view(list,want){
 const r=ctx.LogParsers.parseFile('Trace_20260101-10.log.0',Buffer.from('2026-01-01 10:00:00,000 [INFO] [MVIN#1] 元件名稱: "WS_GetLotInfo",\n執行後回傳: True\n產生PD變數:\n名稱: out_WaferIDList, 型態: STRING, 內容: "'+log(list)+'"\n'));
 S.files.length=0;S.files.push({...r,on:true});rebuild();const ts=r.events[0].ts;
 const h=waferDetail({lot:'LOTAAA',first:ts-1000,last:ts+60000,jobStart:ts+30000},{second:{content:[[],...want.map(x=>['LOTAAA',x])],slotMap:['1',...want.map(()=>'3')]}});
 const rows=h.split('<tr>').slice(2);return {h,ok:rows.filter(x=>x.includes('</b>一致')).length,bad:rows.filter(x=>x.includes('</b>不在 MES 清單')).length,unk:rows.filter(x=>x.includes('無法比對')).length};
}
// 清單完整：照舊
let v=view(ids.slice(0,5),ids.slice(0,5));assert.deepEqual([v.ok,v.bad,v.unk],[5,0,0]);assert(v.h.includes('全部一致'));
v=view(ids.slice(0,5),[...ids.slice(0,4),'GB699999PEZ9']);assert.deepEqual([v.ok,v.bad,v.unk],[4,1,0]);assert(v.h.includes('1 片有問題')&&v.h.includes(' open>'));
// 截斷在兩片中間，最後一片完整：剛好 80 個字
assert.equal(['NA',...ids].join('|').slice(0,80).split('|').pop(),ids[5]);
v=view(['NA',...ids],ids);assert.deepEqual([v.ok,v.bad,v.unk],[6,0,6]);assert(v.h.includes('6 片一致，6 片無法比對')&&!v.h.includes('有問題')&&!v.h.includes('請核對'));assert(v.h.includes('log 只記到這裡'));
// 截斷在片號中間：剩一半的不算在清單裡，也不算不符
v=view(ids,ids);assert.deepEqual([v.ok,v.bad,v.unk],[6,0,6]);assert(!v.h.includes('請核對'));
// 截斷的清單裡看得到、EAP 卻沒指定的片號要提醒
v=view(['NA',...ids],[ids[0],'GB699999PEZ9',...ids.slice(2)]);assert.equal(v.bad,0);assert(v.h.includes('MES 清單裡的 '+ids[1]+' 沒有出現在 EAP 指定的片號裡'));
// 沒有清單：不寫「全部一致」
v=view(['ZZ000000'],ids);assert.deepEqual([v.ok,v.bad],[0,0]);assert(v.h.includes('沒有可比對的資料')&&!v.h.includes('全部一致'));
console.log('wafer list: complete, mismatch, truncated between/inside IDs, missing list passed');
