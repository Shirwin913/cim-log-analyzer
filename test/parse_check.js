// 用法：node test/parse_check.js "<log 資料夾>"
// 用真實 log 跑一次解析器，印出每個檔案的摘要與異常統計，方便檢查解析是否正確。
const fs = require('fs');
const path = require('path');
// 不用 require：在 OneDrive 的中文路徑下，Node 的 require 會直接當掉，改成讀檔後執行
const P = (() => {
  const m = { exports: {} };
  new Function('module', fs.readFileSync(path.join(__dirname, '..', 'js', 'parsers.js'), 'utf8'))(m);
  return m.exports;
})();

const dir = process.argv[2];
if (!dir) { console.error('請給 log 資料夾路徑'); process.exit(1); }

function walk(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
}

const fmt = t => new Date(t).toLocaleString('sv-SE');
let all = [];
for (const f of walk(dir)) {
  const { info, events } = P.parseFile(path.basename(f), fs.readFileSync(f));
  console.log(`${info.name.padEnd(28)} ${String(info.type).padEnd(6)} ${info.encoding.padEnd(6)} lines=${info.lines} events=${info.events} ${fmt(info.start)} ~ ${fmt(info.end)} eqp=${info.eqps.join(',')}`);
  all = all.concat(events);
}

const count = (arr, key) => arr.reduce((m, e) => (m[key(e)] = (m[key(e)] || 0) + 1, m), {});
console.log('\n各來源 × 異常分類：', count(all.filter(e => e.cat), e => e.src + ':' + e.cat));
console.log('\n未解析成功的 CMD：', all.filter(e => e.src === 'CMD' && !e.data).length);
console.log('SML 沒認出 SxFy：', all.filter(e => e.src === 'SML' && e.tag === '?').length);
console.log('Trace 有耗時：', all.filter(e => e.dur !== undefined).length);

for (const cat of ['alarm', 'fail', 'error', 'timeout', 'warn']) {
  const g = count(all.filter(e => e.cat === cat), e => e.src + ' | ' + e.title.replace(/TID[=:]\d+/g, 'TID=#').slice(0, 90));
  const top = Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 5);
  console.log(`\n== ${cat}`);
  top.forEach(([k, n]) => console.log(`  ${n}x ${k}`));
}
