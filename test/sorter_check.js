// Synthetic fixtures using observed EAP REPORT_MSG field conventions. No production log content.
const assert=require('assert'),D=require('../js/sorter.js').CimSorter,P=require('../js/parsers.js');
const mk=(i,kind,port,box='',result='True',more={})=>({id:i,ts:100000+i*1000,src:'CMD',file:'CMD_demo.log',tag:'REPORT_MSG',port:String(port),cassette:box,lot:box?'DEMOLOT':'',data:{EVENT:kind,ACTION_RESULT:result},...more});
const CHECK='EAP_FOUP_INSTALL_EQP_CHECK',INSTALL='EAP_FOUP_INSTALL_EQP',MAP='EAP_SLOTMAP_COMPARE',REMOVE='EAP_FOUP_REMOVE';
const check=(i,p)=>mk(i,CHECK,p),install=(i,p,b)=>mk(i,INSTALL,p,b),map=(i,p,b,r)=>mk(i,MAP,p,b,r);
const build=events=>D.build({events});
let a=build([check(1,3),install(2,3,'A'),map(3,3,'A'),check(4,2),install(5,2,'B'),map(6,2,'B'),check(7,4),install(8,4,'C'),map(9,4,'C'),check(10,1)]);
assert.deepEqual(a.map(x=>x.status),['pending','ok','ok','ok']);
assert.deepEqual(a.map(x=>x.role),['FOSB','空 FOUP','FOSB','產品 FOUP']);assert.equal(a[1].prev.box,'A');
a=build([check(1,1),install(2,1,'A'),check(3,2),map(4,1,'A')]);assert.equal(a[1].status,'review');assert.equal(a[1].mapAfter.ev.id,4);
a=build([check(1,3),map(2,3,'A','False'),check(3,4)]);assert.equal(a[1].status,'review');assert.equal(a[1].mapBefore.state,'fail');
a=build([check(1,3),install(2,3,'A'),map(3,3,'WRONG'),check(4,2)]);assert.equal(a[1].status,'pending');
a=build([map(1,1,'A'),check(2,1),install(3,1,'A'),check(4,2)]);assert.equal(a[1].status,'pending'); // orphan map
a=build([check(1,3),map(2,3,'A'),map(3,3,'A','False'),check(4,2)]);assert.equal(a[1].status,'review'); // retry invalidates previous success
a=build([check(1,3),mk(2,REMOVE,3,'A'),check(3,2)]);assert.equal(a[1].status,'pending'); // aborted/missing map
a=build([check(1,3),check(2,3),map(3,3,'A'),check(5,2)]);assert.equal(a.length,2); // duplicated check
a=build([check(1,3),check(5,3)]);assert.equal(a[1].status,'pending'); // ambiguous same-port retry
a=build([mk(1,CHECK,1,'','False'),check(2,2)]);assert.equal(a.length,1);
a=build([check(1,3),map(2,3,'A'),install(3,2,'B')]);assert(a[1].reason.includes('較晚'));
// P2 空盒要對到機台上的產品盒／FOSB
const st=x=>x.map(y=>y.port+':'+y.status).join(' ');
a=build([check(1,2),install(2,2,'E'),map(3,2,'E'),check(20,1),install(21,1,'A'),map(22,1,'A')]);assert.equal(st(a),'P02:review P01:pending');assert(a[0].reversed&&a[0].later===a[1]&&a[0].reason.includes('空 FOUP 比產品盒先放')&&a[0].reason.includes('請補前面的 Log')); // 空盒先放
const cycle=[check(1,1),install(2,1,'A'),map(3,1,'A'),check(4,2),install(5,2,'E'),map(6,2,'E'),mk(7,REMOVE,1,'A'),mk(8,REMOVE,2,'E'),check(9,2),install(10,2,'F')];
a=build(cycle);assert.equal(st(a),'P01:pending P02:ok P02:pending');assert(a[2].reason.includes('找不到對應的產品')); // 產品已移走，又放空盒
a=build([...cycle,map(11,2,'F'),check(12,3)]);assert.equal(st(a),'P01:pending P02:ok P02:review P03:pending');assert(!a[2].reason.includes('請補前面的 Log'));
a=build([...cycle.slice(0,6),mk(8,REMOVE,2,'E'),check(9,2),install(10,2,'F')]);assert.equal(st(a),'P01:pending P02:ok P02:ok');assert.equal(a[2].source.box,'A');assert(D.summary(a[2]).startsWith('P01 → P02')); // 產品還在，換第二個空盒
a=build([check(1,2),install(2,2,'E'),mk(5,REMOVE,1,'A'),check(20,1)]);assert.equal(a[0].status,'pending');assert(a[0].reason.includes('Log 開始前就有盒子')); // 產品在 log 開始前就放了
a=build([map(1,1,'A'),check(2,2)]);assert.equal(a[0].status,'pending');assert(a[0].reason.includes('Log 開始前就有盒子'));
a=build([mk(1,REMOVE,1,'A'),check(2,2),map(3,2,'E'),check(20,1)]);assert.equal(a[0].status,'review'); // 開頭那盒早就移走
a=build([install(1,2,'E'),install(5,1,'A')]);assert.equal(a[0].status,'pending');assert(a[0].reason.includes('無法確認誰先放')); // 只有較晚的回報
a=build([check(1,2),install(2,2,'E'),mk(3,REMOVE,2,'E'),check(20,1)]);assert.equal(a[0].status,'pending'); // 空盒先移走了
a=build([check(1,3),install(2,3,'S'),check(4,4),install(5,4,'T'),map(6,4,'T'),check(7,2)]);assert.equal(a[2].status,'pending');assert(a[2].reason.includes('P03 FOSB 也還在機台上')); // P3 沒有成功紀錄
a=build([check(1,3),map(2,3,'S'),check(3,4),map(4,4,'T'),check(5,2)]);assert.equal(st(a),'P03:pending P04:ok P02:ok');
const other={...check(2,1),file:'CMD_other.log',data:{EVENT:CHECK,ACTION_RESULT:true,MACH_ID:'B8_DEVP_01'},eqp:'E0000002'};
const explicit={...check(1,3),data:{EVENT:CHECK,ACTION_RESULT:true,MACH_ID:'B8_SORT_01'},eqp:'E0000001'};
const g=D.groups([explicit,check(3,2),other]);assert.equal(g.length,1);assert(g[0].confirmed);assert.equal(g[0].events.length,2);
const unknown={...check(1,3),file:'CMD_unknown.log',eqp:'E0000003'};
assert(!D.groups([unknown])[0].confirmed);
assert(D.groups([unknown],[{info:{name:unknown.file,path:'B8_SORT_01/CMD_unknown.log'}}])[0].confirmed);
assert.equal(D.groups([explicit,{...other,file:explicit.file}]).length,0); // mixed owner
const peer={...check(2,4),file:'CMD_peer.log',eqp:'E0000001'};
assert.equal(D.groups([explicit,peer])[0].events.length,2); // exact equipment ID links files
const raw='2026-12-26 08:00:00,000 [INFO] [PROCESS] {"CMD":"REPORT_MSG","EQP_NAME":"E0000001","MACH_ID":"B8_SORT_01","PORTID":"3","CASSETTEID":"NA","EVENT":"EAP_FOUP_INSTALL_EQP_CHECK","ACTION_RESULT":"True"}';
assert.equal(D.build(D.groups(P.parseCMD(raw,'CMD_demo.log'))[0]).length,1);
console.log('Sorter regressions passed: P1-P4 ordering, late/failure/missing/map retry, duplicate, removal, identity, scope, parser; P2 empty FOUP needs a product box on the tool.');
