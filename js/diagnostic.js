/* V4: evidence-first diagnosis, no network or automatic equipment actions. */
(function(root){
'use strict';
const requests={S3F17:'S3F18',S1F1:'S1F2',S1F3:'S1F4',S2F13:'S2F14',S2F15:'S2F16',S2F41:'S2F42',S16F15:'S16F16',S14F9:'S14F10',S16F5:'S16F6'};
function category(e){const k=[e.tag,e.data?.EVENT,e.title].join(' ');return /ECS_COMPARE|機台常數/i.test(k)?'ECS':/PRE_RUN_CHECK/i.test(k)?'派工檢查':/S16F|PROCESS.?JOB|\bPJ\b/i.test(k)?'PJ':/S14F|CONTROL.?JOB|\bCJ\b/i.test(k)?'CJ':/^S3F|FOUP|TRANSFERJOB|CARRIER|CLAMP|OHT/i.test(k)?'搬運／載具':e.src==='SML'?'SML':'作業流程';}
function inspect(L, extra=[]){const rows=[], seen=new Set();const add=(level,kind,msg,e)=>{const key=[level,kind,msg,e?.id].join('|');if(!seen.has(key)){seen.add(key);rows.push({level,kind,msg,e});}};
for(const e of [...L.events,...extra]){if(e.cat==='fail'||e.cat==='error'||e.cat==='alarm'||e.cat==='timeout')add('已確認紀錄',category(e),e.data?.MESSAGE||e.title||e.tag,e);}
for(const s of L.flow?.steps||[]){if(s.st==='missing'||s.st==='order')add('待確認','作業流程',s.k+'：'+(s.st==='missing'?'未找到預期紀錄':'順序與參考流程不同'),s.ev);}
if(L.mvout==null)add('資料不足','作業流程','未見 MVOUT；可能仍在作業、人工過站或 LOG 未涵蓋。');
return rows.sort((a,b)=>(a.e?.ts??Infinity)-(b.e?.ts??Infinity));}
// Only pair across files if the caller supplies an explicit unambiguous session scope.
function crossPair(q,events,scope){const k=scope(q);if(!k||q.tid==null||!requests[q.tag])return null;for(const e of events){if(e.id<=q.id||e.tid!==q.tid||scope(e)!==k)continue;if(e.ts-q.ts>=60000)break;if(e.tag===q.tag&&e.way===q.way)return null;if(e.tag===requests[q.tag]&&e.way!==q.way&&e.way&&q.way)return e;}return null;}
root.CimDiagnosis={inspect,category,crossPair,requests};
})(typeof module==='object'?module.exports:window);
