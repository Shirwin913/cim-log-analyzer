/* CIM Log 分析 — 網頁主程式（不需要伺服器，直接開 index.html 即可） */
(function () {
  'use strict';

  const P = window.LogParsers;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  const PAGE = 200;

  const CATS = {
    alarm: { label: '警報', color: 'var(--c-alarm)' },
    fail: { label: '失敗回報', color: 'var(--c-fail)' },
    error: { label: 'ERROR', color: 'var(--c-error)' },
    timeout: { label: '逾時', color: 'var(--c-warn)' },
    warn: { label: 'WARN', color: 'var(--c-warn)' },
  };
  const CAT_ORDER = ['alarm', 'fail', 'error', 'timeout', 'warn'];
  // 趨勢圖的堆疊順序（由下往上）
  const SERIES = [
    { key: 'alarm', label: '警報', color: 'var(--c-alarm)', cats: ['alarm'] },
    { key: 'warn', label: 'WARN／逾時', color: 'var(--c-warn)', cats: ['warn', 'timeout'] },
    { key: 'fail', label: '失敗回報', color: 'var(--c-fail)', cats: ['fail'] },
    { key: 'error', label: 'ERROR', color: 'var(--c-error)', cats: ['error'] },
  ];
  const SRC_LABEL = { CMD: 'CMD', SML: 'SML', TRACE: 'Trace' };
  const SRC_DESC = { CMD: 'EAP 指令（JSON）', SML: 'SECS 訊息', TRACE: '劇本執行過程' };

  const S = {
    files: [], all: [], ev: [], tidIdx: new Map(), lots: [], boxes: new Map(), groups: [], scen: [],
    tab: 'overview', chartDay: '',
    tl: defaultTl(),
    anom: { cat: '', open: null, by: 'lot', openLot: null, openSub: null },
    lotView: { q: '', sel: null, withOthers: true, raw: false },
    scenView: { q: '', sort: 'max' },
  };
  function defaultTl() {
    return { src: { CMD: true, SML: true, TRACE: true }, cat: '', q: '', from: null, to: null, lot: '', group: '', groupLabel: '', page: 0, open: null };
  }

  /* ================= 格式化 ================= */

  const pad = (n, w) => String(n).padStart(w || 2, '0');
  const tzOff = new Date().getTimezoneOffset() * MIN;
  const alignLocal = (t, step) => Math.floor((t + -tzOff) / step) * step + tzOff;

  function fmt(ts, withMs) {
    const d = new Date(ts);
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) +
      (withMs === false ? '' : '.' + pad(d.getMilliseconds(), 3));
  }
  function fmtDay(ts) { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fmtHM(ts) { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtMD(ts) { const d = new Date(ts); return pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fmtRange(a, b) {
    if (a == null) return '—';
    return fmtDay(a) === fmtDay(b) ? fmt(a, false) + ' ~ ' + fmt(b, false).slice(6) : fmt(a, false) + ' ~ ' + fmt(b, false);
  }
  function fmtDur(ms) {
    if (ms == null) return '—';
    if (ms < 1000) return ms + ' ms';
    if (ms < 60000) return (ms / 1000).toFixed(ms < 10000 ? 2 : 1) + ' 秒';
    if (ms < 3600000) return Math.floor(ms / 60000) + ' 分 ' + Math.round((ms % 60000) / 1000) + ' 秒';
    return Math.floor(ms / 3600000) + ' 小時 ' + Math.round((ms % 3600000) / 60000) + ' 分';
  }
  function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB'; }
  const num = n => n.toLocaleString('zh-TW');
  function toInput(ts) {
    if (ts == null) return '';
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function fromInput(v) { if (!v) return null; const t = new Date(v).getTime(); return isNaN(t) ? null : t; }

  function catBadge(cat) {
    if (!cat) return '';
    const c = CATS[cat];
    return '<span class="badge"><i class="dot" style="background:' + c.color + '"></i>' + c.label + '</span>';
  }
  const srcTag = s => '<span class="src">' + SRC_LABEL[s] + '</span>';

  /* ================= 載入檔案 ================= */

  let statusTimer = null;
  function status(msg, autoHide) {
    const el = $('#status');
    el.textContent = msg; el.hidden = false;
    clearTimeout(statusTimer);
    if (autoHide) statusTimer = setTimeout(() => { el.hidden = true; }, autoHide);
  }

  async function loadFiles(list) {
    list = list.filter(f => f && f.size > 0);
    if (!list.length) { status('沒有可讀取的檔案（檔案是空的，或沒有選到檔案）', 5000); return; }
    let n = 0, added = 0, unknown = 0, failed = 0, dup = 0;
    for (const f of list) {
      n++;
      status('解析中… ' + n + ' / ' + list.length + '　' + f.name);
      const path = f.relPath || f.webkitRelativePath || f.name;
      if (S.files.some(x => x.info.path === path && x.info.size === f.size)) { dup++; continue; } // 重複放入就略過
      await new Promise(r => setTimeout(r, 0)); // 讓畫面有機會更新進度
      let buf;
      try { buf = await f.arrayBuffer(); } catch (err) { failed++; console.warn('讀不到檔案', path, err); continue; }
      let name = f.name;
      if (S.files.some(x => x.info.name === name)) { let k = 2; while (S.files.some(x => x.info.name === name + ' (' + k + ')')) k++; name = name + ' (' + k + ')'; }
      const r = P.parseFile(name, buf);
      r.info.path = path;
      if (!r.info.type) unknown++;
      S.files.push({ info: r.info, events: r.events, on: !!r.info.type });
      added++;
    }
    S.files.sort((a, b) => (a.info.type || 'Z').localeCompare(b.info.type || 'Z') || a.info.name.localeCompare(b.info.name));
    if (added) rebuild();
    const bad = failed + readErrors;
    status((added ? '已載入 ' + added + ' 個檔案，共 ' + num(S.all.length) + ' 筆事件' : (dup ? '這些檔案已經載入過了' : '沒有載入任何檔案')) +
      (unknown ? '（' + unknown + ' 個無法辨識的檔案已略過）' : '') + (bad ? '。有 ' + bad + ' 個檔案讀不到，' + READ_HINT : ''), bad ? 10000 : 3500);
    readErrors = 0;
  }

  // 拖放資料夾：遞迴讀取
  let readErrors = 0;
  const READ_HINT = '如果檔案在 OneDrive 上只存在雲端，請先在檔案總管對資料夾按右鍵 →「一律保留在此裝置上」，或改用「選擇資料夾」。';
  function readEntry(entry, prefix) {
    return new Promise(resolve => {
      if (entry.isFile) {
        entry.file(f => { f.relPath = prefix + f.name; resolve([f]); }, () => { readErrors++; resolve([]); });
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const all = [];
        const next = () => reader.readEntries(async ents => {
          if (!ents.length) {
            const nested = await Promise.all(all.map(e => readEntry(e, prefix + entry.name + '/')));
            resolve(nested.flat());
          } else { all.push(...ents); next(); }
        }, () => { readErrors++; resolve([]); });
        next();
      } else resolve([]);
    });
  }

  function rebuild() {
    const all = [];
    for (const f of S.files) for (const e of f.events) all.push(e);
    all.sort((a, b) => a.ts - b.ts);
    all.forEach((e, i) => { e.id = i; });
    S.all = all;
    refreshActive();
  }

  function refreshActive() {
    const on = new Set(S.files.filter(f => f.on).map(f => f.info.name));
    S.ev = S.all.filter(e => on.has(e.file));
    S.tidIdx = new Map();
    for (const e of S.ev) if (e.tid != null) { const a = S.tidIdx.get(e.tid); if (a) a.push(e); else S.tidIdx.set(e.tid, [e]); }
    S.lots = buildLots(S.ev);
    attachLoose();
    S.boxes = buildBoxes(S.ev);
    Object.assign(S, buildRuns(S.ev)); // 要在 buildGroups 之前：失敗分支的劇本會被標成「失敗回報」
    supplementSteps();
    buildAutoTrackOut();
    S.jobs = buildJobs();
    S.arrivals = buildArrivals();
    S.ceidTbl = buildCeidTable();
    S.ports = buildPorts();
    markModes();
    S.gb = buildGB();
    S.gb.issues = gbIssues(S.gb.recs);
    S.groups = buildGroups(S.ev);
    S.anomLot = attributeAnoms();
    S.scen = buildScenarios(S.ev);
    const days = new Set(S.ev.map(e => fmtDay(e.ts)));
    if (S.chartDay && !days.has(S.chartDay)) S.chartDay = '';
    const has = S.files.length > 0;
    $('#drop').hidden = has;
    $('#loaded').hidden = !has;
    $('#btnClear').hidden = !has;
    $('#quick').hidden = !has;
    render();
  }

  /* ================= 衍生資料 ================= */

  /* 每個 CMD 檔是哪一台機台：檔案裡出現最多次的機台編號；都沒有的話用資料夾（同一個資料夾＝同一台） */
  function cmdMachines(ev) {
    const cnt = new Map();
    for (const e of ev) if (e.src === 'CMD' && e.eqp) { let c = cnt.get(e.file); if (!c) cnt.set(e.file, c = {}); c[e.eqp] = (c[e.eqp] || 0) + 1; }
    const out = new Map();
    for (const f of S.files) {
      if (f.info.type !== 'CMD') continue;
      const c = cnt.get(f.info.name);
      const best = c && Object.entries(c).sort((a, b) => b[1] - a[1])[0];
      out.set(f.info.name, best ? best[0] : 'dir:' + String(f.info.path || f.info.name).replace(/[^/\\]*$/, ''));
    }
    // 沒有機台編號的檔：同資料夾裡有別的檔知道機台的話，用那台
    const dirEqp = new Map();
    for (const f of S.files) { const k = out.get(f.info.name); if (k && !k.startsWith('dir:')) dirEqp.set('dir:' + String(f.info.path || '').replace(/[^/\\]*$/, ''), k); }
    for (const [n, k] of out) if (k.startsWith('dir:') && dirEqp.has(k)) out.set(n, dirEqp.get(k));
    // Trace 檔（用 Trace 補的紀錄）：檔案裡出現最多次的機台編號
    if (ev.some(e => e.synth === 'Trace')) for (const [f, k] of traceMachines()) if (!out.has(f)) out.set(f, k);
    return out;
  }

  /* 同一批會依序到好幾台機台、好幾站作業（例如檢查 → 清洗 → 再檢查）。
     依機台分開，同一台機台出站（MVOUT）之後再出現 PRE_RUN_CHECK／MVIN 就是下一站；
     同一站沒出站又進站才是「重上」 */
  function splitVisits(evs, mach) {
    const byM = new Map();
    for (const e of evs) { const k = mach.get(e.file) || e.file; let a = byM.get(k); if (!a) byM.set(k, a = []); a.push(e); }
    const visits = [];
    for (const [k, list] of byM) {
      let cur = null;
      for (const e of list) {
        if (!cur || (cur.out && (e.tag === 'PRE_RUN_CHECK' || e.tag === 'MVIN'))) { cur = { mach: k, events: [], out: false }; visits.push(cur); }
        cur.events.push(e);
        if (e.tag === 'MVOUT') cur.out = true;
      }
    }
    return visits.sort((a, b) => a.events[0].ts - b.events[0].ts);
  }

  // 機台警報不帶批號：取同一台機台、從進站（沒有就用第一筆紀錄）到出站（沒有就用最後一筆紀錄）之間發生的警報。
  // 警報沒帶機台的話，用它所在 CMD 檔的機台，不會把另一台的警報算進來
  function lotAlarms(L, alarms) {
    const lo = L.mvin != null ? L.mvin : L.first, hi = L.mvout != null ? L.mvout : L.last;
    return alarms.filter(a => {
      const q = a.eqp || (a.src === 'CMD' && S.mach ? S.mach.get(a.file) : '') || '';
      return a.ts >= lo && a.ts <= hi && (!q || q.startsWith('dir:') || !L.eqps.size || L.eqps.has(q));
    });
  }

  // 同一批號在某個時間點是在哪一站（沒有剛好落在範圍內的就取時間最近的一站）
  function lotAt(lot, ts) {
    const vs = S.lots.filter(L => L.lot === lot);
    if (vs.length < 2 || ts == null) return vs[0] || null;
    return vs.find(L => ts >= L.first - 10 * MIN && ts <= L.last + 10 * MIN) ||
      vs.slice().sort((a, b) => Math.min(Math.abs(ts - a.first), Math.abs(ts - a.last)) - Math.min(Math.abs(ts - b.first), Math.abs(ts - b.last)))[0];
  }

  // 一筆紀錄（批號＋時間）是不是屬於這一站
  const isLotAt = (L, lot, ts) => lot === L.lot && (!L.visits || L.visits.length < 2 || lotAt(lot, ts) === L);

  /* 沒有 CMD（或 CMD 沒涵蓋的時段）用 Trace 補：EAP 每收到一筆 CMD 指令就建立同名劇本，
     劇本開頭標「劇本被觸發時帶入」的 LI 變數就是 CMD 那筆 JSON 的內容。
     轉成和 CMD 一樣的紀錄（synth = 'Trace'，點開看的是 Trace 原文）；CMD 已經有同一筆（同指令、3 秒內、批號／盒號相同）就不用 */
  const TRACE_CMD_SKIP = new Set(['RTM_LIGHTTOWER', 'HEART_BEAT', 'DATA_TO_MQ_HB', 'SET_PORT_INFO', 'Initialize', 'ADC', 'ADC_UPLOAD']);
  function traceCmdEvents(ev) {
    const real = new Map();
    for (const e of ev) if (e.src === 'CMD') { const k = e.tag + '|' + Math.floor(e.ts / 1000); let a = real.get(k); if (!a) real.set(k, a = []); a.push(e); }
    const out = [];
    for (const e of ev) {
      if (e.src !== 'TRACE' || !e.text.includes('劇本被觸發時帶入')) continue;
      const d = {};
      for (const m of e.text.matchAll(/名稱: (\w+), 型態: \w+, 值: "([^"\n]*)"\s*\(劇本被觸發時帶入\)/g)) if (!(m[1] in d)) d[m[1]] = m[2];
      if (!d.CMD || TRACE_CMD_SKIP.has(d.CMD)) continue;
      let dup = false;
      for (let s = -3; s <= 3 && !dup; s++) dup = (real.get(d.CMD + '|' + (Math.floor(e.ts / 1000) + s)) || []).some(c => Math.abs(c.ts - e.ts) < 3000 &&
        (!d.LOT_ID || !c.lot || c.lot === d.LOT_ID) && (!d.CASSETTEID || !c.cassette || c.cassette === d.CASSETTEID));
      if (dup) continue;
      const x = P.parseCMD(e.text.slice(0, 23) + ' [INFO] [PROCESS] ' + JSON.stringify(d), e.file)[0];
      if (!x) continue;
      Object.assign(x, { id: e.id, ts: e.ts, line: e.line, synth: 'Trace', traceEv: e, text: e.text });
      out.push(x);
    }
    return out;
  }

  function buildLots(ev) {
    S.cmdTrace = traceCmdEvents(ev);
    if (S.cmdTrace.length) ev = ev.concat(S.cmdTrace).sort((a, b) => a.ts - b.ts);
    const raw = new Map();
    for (const e of ev) { if (e.src !== 'CMD' || !e.lot) continue; let a = raw.get(e.lot); if (!a) raw.set(e.lot, a = []); a.push(e); }
    const mach = S.mach = cmdMachines(ev);
    // 每台機台出現過哪些步驟（用來判斷「這台本來就不做」）
    S.machTags = new Map();
    const nLots = new Map();
    for (const e of ev) if (e.src === 'CMD') {
      const k = mach.get(e.file); if (!k) continue;
      let s = S.machTags.get(k); if (!s) S.machTags.set(k, s = new Set()); s.add(stepKey(e));
      if (e.tag === 'MVIN' && e.lot) { let n = nLots.get(k); if (!n) nLots.set(k, n = new Set()); n.add(e.lot); }
    }
    // 只有一批可以參考的機台不判斷（缺的步驟可能就是這批的問題）
    for (const k of [...S.machTags.keys()]) if (!nLots.has(k) || nLots.get(k).size < 2) S.machTags.delete(k);
    const m = [];
    for (const [lot, evs] of raw) {
      const vs = splitVisits(evs, mach);
      const group = [];
      vs.forEach((v, i) => {
        const L = { lot, vkey: vs.length > 1 ? lot + '#' + (i + 1) : lot, visitIdx: i, visits: group, mach: v.mach.startsWith('dir:') ? '' : v.mach,
          events: [], cassettes: new Set(), ports: new Set(), eqps: new Set(), recipe: null, oper: null, qty: null,
          mvin: null, mvout: null, jobStart: null, jobEnd: null, fails: 0, first: v.events[0].ts, last: v.events[0].ts, _evs: v.events };
        if (L.mach) L.eqps.add(L.mach);
        group.push(L); m.push(L);
      });
    }
    for (const L of m) for (const e of L._evs) {
      L.events.push(e);
      L.last = e.ts;
      if (e.cassette) L.cassettes.add(e.cassette);
      if (e.port) L.ports.add(e.port);
      if (e.eqp) L.eqps.add(e.eqp);
      const d = e.data || {};
      if (e.recipe && (!L.recipe || e.tag === 'MVIN')) L.recipe = e.recipe;
      if (d.LOT_OPER && d.LOT_OPER !== 'NA') L.oper = d.LOT_OPER;
      if (d.QTY && d.QTY !== 'NA') L.qty = d.QTY;
      if (e.tag === 'MVIN' && L.mvin == null) L.mvin = e.ts;
      if (e.tag === 'MVOUT') L.mvout = e.ts;
      if (e.tag === 'JOB_STATUS' && d.JOB_STATUS === 'JOB_START' && L.jobStart == null) L.jobStart = e.ts;
      if (e.tag === 'JOB_STATUS' && d.JOB_STATUS === 'JOB_END') L.jobEnd = e.ts;
      if (e.cat === 'fail') L.fails++;
    }
    m.forEach(L => {
      delete L._evs;
      const sy = L.events.filter(e => e.synth);
      if (sy.length) { L.supplemented = ['Trace']; L.fromTrace = sy.length === L.events.length; }
    });
    const out = m;
    const alarms = lotAlarmPool(ev);
    for (const L of out) {
      // 重複上機：以成功那次（有作業開始的最後一次，沒有就用最後一次）為準計時
      L.attempts = buildAttempts(L);
      if (L.attempts.length) {
        const main = L.attempts[L.mainAttempt];
        L.mvin = main.ts;
        const js = L.events.find(e => e.tag === 'JOB_STATUS' && (e.data || {}).JOB_STATUS === 'JOB_START' && e.ts >= main.ts - 500);
        L.jobStart = js ? js.ts : null;
      }
      L.status = L.mvout ? '已出站' : L.jobEnd ? '作業結束' : L.jobStart ? '作業中' : L.mvin ? '已進站' : '未進站';
      L.dur = L.mvin != null && L.mvout != null ? L.mvout - L.mvin : null;
      L.flow = checkFlow(L);
      // 機台警報不帶批號：取同一台機台、從進站（沒有就用第一筆紀錄）到出站（沒有就用最後一筆紀錄）之間發生的警報
      L.alarms = lotAlarms(L, alarms);
      L.alarmGroups = groupAlarms(L.alarms);
    }
    return out.sort((a, b) => a.first - b.first);
  }

  /* 每一次上機：以 MVIN 切開（同一筆指令會記兩行，2 秒內算同一次），
     一次上機 = 這次 MVIN 到下一次 MVIN 之前；第一次也包含 MVIN 之前的派工、檢查 */
  function buildAttempts(L) {
    const starts = [];
    for (const e of L.events) if (e.tag === 'MVIN' && (!starts.length || e.ts - starts[starts.length - 1].ts > 2000)) starts.push(e);
    if (!starts.length) { L.mainAttempt = 0; return []; }
    const last = starts.length - 1;
    const list = starts.map((s, i) => {
      const lo = i ? s.ts - 500 : -Infinity, hi = i < last ? starts[i + 1].ts - 500 : Infinity;
      const evs = L.events.filter(e => e.ts >= lo && e.ts < hi);
      const js = st => evs.find(e => e.tag === 'JOB_STATUS' && (e.data || {}).JOB_STATUS === st);
      const jobStart = js('JOB_START'), jobEnd = js('JOB_END'), mvout = evs.find(e => e.tag === 'MVOUT');
      const fails = evs.filter(e => e.cat === 'fail');
      const f = fails[0], reason = f ? ((f.data || {}).MESSAGE || f.title) : '';
      let st, label;
      if (mvout) { st = 'ok'; label = '已出站'; }
      else if (jobEnd) { st = 'ok'; label = '作業結束'; }
      else if (jobStart) { st = i < last ? 'missing' : 'pending'; label = i < last ? '作業開始後中斷' : '作業中'; }
      else if (f) { st = 'missing'; label = '進站失敗'; }
      else { st = i < last ? 'missing' : 'pending'; label = i < last ? '沒開始作業就重上' : '已進站'; }
      return { n: i + 1, ts: s.ts, ev: s, end: evs.length ? evs[evs.length - 1].ts : s.ts, eqp: s.eqp || '', port: s.port || '', cassette: s.cassette || '',
        jobStart, st, label, reason, failEv: f, nEv: evs.length };
    });
    list.forEach((a, i) => { if (i) a.gap = a.ts - list[i - 1].end; });
    let main = last;
    for (let i = last; i >= 0; i--) if (list[i].jobStart) { main = i; break; }
    L.mainAttempt = main;
    return list;
  }

  /* 不帶批號的 CMD：依「同一個 CMD 檔（同一台機台）、Port 相同或沒帶 Port、時間在這批的範圍內」推測屬於哪一批。
     盒號相同的可以往前多找 10 分鐘（例如進站前只帶盒號的 GET_LOT_INFO）。
     定時回報（燈號、心跳、ADC、AHMS）、警報、Port 狀態、讀刻號已經在別的卡片處理，不放進來。 */
  const LOOSE_SKIP = new Set(['RTM_LIGHTTOWER', 'DATA_TO_MQ_HB', 'ADC_UPLOAD', 'ALARM_REPORT', 'SET_PORT_INFO', 'REMOTE_COMMAND_SEND']);
  function attachLoose() {
    const byFile = new Map();
    for (const L of S.lots) {
      L.loose = [];
      for (const f of new Set(L.events.map(e => e.file))) { if (!byFile.has(f)) byFile.set(f, []); byFile.get(f).push(L); }
    }
    for (const e of S.ev.concat(S.cmdTrace || [])) {
      if (e.src !== 'CMD' || e.lot || LOOSE_SKIP.has(e.tag)) continue;
      const d = e.data || {};
      if (e.tag === 'FUNCTION_EXECUTION' && d.FUNCTION_TYPE === 'UNLOAD_AHMS_MODEL') continue;
      const cands = (byFile.get(e.file) || []).filter(L => {
        if (e.eqp && L.eqps.size && !L.eqps.has(e.eqp)) return false;
        if (e.port && L.ports.size && !L.ports.has(String(e.port))) return false;
        const box = e.cassette && L.cassettes.has(e.cassette);
        return e.ts >= L.first - (box ? 10 * MIN : 1000) && e.ts <= L.last + 5000;
      });
      if (!cands.length) continue;
      // 有盒號相同的就只給那幾批；還是有好幾批時標「可能是另一批」
      const boxed = cands.filter(L => e.cassette && L.cassettes.has(e.cassette));
      const use = boxed.length ? boxed : cands;
      for (const L of use) L.loose.push({ e, how: boxed.length ? '盒號相同' : '依時間推測', amb: use.length > 1 ? use.filter(x => x !== L).map(x => x.lot) : null });
    }
    // 連動機台的進站結果：每一次上機收到哪些回覆；進站失敗是「Other_Mach」時補上是哪一台
    const partners = new Map();
    for (const e of S.ev) {
      const d = e.data || {};
      if (e.src === 'CMD' && e.tag === 'FUNCTION_EXECUTION' && d.FUNCTION_TYPE === 'MVIN_RESULT' && d.SEND_MQ_LOCATION) {
        if (!partners.has(e.file)) partners.set(e.file, new Set());
        partners.get(e.file).add(d.SEND_MQ_LOCATION);
      }
    }
    for (const L of S.lots) {
      (L.attempts || []).forEach((a, i) => {
        const res = L.loose.map(x => x.e).filter(e => (e.data || {}).FUNCTION_TYPE === 'MVIN_RESULT' && attemptOf(L, e.ts) === i && e.ts >= a.ts - 1000);
        a.mvinResults = res;
        if (!/Other_Mach/i.test(a.reason || '')) return;
        const all = partners.get(a.ev.file) || new Set();
        const bad = res.filter(e => e.data.SEND_RESULT_VALUE !== 'True').map(e => e.data.SEND_MQ_LOCATION + ' 回 ' + e.data.SEND_RESULT_VALUE + (e.data.CASSETTEID ? '' : '、沒有帶盒號'));
        const got = new Set(res.map(e => e.data.SEND_MQ_LOCATION));
        const miss = [...all].filter(m => !got.has(m)).map(m => m + ' 沒有回覆');
        a.detail = bad.concat(miss).join('；');
      });
      // 盒號相同的不帶批號紀錄（退盒等）也算進流程檢查
      if (L.loose.some(x => x.how === '盒號相同')) L.flow = checkFlow(L);
    }
  }

  /* CMD 沒記到（例如 CMD 檔比較早結束）的作業結束、出站、退盒，用 Trace 劇本或 SML 補上：
     - Trace：JOB_STATUS（JOB_END）、MVOUT、TAKE_OUT_FOUP 劇本，開頭的 LI 變數帶批號／盒號／Port
     - SML：CEID 94510（作業結束）、87589（可以卸盒），帶 CJ-批號
     補上的紀錄標 synth = 'Trace' / 'SML'，CMD 同一步驟 30 秒內已經有的就不補 */
  const SUPP_RUN = { JOB_STATUS: 1, MVOUT: 1, TAKE_OUT_FOUP: 1 };
  const SUPP_CEID = { '94510': 'JOB_END', '87589': 'TAKE_OUT_FOUP' };
  function runLI(r) {
    const t = (r.lines[0] && r.lines[0].text) || '', o = {};
    for (const m of t.matchAll(/名稱: (\w+), 型態: \w+, 值: "([^"]*)"/g)) if (!(m[1] in o)) o[m[1]] = m[2];
    return o;
  }
  function supplementSteps() {
    const touched = new Set();
    const has = (L, k, ts) => L.events.concat((L.loose || []).map(x => x.e)).some(e => stepKey(e) === k && Math.abs(e.ts - ts) <= 30000);
    const add = (L, x) => { if (has(L, stepKey(x), x.ts)) return; L.events.push(x); touched.add(L); };
    const lotOf = (lot, box, ts) => (lot && lotAt(lot, ts)) ||
      (box ? S.lots.filter(L => L.cassettes.has(box) && L.first <= ts && ts - L.last < 3 * 3600000).pop() : null);
    for (const r of S.runs || []) {
      if (!SUPP_RUN[r.name]) continue;
      const li = runLI(r);
      if (r.name === 'JOB_STATUS' && li.JOB_STATUS !== 'JOB_END') continue;
      const L = lotOf(li.LOT_ID, li.CASSETTEID, r.ts);
      if (!L || L.jobStart == null || r.ts < L.jobStart) continue;
      const first = r.lines[0] || {};
      add(L, { id: first.id, ts: r.ts, src: 'TRACE', synth: 'Trace', run: r, file: r.file, tag: r.name, cat: null, lot: L.lot,
        cassette: li.CASSETTEID || '', port: li.PORTID || '', eqp: li.EQP_Name || li.EQP_NAME || '', title: '（CMD 沒有這筆，來自 Trace 劇本 ' + r.name + '）', text: '',
        data: r.name === 'JOB_STATUS' ? { JOB_STATUS: 'JOB_END' } : {} });
    }
    for (const e of S.ev) {
      const k = e.src === 'SML' && e.tag === 'S6F11' && SUPP_CEID[String(e.ceid)];
      if (!k) continue;
      const m = e.text.match(/'CJ-([^']+)'/);
      const L = m && lotAt(m[1], e.ts);
      if (!L || L.jobStart == null || e.ts < L.jobStart) continue;
      add(L, { id: e.id, ts: e.ts, src: 'SML', synth: 'SML', file: e.file, tag: k === 'JOB_END' ? 'JOB_STATUS' : k, cat: null, lot: L.lot,
        cassette: '', port: '', eqp: '', title: '（CMD 沒有這筆，來自 SML CEID ' + e.ceid + '）', text: '', data: k === 'JOB_END' ? { JOB_STATUS: 'JOB_END' } : {} });
    }
    if (!touched.size) return;
    const alarms = lotAlarmPool(S.ev);
    for (const L of touched) {
      L.events.sort((a, b) => a.ts - b.ts);
      for (const e of L.events) {
        if (!e.synth) continue;
        if (stepKey(e) === 'JOB_END' && (L.jobEnd == null || e.ts > L.jobEnd)) L.jobEnd = e.ts;
        if (e.tag === 'MVOUT' && (L.mvout == null || e.ts > L.mvout)) L.mvout = e.ts;
        if (e.ts > L.last) L.last = e.ts;
      }
      L.supplemented = [...new Set(L.events.filter(e => e.synth).map(e => e.synth))];
      L.status = L.mvout ? '已出站' : L.jobEnd ? '作業結束' : L.jobStart ? '作業中' : L.mvin ? '已進站' : '未進站';
      L.dur = L.mvin != null && L.mvout != null ? L.mvout - L.mvin : null;
      L.flow = checkFlow(L);
      L.alarms = lotAlarms(L, alarms);
      L.alarmGroups = groupAlarms(L.alarms);
    }
  }

  /* ---------- 自動出帳（Auto Track Out） ----------
     出站（MVOUT）劇本裡，EAP 會看旗標（AutoTrackOut_Flag／Auto_TrackOut_Flag）決定要不要呼叫 MES 的 WebService 自動出帳
     （WS_AutoTrackOut、WS_BSM_AutoTrackOut…），結果只寫在 Trace。CMD 的 MVOUT／JOB_END 只有 DO_AUTO_TRACK_OUT 旗標。
     結果分四種：ok 出帳成功；skip 服務有回但沒有出帳（例如「It will not auto track out」）；fail 服務回傳 False；off 旗標沒開、沒有呼叫 */
  const ATO_ST = { ok: ['ok', '自動出帳成功'], skip: ['missing', '沒有自動出帳'], fail: ['fail', '自動出帳失敗'], off: ['before', '沒有啟用自動出帳'], unk: ['before', '看不到自動出帳結果'] };
  function atoOfRun(r) {
    const head = (r.lines[0] && r.lines[0].text) || '';
    const lot = (head.match(/名稱:\s*LOT_?ID,\s*型態:\s*\w+,\s*值:\s*"([^"]*)"/i) || [])[1] || '';
    // WebService 元件：名稱有 AutoTrackOut 的 WS_ 元件；或回傳訊息提到 Track Out 的（E0185179 是在 WS_FOCoS_AOI_Check 裡順便出帳，
    // 回傳「action type:AutoTrackOut1stTrack out success.」）
    const wsEv = r.lines.find(e => e.component && /^WS_/.test(e.component) && /執行後回傳|產生PD變數/.test(e.text || '') &&
      (/AutoTrackOut/i.test(e.component) || [...((e.text || '').split('產生PD變數')[1] || '').matchAll(/內容:\s*"([^"]*)"/g)].some(m => /AutoTrackOut|Track ?out/i.test(m[1]))));
    const flagCond = r.lines.find(e => /AutoTrackOut_Flag|Auto_TrackOut_Flag/i.test(e.text || '') && /條件\d+:/.test(e.text || ''));
    if (!wsEv && !flagCond) return null;
    const a = { run: r, lot, ts: r.ts, ev: wsEv || flagCond, comp: wsEv ? wsEv.component : '' };
    if (!wsEv) {
      // 旗標判斷：「Flag != True 成立」或「Flag == True 不成立」→ 沒開
      const t = flagCond.text;
      const off = /Flag\]\s*!=\s*TX\[True\][^\n]*?(?<!不)成立/i.test(t) || /Flag\]\s*==\s*TX\[True\][^\n]*不成立/i.test(t);
      a.st = off ? 'off' : 'unk';
      a.flag = (t.match(/判斷\s*"([^"]*)"/) || [])[1] || '';
      a.msg = off ? '旗標 ' + (t.match(/TV\[(\w+)\]/) || [, 'AutoTrackOut_Flag'])[1] + ' 是 ' + (a.flag || 'False') + '，沒有呼叫自動出帳' : '';
      return a;
    }
    const t = wsEv.text || '', pd = t.split('產生PD變數')[1] || '';
    a.ret = (t.match(/執行後回傳:\s*(\S+)/) || [])[1] || '';
    a.msg = ((pd.match(/名稱:\s*(?:out_Sys_Msg|ref_Message|out_\w*Msg\w*|ref_\w*Msg\w*),\s*型態:\s*\w+,\s*內容:\s*"([^"]*)"/i) || [])[1] || '').trim();
    // PD 裡的訊息太長會被截成「......」；之後組回報訊息（MSG_TO_REPORT = 批號_AutoTrackOut_Result_訊息）的才是完整的
    for (const e of r.lines) {
      if (e.ts < wsEv.ts) continue;
      const m = (e.text || '').match(/設定 TV\[MSG_TO_REPORT\] = "[^"]*?AutoTrackOut_Result_([^"]+)"/);
      if (m && m[1].length > a.msg.replace(/\.{3,}$/, '').length) { a.msg = m[1].trim(); break; }
    }
    const tm = t.match(/拋送時間\s*:\s*([\d\- :,]+?)\s*,\s*收到的回覆時間\s*:\s*([\d\- :,]+?)\s*,/);
    if (tm) { const p = s => Date.parse(s.trim().replace(' ', 'T').replace(',', '.')); a.wait = p(tm[2]) - p(tm[1]); if (!(a.wait >= 0)) a.wait = null; }
    a.st = /^false$/i.test(a.ret) ? 'fail' : /will not auto track out|not track out|fail|失敗|錯誤/i.test(a.msg) ? 'skip' : /success|成功/i.test(a.msg) || /^true$/i.test(a.ret) ? 'ok' : 'unk';
    return a;
  }
  function buildAutoTrackOut() {
    const found = [];
    for (const r of S.runs || []) if (r.name === 'MVOUT') { const a = atoOfRun(r); if (a) found.push(a); }
    S.ato = found;
    for (const L of S.lots) {
      L.ato = null;
      // 同批號、出站後 5 分鐘內（找不到出站時間就用這批的時間範圍）
      const base = L.mvout != null ? L.mvout : L.last;
      const c = found.filter(a => a.lot === L.lot && !a.used && a.ts >= base - 2 * MIN && a.ts - base < 5 * MIN);
      c.sort((x, y) => Math.abs(x.ts - base) - Math.abs(y.ts - base));
      if (c.length) { L.ato = c[0]; c[0].used = L.vkey; }
      // CMD 的旗標（E0194458 的 MVOUT／JOB_END 才有）
      const mv = L.events.filter(e => e.tag === 'MVOUT' && e.data && e.data.DO_AUTO_TRACK_OUT != null).pop();
      if (mv) L.atoFlag = { val: String(mv.data.DO_AUTO_TRACK_OUT), ev: mv };
      if (!L.ato && L.mvout != null && L.atoFlag) L.ato = { st: 'unk', ev: L.atoFlag.ev, msg: '這段時間沒有 Trace，只看到 CMD 出站帶 DO_AUTO_TRACK_OUT=' + L.atoFlag.val + '（這個旗標不代表結果：同一台機台旗標是 False 時，Trace 裡一樣有呼叫自動出帳）' };
    }
    for (const a of found) delete a.used;
  }
  function atoBadge(a) { const s = ATO_ST[a.st] || ATO_ST.unk; return flowBadge(s[0], s[1]); }
  function atoLine(a) {
    if (!a) return '';
    return atoBadge(a) + (a.comp ? ' <span class="mono small">' + esc(a.comp) + '</span>' : '') +
      (a.ret ? ' <span class="muted small">回傳 ' + esc(a.ret) + '</span>' : '') + (a.wait != null ? ' <span class="muted small">MES 回覆花了 ' + fmtDur(a.wait) + '</span>' : '') +
      (a.msg ? '<div class="small" style="margin-top:2px">' + esc(a.msg) + '</div>' : '') +
      (a.ev ? ' <button class="linkbtn small" data-act="ctx" data-id="' + a.ev.id + '">看原始紀錄</button>' : '');
  }

  /* ---------- 和成功批比對 ----------
     把一次上機的 CMD、SML（CEID / SxFy）、Trace（劇本＋走過的元件）各整理成一串步驟，
     和參考批（成功）用最長共同子序列對齊，標出：結果不同、缺少、多出來、劇本路徑不同、花比較久、log 沒涵蓋 */
  const CMP_RUN_SKIP = new Set(['RTM_LIGHTTOWER', 'HeartBeat', 'ALARM_REPORT', 'SET_PORT_INFO', 'DATA_TO_MQ_HB', 'ADC_UPLOAD', 'PrimaryIn', 'SYSTEM']);
  const CMP_SML_TAGS = new Set(['S3F17', 'S16F11', 'S16F15', 'S14F9', 'S10F3', 'S2F41', 'S2F49', 'S3F27', 'S3F25']);
  const CMP_SRC = { CMD: 'CMD', SML: 'SML', TRACE: 'Trace' };

  function cmpWindow(L, i) {
    const A = L.attempts || [];
    if (!A.length) return { lo: L.first - MIN, hi: L.last + MIN, base: L.mvin != null ? L.mvin : L.first };
    return { lo: i ? A[i].ts - 500 : L.first - MIN, hi: i < A.length - 1 ? A[i + 1].ts - 500 : L.last + MIN, base: A[i].ts };
  }

  // 每批一定不同的值先換掉：批號、盒號、Port、TransferJobID 等長串數字
  function mkNorm(L) {
    return s => {
      s = String(s == null ? '' : s); s = s.split(L.lot).join('‹批號›'); for (const c of L.cassettes) s = s.split(c).join('‹盒號›');
      return s.replace(/(^|[^A-Za-z0-9])P0\d(?![0-9])/g, '$1P‹Port›').replace(/\bPort[A-D]\b/g, 'Port‹›').replace(/\d{8,}/g, '‹編號›');
    };
  }

  /* SML 訊息內容解析成樹：<L [n] 是清單，其他（A、U1、U4、B、BOOLEAN…）是值；/* Name=… *\/ 有名稱的話一起記 */
  function smlTree(text) {
    const root = { t: 'L', n: 0, c: [] }, stack = [root];
    for (const line of String(text).split('\n')) {
      const t = line.trim();
      if (!t) continue;
      if (/^>\s*\.?$/.test(t)) { if (stack.length > 1) stack.pop(); continue; }
      const m = t.match(/^<(\w+)\s*\[(\d+)\]\s*(.*)$/);
      if (!m) continue;
      const name = ((t.match(/Name=([^,*]*)/) || [])[1] || '').trim();
      const rest = m[3].replace(/\/\*.*\*\/\s*$/, '').trim();
      const parent = stack[stack.length - 1];
      if (m[1] === 'L') {
        const node = { t: 'L', n: +m[2], c: [], name };
        parent.c.push(node);
        if (!rest.startsWith('>')) stack.push(node);
      } else {
        let v = rest.replace(/>\s*$/, '').trim();
        if (/^'.*'$/.test(v)) v = v.slice(1, -1);
        parent.c.push({ t: m[1], n: +m[2], v, name });
      }
    }
    return root.c[0] || null;
  }

  /* 兩則訊息內容逐項比對。major：少報／多報項目、成功批有值這批是空的、型別不同；minor：值不同（時間、片號等通常本來就不同） */
  function smlTreeDiff(a, b, na, nb) {
    const major = [], minor = [];
    const walk = (x, y, path) => {
      if (!x || !y) return;
      if (x.t !== y.t) { major.push({ path, what: '型別不同', a: x.t, b: y.t }); return; }
      if (x.t === 'L') {
        // 子項都是 [名稱, 值] 的清單（例如 ToolName、SerialNumber、Version）：用名稱對，少哪一個、哪一個是空的才不會錯位
        const pairKey = n => n.t === 'L' && n.c.length === 2 && n.c[0].t === 'A' && /^[A-Za-z_]+$/.test(n.c[0].v) ? n.c[0].v : null;
        const kx = x.c.map(pairKey), ky = y.c.map(pairKey);
        if (x.c.length && kx.every(Boolean) && ky.every(Boolean) && new Set(kx).size === kx.length) {
          const my = new Map(y.c.map((n, i) => [ky[i], n]));
          x.c.forEach((n, i) => {
            const p = path ? path + '›' + kx[i] : kx[i];
            if (!my.has(kx[i])) major.push({ path: p, what: '少報這一項', a: n.c[1].t === 'L' ? n.c[1].c.length + ' 項' : n.c[1].v, b: '（沒有）' });
            else walk(n.c[1], my.get(kx[i]).c[1], p);
          });
          ky.forEach((k, i) => { if (!kx.includes(k)) major.push({ path: path ? path + '›' + k : k, what: '多報這一項', a: '（沒有）', b: y.c[i].c[1].t === 'L' ? y.c[i].c[1].c.length + ' 項' : y.c[i].c[1].v }); });
          return;
        }
        if (x.c.length !== y.c.length) major.push({ path, what: y.c.length < x.c.length ? '少報 ' + (x.c.length - y.c.length) + ' 項' : '多報 ' + (y.c.length - x.c.length) + ' 項', a: x.c.length + ' 項', b: y.c.length + ' 項' });
        const k = Math.min(x.c.length, y.c.length);
        // [名稱, 值] 這種成對的清單，用名稱當路徑比較好懂
        const keyed = x.c.length === 2 && x.c[0].t === 'A' && /^[A-Za-z_]+$/.test(x.c[0].v) && y.c[0] && y.c[0].t === 'A';
        for (let i = 0; i < k; i++) {
          const seg = keyed && i === 1 ? x.c[0].v : (x.c[i].name || String(i + 1));
          // 名稱是純英文標籤（ToolName、SerialNumber…）才當成「項目名稱不同」；其他（批號、路徑…）當一般值
          if (keyed && i === 0 && x.c[0].v !== y.c[0].v && /^[A-Za-z_]+$/.test(x.c[0].v) && /^[A-Za-z_]+$/.test(y.c[0].v)) { major.push({ path: path ? path + '›' + seg : seg, what: '項目名稱不同', a: x.c[0].v, b: y.c[0].v }); continue; }
          walk(x.c[i], y.c[i], path ? path + '›' + seg : seg);
        }
        return;
      }
      const va = na(x.v), vb = nb(y.v);
      if (x.n > 0 && y.n === 0) major.push({ path, what: '這批是空值', a: x.v, b: '（空）' });
      else if (va !== vb) minor.push({ path, a: x.v, b: y.v });
    };
    walk(a, b, '');
    return { major, minor };
  }

  // 主機送出的指令找機台的回覆（同 TID、Function + 1）
  function smlReply(e) {
    const m = e.tag.match(/^S(\d+)F(\d+)$/);
    if (!m || !e.tid) return null;
    const want = 'S' + m[1] + 'F' + (+m[2] + 1);
    return (S.tidIdx.get(e.tid) || []).find(x => x.src === 'SML' && x.tag === want && Math.abs(x.ts - e.ts) < 60000) || null;
  }
  const smlLeaves = t => !t ? [] : t.t === 'L' ? t.c.flatMap(smlLeaves) : [t.v];

  /* 劇本內部的細項：觸發時帶入的 LI、每個元件的條件判斷、設定的變數、WebService 回傳與輸出、WARN／ERROR。
     同一個元件跑好幾次（迴圈）時用第幾次區分 */
  function traceFacts(r, norm) {
    const out = [], cnt = new Map();
    const push = (key, f) => { const k = cnt.get(key) || 0; cnt.set(key, k + 1); out.push(Object.assign(f, { key: key + '#' + k, n: k })); };
    const head = (r.lines[0] && r.lines[0].text) || '';
    for (const m of head.matchAll(/名稱:\s*(\w+),\s*型態:\s*\w+,\s*值:\s*"([^"]*)"\s*\(劇本被觸發時帶入\)/g))
      push('LI ' + m[1], { kind: 'li', comp: '', label: '劇本輸入 LI[' + m[1] + ']', val: m[2], ev: r.lines[0] });
    for (const e of r.lines) {
      const c = e.component, t = e.text || '';
      if (e.level === 'ERROR' || e.level === 'WARN') {
        const msg = String(e.title || t.split('\n').find(s => /=>|錯誤|失敗|Error/i.test(s)) || '').replace(/^.*?\]\s*\[[^\]]*\]\s*/, '').replace(/^元件名稱:\s*"[^"]*"[，,：:]?\s*/, '').trim();
        push('ERR ' + (c || '') + ' ' + norm(msg).replace(/\d+/g, 'N').slice(0, 80), { kind: 'err', comp: c || '', label: (c ? c + ' ' : '') + e.level, val: msg.slice(0, 160), level: e.level, ev: e });
      }
      if (!c) continue;
      for (const m of t.matchAll(/(條件\d+):\s*([^\n]+?)\s*=>\s*判斷\s*([^\n]*?)\s*(?:=>\s*)?(不成立|成立)\s*$/gm))
        push('COND ' + c + ' ' + m[1] + ' ' + m[2], { kind: 'cond', comp: c, label: c + '　' + m[1] + '：' + m[2], val: m[4], detail: m[3], ev: e });
      for (const m of t.matchAll(/=>\s*設定 (\w+)\[([^\]]+)\] = ("([^"\n]*)"|[^\n]*)/g))
        push('SET ' + c + ' ' + m[1] + '[' + m[2] + ']', { kind: 'set', comp: c, label: c + '　設定 ' + m[1] + '[' + m[2] + ']', val: m[4] != null ? m[4] : m[3].trim(), ev: e });
      const ret = t.match(/執行後回傳:\s*(\S+)/);
      if (ret) {
        push('RET ' + c, { kind: 'ret', comp: c, label: c + '　回傳', val: ret[1], ev: e });
        for (const m of (t.split('產生PD變數')[1] || '').matchAll(/名稱:\s*(out_\w+),\s*型態:\s*\w+,\s*內容:\s*"([^"]*)"/g))
          push('OUT ' + c + ' ' + m[1], { kind: 'out', comp: c, label: c + '　輸出 ' + m[1], val: m[2], ev: e });
      }
    }
    return out;
  }

  // 兩次劇本執行的細項比對。major：判斷結果相反、回傳不同、成功批有值這批是空的、這批才有的錯誤；minor：其他值不同（批號、時間、片數等）
  function traceRunDiff(ra, rb, na, nb) {
    const A = traceFacts(ra, na), B = traceFacts(rb, nb), major = [], minor = [];
    const mb = new Map(B.map(f => [f.key, f])), ka = new Set(A.map(f => f.key));
    const add = (list, f, g, what, a, b) => list.push({ path: f.label + (f.n ? '（第 ' + (f.n + 1) + ' 次）' : ''), what, a, b, inst: '', ea: f.ev, eb: g ? g.ev : null });
    const msgVar = /err|msg|fail|alarm|reason/i;
    const liOf = F => new Map(F.filter(f => f.kind === 'li').map(f => [f.key.replace(/^LI (\w+)#\d+$/, '$1'), f.val]));
    const liA = liOf(A), liB = liOf(B);
    // 劇本分岔的那個元件：兩批各自成立的條件（給「劇本路徑不同」說明原因用）
    const branchAt = comp => {
      const pick = F => F.filter(f => f.kind === 'cond' && f.comp === comp && f.val === '成立').map(f => f.label.replace(comp + '　', '') + '（' + f.detail + '）').join('；');
      return { a: pick(A), b: pick(B) };
    };
    for (const f of A) {
      const g = mb.get(f.key);
      if (!g) {
        if (f.kind === 'li') add(major, f, null, '少了這個輸入', f.val || '（空）', '（沒有）');
        continue;  // 元件沒走到的話，路徑不同已經會標出來
      }
      if (f.kind === 'cond') {
        // 判斷用到的輸入（例如 LI[PORTID]、LI[LOT_OPER]）兩批本來就不同，結果相反是正常的，收到「值不同」
        const why = [...f.label.matchAll(/LI\[(\w+)\]/g)].map(m => m[1]).find(k => liA.has(k) && liB.has(k) && na(liA.get(k)) !== nb(liB.get(k)));
        if (f.val !== g.val && why) add(minor, f, g, '', f.detail + ' → ' + f.val, g.detail + ' → ' + g.val + '（因為 LI[' + why + '] 本來就不同）');
        else if (f.val !== g.val) add(major, f, g, '判斷結果相反', f.detail + ' → ' + f.val, g.detail + ' → ' + g.val);
        else if (na(f.detail) !== nb(g.detail)) add(minor, f, g, '', f.detail, g.detail);
      } else if (f.kind === 'ret') {
        if (f.val !== g.val) add(major, f, g, '回傳不同', f.val, g.val);
      } else if (f.kind !== 'err') {
        if (f.val && !g.val) add(major, f, g, '這批是空值', f.val, '（空）');
        else if (!f.val && g.val && msgVar.test(f.label) && f.kind !== 'li') add(major, f, g, '這批多了訊息', '（空）', g.val);
        else if (na(f.val) !== nb(g.val)) add(minor, f, g, '', f.val, g.val);
      }
    }
    // 走失敗路徑的 WARN，如果是因為判斷用到的輸入本來就不同（例如 Port 2 的批走 PortB 那條），不算異常
    const explain = (F, g) => F.filter(f => f.kind === 'cond' && f.comp === g.comp).flatMap(f => [...f.label.matchAll(/LI\[(\w+)\]/g)].map(m => m[1]))
      .find(k => liA.has(k) && liB.has(k) && na(liA.get(k)) !== nb(liB.get(k)));
    let unexplained = 0;
    for (const f of A) if (f.kind === 'err' && !mb.has(f.key) && !explain(A, f)) unexplained++;
    for (const g of B) {
      if (g.kind !== 'err' || ka.has(g.key)) continue;
      const liDiff = explain(B, g);
      if (liDiff) minor.push({ path: g.label, a: '（沒有）', b: g.val + '（因為 LI[' + liDiff + '] 本來就不同）', inst: '', ea: null, eb: g.ev });
      else { unexplained++; major.push({ path: g.label, what: '這批才有的 ' + g.level, a: '（沒有）', b: g.val, inst: '', ea: null, eb: g.ev }); }
    }
    // 兩邊多出來的 WARN 都能用「輸入本來就不同」解釋 → 劇本結果 warn／正常的不同也不算差異
    const warnExplained = !unexplained;
    return { major, minor, branchAt, warnExplained };
  }

  function cmpItems(L, i) {
    const W = cmpWindow(L, i), out = { CMD: [], SML: [], TRACE: [] };
    const ids = [L.lot, ...L.cassettes].filter(Boolean);
    const norm = mkNorm(L);
    const inW = ts => ts >= W.lo && ts < W.hi;
    // CMD（含歸進來的不帶批號紀錄）
    const cmdEvs = L.events.filter(e => e.src === 'CMD' && inW(e.ts)).concat((L.loose || []).map(x => x.e).filter(e => inW(e.ts))).sort((a, b) => a.ts - b.ts);
    for (const e of cmdEvs) {
      if (CMP_RUN_SKIP.has(e.tag) || /HEART_?BEAT|^ADC$/.test(e.tag)) continue;  // 定時回報不比
      const d = e.data || {};
      const key = e.tag === 'JOB_STATUS' ? 'JOB_STATUS ' + (d.JOB_STATUS || '') : e.tag === 'REPORT_MSG' ? 'REPORT_MSG ' + (d.EVENT || '') :
        e.tag === 'FUNCTION_EXECUTION' ? 'FUNCTION_EXECUTION ' + (d.FUNCTION_TYPE || '') + (d.SEND_MQ_LOCATION ? ' ' + d.SEND_MQ_LOCATION : '') :
        e.tag === 'CASSETTE_FUNCTION' ? e.tag + ' ' + (d.ACTION || '') : e.tag;
      let val = '';
      if (e.tag === 'REPORT_MSG') val = (d.ACTION_RESULT || d.STATUS || '') + ' ' + norm(d.MESSAGE);
      else if (d.FUNCTION_TYPE === 'MVIN_RESULT') val = (d.SEND_RESULT_VALUE || '') + (d.CASSETTEID ? '' : '，沒有盒號');
      else if (e.tag === 'EQP_MSG') val = norm(d.MESSAGE || d.ErrorMessage || e.title);
      else if (e.cat === 'fail') val = 'FAIL ' + norm(d.MESSAGE || e.title);
      const short = key.replace(/^REPORT_MSG EAP_/, '回報 ').replace(/^FUNCTION_EXECUTION /, '');
      out.CMD.push({ key, label: (STEP_NAME[e.tag] || '') + ' ' + short, val: val.trim(), ts: e.ts, id: e.id, bad: e.cat === 'fail' || /\bFALSE\b|FAIL/i.test(val) });
    }
    // SML：帶這批批號／盒號的事件與指令；機台警報依時間
    for (const e of S.ev) {
      if (e.src !== 'SML' || !inW(e.ts)) continue;
      if (e.tag === 'S5F1') { if (e.alid) out.SML.push({ key: 'S5F1 ALID ' + e.alid, label: '機台警報 ALID ' + e.alid, val: '', ts: e.ts, id: e.id, bad: true }); continue; }
      if (e.tag !== 'S6F11' && !CMP_SML_TAGS.has(e.tag)) continue;
      if (!ids.some(x => e.text.includes(x))) continue;
      if (/'CJ-/.test(e.text) && !e.text.includes("'CJ-" + L.lot + "'") && !ids.slice(1).some(c => e.text.includes("'" + c + "'"))) continue;
      const key = e.tag === 'S6F11' ? 'CEID ' + e.ceid : e.tag;
      out.SML.push({ key, label: e.tag === 'S6F11' ? (ceidName(e.ceid) || '機台事件') + '（CEID ' + e.ceid + '）' : e.tag + ' ' + (e.title || '').replace(/^S\d+F\d+\s*/, '').slice(0, 40), val: '', ts: e.ts, id: e.id, e });
      // 指令的回覆：比 ACK 等回傳值
      if (e.tag !== 'S6F11') {
        const rp = smlReply(e);
        // 只比 ACK、True／False 這類代碼，不比回覆裡的批號、物件名稱
        if (rp) { const t = smlTree(rp.text); out.SML.push({ key: 'REPLY ' + e.tag, label: '回覆 ' + rp.tag + '（' + e.tag + '）', val: smlLeaves(t).filter(v => /^(\d{1,3}|true|false)$/i.test(v)).join(', '), ts: rp.ts + 1, id: rp.id, e: rp }); }
        else if (e.tid) out.SML.push({ key: 'REPLY ' + e.tag, label: '回覆（' + e.tag + '）', val: '沒有回覆', ts: e.ts + 1, id: e.id, bad: true });
      }
    }
    // Trace：開頭變數帶這批批號／盒號的劇本
    for (const r of S.runs || []) {
      if (!inW(r.ts) || CMP_RUN_SKIP.has(r.name)) continue;
      const head = (r.lines[0] && r.lines[0].text) || '';
      if (!ids.some(x => head.includes(x))) continue;
      const path = r.path.filter(c => !/^ScenarioEnd/.test(c));
      // 同一支劇本處理不同事件（例如 REPORT_MSG 的 EVENT、FUNCTION_EXECUTION 的 FUNCTION_TYPE）要分開對
      const li = runLI(r), sub = li.EVENT || li.FUNCTION_TYPE || '';
      out.TRACE.push({ key: r.name + (sub ? ' ' + sub : ''), label: '劇本 ' + r.name + (sub ? ' ' + sub.replace(/^EAP_/, '') : ''), val: r.st.k === 'ok' ? '' : r.st.k, ts: r.ts, run: r, dur: r.dur, path, bad: r.st.k === 'fail' });
    }
    // 連續相同的步驟合成一筆（例如每片一次的 CEID 10、WAFER_COUNT）
    for (const s of Object.keys(out)) {
      const a = [];
      for (const x of out[s]) {
        const p = a[a.length - 1];
        if (p && p.key === x.key && p.val === x.val && !x.run) { p.n++; if (x.e) p.evs.push(x.e); continue; }
        a.push(Object.assign(x, { n: 1, off: x.ts - W.base, evs: x.e ? [x.e] : [] }));
      }
      a.forEach((x, k) => { x.gap = k ? x.ts - a[k - 1].ts : null; });
      out[s] = a;
    }
    out.W = W; out.norm = norm;
    return out;
  }

  const cmpPath = p => p.filter(c => !/(^|_)Port[A-D](_|$)|(^|_)P0?\d(_|$)|_LP\d(_|$)/.test(c));

  function lcsAlign(A, B) {
    const n = A.length, m = B.length, dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
      dp[i][j] = A[i].key === B[j].key ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const rows = [];
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && A[i].key === B[j].key) rows.push({ a: A[i++], b: B[j++] });
      else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) rows.push({ a: null, b: B[j++] });
      else rows.push({ a: A[i++], b: null });
    }
    return rows;
  }

  // 這批這個來源在某個時間有沒有 log
  function cmpCovered(src, L, ts) {
    if (src === 'TRACE') return covered(ts);
    if (src === 'SML') return smlCovered(ts);
    const files = new Set(L.events.filter(e => e.src === 'CMD').map(e => e.file));
    const evs = S.ev.filter(e => e.src === 'CMD' && files.has(e.file));
    return evs.length && ts >= evs[0].ts - MIN && ts <= evs[evs.length - 1].ts + MIN;
  }

  function compareLots(L, i, R, j) {
    const a = cmpItems(R, j), b = cmpItems(L, i), res = {};
    for (const s of ['CMD', 'SML', 'TRACE']) {
      let rows = lcsAlign(a[s], b[s]);
      // 順序前後顛倒（例如兩台連動機台誰先回覆）的同一個步驟：把「缺少」和「多出來」配成一對
      for (const r of rows) {
        if (r.a || !r.b) continue;
        const m = rows.find(x => x.a && !x.b && x.a.key === r.b.key);
        if (m) { r.a = m.a; m.dead = true; }
      }
      rows = rows.filter(r => !r.dead);
      // 缺少的步驟「應該發生」的時間：上一個對到的步驟加上成功批的間隔（比直接用進站後幾分鐘準，等待時間不同也不會偏掉）
      let la = null, lb = null;
      for (const r of rows) {
        if (r.a && r.b) { la = r.a; lb = r.b; }
        else if (r.a) r.est = lb ? lb.ts + (r.a.ts - la.ts) : b.W.base + r.a.off;
      }
      const lastB = rows.reduce((k, r, idx) => r.b ? idx : k, -1);
      const att = (L.attempts || [])[i];
      const open = !att ? L.jobEnd == null && L.mvout == null : att.st === 'pending';
      rows.forEach((r, idx) => { r.tail = idx > lastB; });
      for (const r of rows) {
        if (r.a && r.b) {
          // SML 訊息內容逐項比（重複的事件一筆對一筆比）
          if (s === 'SML' && !r.a.key.startsWith('REPLY') && r.a.evs.length && r.b.evs.length) {
            r.issues = []; r.minor = [];
            const k = Math.min(r.a.evs.length, r.b.evs.length, 20);
            for (let q = 0; q < k; q++) {
              const d = smlTreeDiff(smlTree(r.a.evs[q].text), smlTree(r.b.evs[q].text), a.norm, b.norm);
              const tag = k > 1 ? '第 ' + (q + 1) + ' 次：' : '';
              d.major.forEach(x => r.issues.push(Object.assign(x, { inst: tag, ea: r.a.evs[q], eb: r.b.evs[q] })));
              d.minor.forEach(x => r.minor.push(Object.assign(x, { inst: tag })));
            }
          }
          // Trace 劇本內部細項：條件判斷、變數、WebService 回傳、錯誤
          if (s === 'TRACE' && r.a.run && r.b.run) {
            const d = traceRunDiff(r.a.run, r.b.run, a.norm, b.norm);
            r.issues = d.major; r.minor = d.minor; r.tr = true; r.branchAt = d.branchAt;
            // 一邊 warn、一邊正常，但 warn 只是因為 Port／作業站不同走了另一條路：不算結果不同
            if ([r.a.val, r.b.val].sort().join('|') === '|warn' && d.warnExplained && !d.major.length) r.warnOk = true;
          }
          if (r.a.val !== r.b.val && !r.warnOk) {
            r.d = 'value'; r.why = '成功批「' + (r.a.val || '正常') + '」，這批「' + (r.b.val || '正常') + '」';
            if (r.tr && r.issues.length) r.why += '；劇本內容：' + r.issues[0].path + ' ' + r.issues[0].what + '（成功批 ' + r.issues[0].a + '，這批 ' + r.issues[0].b + '）' + (r.issues.length > 1 ? '，共 ' + r.issues.length + ' 處' : '');
          }
          else if (r.a.path && r.b.path && cmpPath(r.a.path).join('>') !== cmpPath(r.b.path).join('>')) {
            // Port 專屬的元件（PortA_…、…_PortB）不同 Port 本來就走不同條，先拿掉再比
            const pa = cmpPath(r.a.path), pb = cmpPath(r.b.path);
            let k = 0; while (k < pa.length && pa[k] === pb[k]) k++;
            r.d = 'path'; r.why = (k ? '在 ' + pa[k - 1] + ' 之後，' : '') + '成功批走 ' + (pa[k] || '（結束）') + '，這批走 ' + (pb[k] || '（結束）');
            // 分岔的原因：分岔點那個元件裡判斷結果相反或回傳不同的地方
            const cause = (r.issues || []).find(x => /判斷結果相反|回傳不同/.test(x.what) && k && x.path.startsWith(pa[k - 1] + '　')) || (r.issues || []).find(x => /判斷結果相反|回傳不同/.test(x.what));
            if (cause) r.why += '；原因：' + cause.path + ' ' + cause.what + '（成功批 ' + cause.a + '，這批 ' + cause.b + '）';
            else if (k && r.branchAt) {
              const br = r.branchAt(pa[k - 1]);
              if (br.a || br.b) r.why += '；' + pa[k - 1] + ' 成功批成立的是 ' + (br.a || '（沒有）') + '，這批成立的是 ' + (br.b || '（沒有）');
            }
          } else if (r.issues && r.issues.length) {
            const x = r.issues[0];
            r.d = 'content'; r.why = x.inst + (x.path || '整則訊息') + ' ' + x.what + '（成功批 ' + x.a + '，這批 ' + x.b + '）' + (r.issues.length > 1 ? '，共 ' + r.issues.length + ' 處' : '') +
              (r.a.n !== r.b.n ? '；次數也不同：成功批 ' + r.a.n + ' 次，這批 ' + r.b.n + ' 次' : '');
          } else if (r.a.n !== r.b.n) { r.d = 'count'; r.why = '成功批 ' + r.a.n + ' 次，這批 ' + r.b.n + ' 次'; }
          else if (r.a.gap != null && r.b.gap != null && r.b.gap > 3 * r.a.gap && r.b.gap - r.a.gap > MIN) { r.d = 'time'; r.why = '和上一步隔 ' + fmtDur(r.b.gap) + '，成功批 ' + fmtDur(r.a.gap); }
          else if (r.a.dur != null && r.b.dur != null && r.b.dur > 3 * r.a.dur && r.b.dur - r.a.dur > 30000) { r.d = 'time'; r.why = '劇本花 ' + fmtDur(r.b.dur) + '，成功批 ' + fmtDur(r.a.dur); }
          else { r.d = 'same'; if (r.warnOk) r.why = '一邊 warn 只是因為 Port／作業站不同走了另一條路，不算差異'; }
        } else if (r.a) {
          r.d = !cmpCovered(s, L, r.est) ? 'nocov' : open && r.tail ? 'notyet' : 'missing';
          r.why = r.d === 'nocov' ? '這批這段時間沒有 ' + CMP_SRC[s] + ' log，無法確認' : r.d === 'notyet' ? '這批還在作業或 log 已結束' : '';
        } else if (s !== 'CMD' && !(s === 'TRACE' ? covered(a.W.base + r.b.off) : smlCovered(a.W.base + r.b.off))) {
          // 參考批那段時間沒有這種 log：沒得比，不算多出來
          r.d = 'nocov'; r.why = '參考批這段時間沒有 ' + CMP_SRC[s] + ' log，無法確認';
        } else {
          r.d = 'extra';
          // 成功批沒有對應的那一筆（例如片數比較多，多出來的 CEID 10、2），內容拿成功批同一種事件的最後一筆來比
          const ref = s === 'SML' && r.b.e && !r.b.key.startsWith('REPLY') ? [...a[s]].reverse().find(x => x.key === r.b.key && x.evs.length) : null;
          if (ref) {
            const d = smlTreeDiff(smlTree(ref.evs[ref.evs.length - 1].text), smlTree(r.b.evs[0].text), a.norm, b.norm);
            r.issues = d.major.map(x => Object.assign(x, { inst: '', ea: ref.evs[ref.evs.length - 1], eb: r.b.evs[0] })); r.minor = d.minor.map(x => Object.assign(x, { inst: '' }));
            if (r.issues.length) { r.d = 'content'; r.why = '成功批的同一種事件比較少次；和它的最後一筆比：' + (r.issues[0].path || '整則訊息') + ' ' + r.issues[0].what + (r.issues.length > 1 ? '，共 ' + r.issues.length + ' 處' : ''); }
          }
        }
        r.off = r.b ? r.b.off : r.a.off;
      }
      res[s] = rows;
    }
    // 第一個不一樣的地方：依這批的時間順序，優先找結果不同／路徑不同／多出來的失敗
    const all = ['CMD', 'SML', 'TRACE'].flatMap(s => res[s].map(r => Object.assign(r, { src: s })));
    // 這批比成功批「好」的不同（成功批有警告、這批正常）排到後面
    const pri = r => r.d === 'value' && !r.b.val && !r.b.bad && !(r.issues && r.issues.length) ? 3 : r.d === 'value' || r.d === 'path' || r.d === 'content' ? 0 : r.d === 'extra' && r.b.bad ? 0 : r.d === 'missing' ? 1 : r.d === 'extra' ? 2 : r.d === 'count' || r.d === 'time' ? 3 : 9;
    const cands = all.filter(r => pri(r) < 9).sort((x, y) => x.off - y.off);
    // 依時間取最早的「結果不同／路徑不同／多出來的失敗／缺少」；都沒有才看次數、時間
    res.first = cands.find(r => pri(r) <= 1) || cands[0] || null;
    res.nDiff = all.filter(r => r.d !== 'same' && r.d !== 'nocov' && r.d !== 'notyet').length;
    res.cov = {
      SML: [smlCovered(b.W.base), smlCovered(a.W.base)], TRACE: [covered(b.W.base) || covered(b.W.hi - MIN), covered(a.W.base) || covered(a.W.hi - MIN)],
    };
    return res;
  }

  // 比對表裡 SML 內容的細節：少報／空值逐項列出；值不同（時間、片號等）收在另一層
  function contentDetail(r) {
    const I = r.issues || [], M = r.minor || [];
    if (!I.length && !M.length) return '';
    const tbl = (list, major) => '<table class="mini"><thead><tr><th>位置</th>' + (major ? '<th>差異</th>' : '') + '<th>成功批</th><th>這批</th></tr></thead><tbody>' +
      list.slice(0, 60).map(x => '<tr><td class="mono small">' + esc(x.inst + (x.path || '整則訊息')) + '</td>' + (major ? '<td class="nowrap"><b style="color:var(--c-fail)">' + esc(x.what) + '</b></td>' : '') +
        '<td class="mono small wrap">' + esc(String(x.a).slice(0, 80)) + '</td><td class="mono small wrap">' + esc(String(x.b).slice(0, 80)) + '</td></tr>').join('') +
      (list.length > 60 ? '<tr><td colspan="4" class="muted small">…還有 ' + (list.length - 60) + ' 處</td></tr>' : '') + '</tbody></table>';
    const raw = !r.tr && I[0] && I[0].ea ? ' <button class="linkbtn small" data-act="ctx" data-id="' + I[0].ea.id + '">成功批原文</button> <button class="linkbtn small" data-act="ctx" data-id="' + I[0].eb.id + '">這批原文</button>' : '';
    if (r.tr) {
      // Trace：每一處都可以點開兩邊那一行
      const btn = (e, t) => e ? '<button class="linkbtn small" data-act="ctx" data-id="' + e.id + '">' + t + '</button>' : '';
      const ttbl = (list, major) => '<table class="mini"><thead><tr><th>元件／項目</th>' + (major ? '<th>差異</th>' : '') + '<th>成功批</th><th>這批</th><th>原文</th></tr></thead><tbody>' +
        list.slice(0, 60).map(x => '<tr><td class="mono small wrap">' + esc(x.path) + '</td>' + (major ? '<td class="nowrap"><b style="color:var(--c-fail)">' + esc(x.what) + '</b></td>' : '') +
          '<td class="mono small wrap">' + esc(String(x.a).slice(0, 120)) + '</td><td class="mono small wrap">' + esc(String(x.b).slice(0, 120)) + '</td><td class="nowrap">' + btn(x.ea, '成功批') + ' ' + btn(x.eb, '這批') + '</td></tr>').join('') +
        (list.length > 60 ? '<tr><td colspan="5" class="muted small">…還有 ' + (list.length - 60) + ' 處</td></tr>' : '') + '</tbody></table>';
      return '<details class="inline"><summary class="small">' + (I.length ? '<b style="color:var(--c-fail)">劇本內容不同 ' + I.length + ' 處</b>' : '') + (I.length && M.length ? '，' : '') +
        (M.length ? '<span class="muted">值不同 ' + M.length + ' 個（批號、片數、時間等，多半正常）</span>' : '') + '</summary>' +
        (I.length ? ttbl(I, true) : '') + (M.length ? '<details class="inline"><summary class="small muted">值不同的項目</summary>' + ttbl(M, false) + '</details>' : '') + '</details>';
    }
    return '<details class="inline"><summary class="small">' + (I.length ? '<b style="color:var(--c-fail)">少報／空值 ' + I.length + ' 處</b>' : '') + (I.length && M.length ? '，' : '') +
      (M.length ? '<span class="muted">值不同 ' + M.length + ' 個（時間、片號等，多半正常）</span>' : '') + '</summary>' +
      (I.length ? tbl(I, true) + raw : '') + (M.length ? '<details class="inline"><summary class="small muted">值不同的項目</summary>' + tbl(M, false) + '</details>' : '') + '</details>';
  }

  // 參考批：同機台、同流程、已出站且流程完整；同 Recipe 優先，Trace／SML 涵蓋情況相同優先，再取時間最近
  function cmpCandidates(L) {
    const eq = [...L.eqps];
    const tcov = covered(L.mvin != null ? L.mvin : L.first);
    // 同一台機台可能做好幾站（例如檢查機做 6365 和 6467），同一站（LOT_OPER）的優先
    return S.lots.filter(R => R.lot !== L.lot && R.status === '已出站' && R.flow.vst === 'ok' && (!eq.length || eq.some(x => R.eqps.has(x))) && R.flow.mode === L.flow.mode)
      .map(R => ({ R, score: (R.oper && R.oper === L.oper ? 0 : 1e14) + (R.recipe === L.recipe ? 0 : 1e13) + (covered(R.mvin != null ? R.mvin : R.first) === tcov ? 0 : 1e12) + Math.abs((R.mvin || R.first) - (L.mvin || L.first)) }))
      .sort((x, y) => x.score - y.score).map(x => x.R);
  }

  function compareCard(L) {
    const C = S.lotView.cmp && S.lotView.cmp.lot === L.vkey ? S.lotView.cmp : (S.lotView.cmp = { lot: L.vkey, ref: null, att: null, all: false });
    const cands = cmpCandidates(L);
    const R = cands.find(x => x.vkey === C.ref) || cands[0];
    const A = L.attempts || [];
    const att = C.att != null && C.att < A.length ? C.att : Math.max(0, A.findIndex((a, i) => a.st === 'missing' && i !== L.mainAttempt) >= 0 ? A.findIndex((a, i) => a.st === 'missing' && i !== L.mainAttempt) : (L.mainAttempt || 0));
    const head = '<div class="flow-head"><h3>和成功批比對　<span class="muted">CMD、SML（CEID）、Trace 劇本逐步對齊</span></h3></div>';
    if (!R) return '<div class="flow">' + head + '<p class="desc">找不到可以比對的成功批（同機台、同流程、已出站且流程完整）。</p></div>';
    const res = compareLots(L, att, R, R.mainAttempt || 0);
    const sel = '<label class="small">參考批 <select id="cmpRef">' + cands.slice(0, 30).map(x => '<option value="' + esc(x.vkey) + '"' + (x === R ? ' selected' : '') + '>' + esc(x.lot) + (x.oper ? ' 站 ' + esc(x.oper) : '') + '　' + fmt(x.mvin || x.first, false) + (x.oper && L.oper && x.oper !== L.oper ? '（不同站）' : '') + (x.recipe === L.recipe ? '' : '（Recipe 不同）') + '</option>').join('') + '</select></label>' +
      (A.length > 1 ? ' <label class="small">這批的 <select id="cmpAtt">' + A.map((a, i) => '<option value="' + i + '"' + (i === att ? ' selected' : '') + '>第 ' + a.n + ' 次上機（' + esc(a.label) + '）</option>').join('') + '</select></label>' : '') +
      ' <label class="small"><input type="checkbox" id="cmpAll"' + (C.all ? ' checked' : '') + '> 也列出相同的步驟</label>';
    const D = { same: ['', '相同'], value: ['missing', '結果不同'], path: ['missing', '劇本路徑不同'], missing: ['missing', '缺少'], extra: ['order', '多出來'], count: ['order', '次數不同'], time: ['order', '花比較久'], content: ['missing', '內容不同'], nocov: ['before', '沒有 log'], notyet: ['pending', '還沒到'] };
    const cell = (x, s) => {
      if (!x) return '<span class="muted">—</span>';
      const link = x.run ? '<button class="linkbtn" data-act="runopen" data-run="' + x.run.id + '">' : '<button class="linkbtn" data-act="ctx" data-id="' + x.id + '">';
      return link + '+' + fmtDur(Math.max(0, x.off)) + '</button>' + (x.n > 1 ? ' ×' + x.n : '') + (x.val ? ' <span class="small' + (x.bad ? '" style="color:var(--c-fail)' : ' muted') + '">' + esc(x.val.slice(0, 80)) + '</span>' : '') +
        (x.run ? ' ' + runBadge(x.run.st) : '');
    };
    const first = res.first;
    const fx = first && (first.b || first.a);
    const summary = first ? '<p class="desc"><b style="color:var(--c-fail)">第一個不一樣的地方：</b>' + esc(CMP_SRC[first.src]) + ' ' + esc(fx.label) + ' — ' + esc(D[first.d][1]) + (first.why ? '：' + esc(first.why) : '') + '</p>' :
      '<p class="desc">' + flowBadge('ok', '和成功批一致') + '</p>';
    const covNote = [];
    for (const s of ['SML', 'TRACE']) {
      const [cb, ca] = res.cov[s];
      if (!cb && !ca) covNote.push('兩批這段時間都沒有 ' + CMP_SRC[s] + '，沒有比對');
      else if (!cb) covNote.push('這批這段時間沒有 ' + CMP_SRC[s] + '，參考批的 ' + CMP_SRC[s] + ' 步驟只列出來參考');
      else if (!ca) covNote.push('參考批那段時間沒有 ' + CMP_SRC[s] + '，建議換一個有 ' + CMP_SRC[s] + ' 的參考批');
    }
    const tables = ['CMD', 'SML', 'TRACE'].map(s => {
      const rows = res[s].filter(r => C.all || r.d !== 'same');
      const nd = res[s].filter(r => r.d !== 'same' && r.d !== 'nocov' && r.d !== 'notyet').length;
      if (!res[s].length) return '';
      return '<details class="scan-detail"' + (nd ? ' open' : '') + '><summary><b>' + CMP_SRC[s] + '</b>　<span class="muted">' + res[s].length + ' 步，' + (nd ? nd + ' 個不同' : '都一樣') + '</span></summary>' +
        (rows.length ? '<div class="tbl-wrap"><table class="mini"><thead><tr><th>步驟</th><th>成功批 ' + esc(R.lot) + '</th><th>這批 ' + esc(L.lot) + '</th><th>差異</th></tr></thead><tbody>' +
          rows.map(r => '<tr' + (r === first ? ' style="outline:2px solid var(--c-fail)"' : '') + '><td class="nowrap">' + esc((r.b || r.a).label) + '</td><td>' + cell(r.a, s) + '</td><td>' + cell(r.b, s) + '</td>' +
            '<td>' + (r.d === 'same' ? '<span class="muted">相同</span>' : flowBadge(D[r.d][0], D[r.d][1])) + (r.why ? ' <span class="small muted">' + esc(r.why) + '</span>' : '') + contentDetail(r) + '</td></tr>').join('') +
          '</tbody></table></div>' : '<p class="muted small">沒有不同的步驟。</p>') + '</details>';
    }).join('');
    return '<div class="flow" id="cmpcard">' + head + '<div class="filters">' + sel + '</div>' + summary +
      '<p class="muted small">比對 ' + esc(R.lot) + ' 第 ' + ((R.mainAttempt || 0) + 1) + ' 次上機' + (A.length > 1 ? '和這批第 ' + (att + 1) + ' 次上機' : '') + '，共 ' + res.nDiff + ' 個不同。時間是從進站（MVIN）開始算；批號、盒號、時間、TID 不比，定時的心跳、燈號、狀態查詢不列入。' +
      (covNote.length ? '<br>' + covNote.map(esc).join('；') : '') + '</p>' + tables + '</div>';
  }

  // 一筆時間屬於第幾次上機（index）
  function attemptOf(L, ts) {
    const A = L.attempts || [];
    let k = 0;
    for (let i = 1; i < A.length; i++) if (ts >= A[i].ts - 500) k = i;
    return k;
  }

  function attemptCard(L) {
    const A = L.attempts || [];
    if (A.length < 2) return '';
    const rows = A.map((a, i) => '<tr class="click" data-act="ctx" data-id="' + a.ev.id + '"><td class="nowrap"><b>第 ' + a.n + ' 次</b>' + (i === L.mainAttempt ? ' <span class="muted small">← 下面看的是這次</span>' : '') + '</td>' +
      '<td class="time">' + fmt(a.ts, false) + '</td><td class="num nowrap">' + (a.gap != null ? fmtDur(a.gap) : '—') + '</td>' +
      '<td class="mono nowrap">' + esc([a.eqp, a.port ? 'P0' + a.port : '', a.cassette].filter(Boolean).join(' / ')) + '</td>' +
      '<td class="nowrap">' + flowBadge(a.st, a.label) + '</td>' +
      '<td class="wrap small">' + (a.failEv ? '<button class="linkbtn" data-act="ctx" data-id="' + a.failEv.id + '">' + fmt(a.failEv.ts, false).slice(-8) + '</button> ' + esc(a.reason) : '') +
      (a.detail ? '<br><b style="color:var(--c-fail)">→ ' + esc(a.detail) + '</b>' : '') + '</td></tr>').join('');
    const nFail = A.filter((a, i) => i !== L.mainAttempt && a.st === 'missing').length;
    return '<div class="flow"><div class="flow-head"><h3>上機紀錄　<span class="muted">同一批上機 ' + A.length + ' 次</span></h3>' +
      flowBadge(nFail ? 'missing' : 'ok', nFail ? '失敗 ' + nFail + ' 次後重上' : '重複上機') + '</div>' +
      '<div class="tbl-wrap"><table class="mini"><thead><tr><th>次數</th><th>進站（MVIN）</th><th class="num">距上一次結束</th><th>機台 / Port / 盒號</th><th>結果</th><th>失敗原因</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="muted small">以每次 MVIN 切開。進站到出站的耗時、流程檢查、晶圓進度、警報都以「第 ' + (L.mainAttempt + 1) + ' 次」為準；失敗那幾次的步驟收在下面「處理紀錄」裡。</p></div>';
  }

  // 所有「發生」的警報；CMD 和 SML 常常記錄同一個警報，同 ALID 5 秒內的 SML 紀錄視為重複
  function lotAlarmPool(ev) {
    const list = ev.filter(e => e.cat === 'alarm' && e.alid).sort((a, b) => a.ts - b.ts);
    const cmd = list.filter(e => e.src === 'CMD');
    return list.filter(e => e.src === 'CMD' || !cmd.some(c => c.alid === e.alid && Math.abs(c.ts - e.ts) <= 5000));
  }

  function groupAlarms(list) {
    const g = new Map();
    for (const a of list) {
      let x = g.get(a.alid);
      if (!x) { x = { alid: a.alid, text: a.altx || a.title, items: [] }; g.set(a.alid, x); }
      x.items.push(a);
    }
    return [...g.values()].sort((a, b) => b.items.length - a.items.length || a.items[0].ts - b.items[0].ts);
  }

  // 批號頁上方：上貨、下貨期間的機台警報（E84 會特別說明）
  function xferAlarmHtml(L) {
    const X = L.xfer || {};
    const part = (name, w, ref, refName) => {
      if (!w || !w.alarms.length) return '';
      const items = w.alarms.map(a => '<button class="linkbtn mono" data-act="ctx" data-id="' + a.id + '">' + fmt(a.ts, false).slice(-8) + '</button> ' +
        esc(a.altx || a.title) + (ref != null ? ' <span class="muted">（' + refName + (a.ts >= ref ? '後 ' : '前 ') + fmtDur(Math.abs(a.ts - ref)) + '）</span>' : '')).join('；');
      return '<li><b>' + name + '</b>：' + items + '</li>';
    };
    const ld = X.load, ul = X.unload;
    const html = part('上貨', ld, L.mvin, '進站') + part('下貨', ul, ul && ul.job ? ul.job.ts : ul && ul.lo, ul && ul.job ? '搬出指令' : '出站');
    if (!html) return '';
    const all = (ld ? ld.alarms : []).concat(ul ? ul.alarms : []);
    const e84 = all.some(a => /E84/i.test(a.altx || a.title || ''));
    return '<div class="desc" style="margin-top:2px"><span class="badge"><i class="dot" style="background:' + CATS.alarm.color + '"></i>上下貨期間的機台警報 ' + all.length + ' 次</span>' +
      '<ul style="margin:4px 0 0;padding-left:20px">' + html + '</ul>' +
      '<span class="muted small">範圍：上貨是' + (ld ? ld.from : '—') + '到進站；下貨是出站到' + (ul ? ul.to : '—') + '（不超過同機台下一批）。' +
      (e84 ? 'E84 是天車和 Load Port 之間的交握訊號，這段時間出現 E84 警報，代表天車放貨或取貨的交握沒有正常完成，原因要看機台和天車系統的紀錄。' : '') +
      '這些警報在進站～出站之外，所以不會列在下面的「作業期間的機台警報」。</span></div>';
  }

  function alarmCard(L) {
    if (!L.alarms.length) return '';
    const rows = L.alarmGroups.map(g => '<tr><td class="mono num">' + esc(g.alid) + '</td><td class="wrap">' + esc(g.text) + '</td><td class="num"><b>' + g.items.length + '</b></td>' +
      '<td class="wrap">' + g.items.slice(0, 12).map(a => '<button class="linkbtn mono" data-act="ctx" data-id="' + a.id + '">' + fmt(a.ts, false).slice(-8) + '</button>').join(' ') +
      (g.items.length > 12 ? ' <span class="muted">…還有 ' + (g.items.length - 12) + ' 次</span>' : '') + '</td></tr>').join('');
    return '<div class="flow"><div class="flow-head"><h3>作業期間的機台警報　<span class="muted">' + esc([...L.eqps].join(', ')) + '，' +
      (L.mvin != null ? '進站' : '第一筆紀錄') + '到' + (L.mvout != null ? '出站' : '最後一筆紀錄') + '之間</span></h3>' +
      '<span class="badge"><i class="dot" style="background:' + CATS.alarm.color + '"></i>' + L.alarms.length + ' 次 / ' + L.alarmGroups.length + ' 種</span></div>' +
      '<div class="tbl-wrap"><table><thead><tr><th class="num">ALID</th><th>警報內容</th><th class="num">次數</th><th>發生時間（點時間看前後 30 秒）</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="muted small">警報本身不帶批號，這裡是依時間和機台對應的。同一時間機台上只有這一批時才準確。</p></div>';
  }

  /* ---------- 開門掃片（SEMI E87 Carrier / Slot Map 確認） ----------
     1. EAP 送 S3F17 ProceedWithCarrier（不帶屬性）：確認盒號，允許機台夾盒、開門
     2. 機台掃片，送 S6F11 CEID 87543：每一格的狀態（1 空、3 有片；E87 另有 0 未定義、2 有東西、4 疊片、5 斜插）
     3. EAP 呼叫 SlotMapCompareService 和 MES 片數比對（Trace）
     4. EAP 再送 S3F17 ProceedWithCarrier，帶 SlotMap、片數、每格的批號與片號 */
  const SLOT_ST = { '0': ['?', '未定義'], '1': ['', '空'], '2': ['!', '有東西'], '3': ['■', '有片'], '4': ['✕', '疊片'], '5': ['✕', '斜插'] };

  function u1List(text, from) {
    const s = text.slice(from);
    // 至少 3 格才算 Slot Map，避免抓到前面 Port、狀態那種短清單
    const m = s.match(/<L \[(\d+)\][^\n]*\n((?:\s*<U1 \[1\] \d+>[^\n]*\n?){3,})/);
    return m ? [...m[2].matchAll(/<U1 \[1\] (\d+)>/g)].map(x => x[1]) : null;
  }

  function parseS3F17(e) {
    const t = e.text, g = re => (t.match(re) || [])[1];
    const r = { ev: e, carrier: g(/'([^']*)'>\s*\/\*\s*Name=CARRIERID/), action: g(/'(\w+)'>\s*\/\*\s*Name=CARRIERACTION/), ptn: g(/<U1 \[1\] (\d+)>\s*\/\*\s*Name=PTN/) };
    const sm = t.indexOf("'SlotMap'");
    if (sm >= 0) r.slotMap = u1List(t, sm);
    r.count = g(/'SubstrateCount'>[^\n]*\n\s*<U\d \[1\] (\d+)>/);
    const cm = t.indexOf("'CONTENTMAP'");
    if (cm >= 0) {
      const vals = [...t.slice(cm + 12).matchAll(/<A \[\d+\]\s*(?:'([^']*)')?\s*>/g)].map(x => x[1] || '');
      r.content = [];
      for (let i = 0; i + 1 < vals.length; i += 2) r.content.push([vals[i], vals[i + 1]]);
    }
    const ack = (S.tidIdx.get(e.tid) || []).find(x => x.src === 'SML' && x.tag === 'S3F18' && Math.abs(x.ts - e.ts) < 10000);
    if (ack) { r.ack = (ack.text.match(/<U1 \[1\] (\d+)>/) || [])[1]; r.ackEv = ack; }
    return r;
  }

  function smlCovered(ts) { return S.files.some(f => f.on && f.info.type === 'SML' && ts >= f.info.start - 60000 && ts <= f.info.end + 60000); }

  function findScans(L) {
    const boxes = new Set(L.cassettes);
    const lo = L.first - 15 * MIN, hi = L.last + 5 * MIN;
    const s3 = S.ev.filter(e => e.src === 'SML' && e.tag === 'S3F17' && e.ts >= lo && e.ts <= hi).map(parseS3F17)
      .filter(x => x.action === 'ProceedWithCarrier' && boxes.has(x.carrier));
    const out = [];
    for (const first of s3.filter(x => !x.slotMap)) {
      const second = s3.find(x => x.slotMap && x.carrier === first.carrier && x.ev.ts > first.ev.ts && x.ev.ts - first.ev.ts < 30 * MIN);
      const end = second ? second.ev.ts : first.ev.ts + 10 * MIN;
      const scanEv = S.ev.find(e => e.src === 'SML' && e.ceid === '87543' && e.ts >= first.ev.ts && e.ts <= end &&
        (e.text.match(/<L \[3\][^\n]*\n\s*<U1 \[1\] (\d+)>/) || [])[1] === first.ptn);
      const scan = scanEv ? { ev: scanEv, slots: u1List(scanEv.text, scanEv.text.indexOf('<L [3]') + 6) } : null;
      const cmpEv = scanEv && S.ev.find(e => e.src === 'TRACE' && e.component === 'WS_WaferSlotCompare' && e.ts >= scanEv.ts - 1000 && e.ts <= end + 2000);
      let cmp = null;
      if (cmpEv) {
        const t = cmpEv.text, g = re => (t.match(re) || [])[1];
        cmp = { ev: cmpEv, ret: g(/執行後回傳:\s*(\S+)/), mes: g(/名稱: WaferSlot, 型態: STRING, 值: "(\d+)"/), msg: (g(/名稱: message, 型態: STRING, 內容: "([^"]*)/) || '').trim(),
          byCount: g(/CheckSlotCount, 型態: BOOLEAN, 值: (\w+)/), byLoc: g(/CheckSlotLocation, 型態: BOOLEAN, 值: (\w+)/) };
      }
      out.push({ first, second, scan, cmp });
    }
    return out;
  }

  /* ---------- 每片詳細：片號、刻號 ----------
     MES 片號清單：Trace GET_LOT_INFO / MVIN 的 out_WaferIDList
     EAP 指定：第 2 次 S3F17 的 CONTENTMAP（每格的批號、片號）
     機台回報：SML CEID 2 的 SubstrateInformation（SubstrateID、SlotNumber、ScribeID 刻號）
     讀到的刻號：CMD REMOTE_COMMAND_SEND SubStrateReading（Parameter1 = 批號.Slot，Parameter3 = 讀到的刻號） */
  function lotReads(L) {
    return S.ev.filter(e => e.src === 'CMD' && e.tag === 'REMOTE_COMMAND_SEND' && (e.data || {}).EVENT === 'SubStrateReading' &&
      String(e.data.Parameter1 || '').replace(/\.\d+$/, '') === L.lot)
      .map(e => ({ slot: +String(e.data.Parameter1).split('.').pop(), id: e.data.Parameter3 || '', where: e.data.Parameter2 || '', ts: e.ts, ev: e }));
  }
  function lotSubstrates(L) {
    const lo = L.first - 5 * MIN, hi = L.last + 5 * MIN;
    return S.ev.filter(e => e.src === 'SML' && String(e.ceid) === '2' && e.ts >= lo && e.ts <= hi && e.text.includes("'CJ-" + L.lot + "'")).map(e => {
      const g = k => (e.text.match(new RegExp("'" + k + "'>[^\\n]*\\n\\s*<\\w+ \\[\\d+\\]\\s*'?([^'>]*)'?>")) || [])[1] || '';
      return { slot: +g('SlotNumber') || null, id: g('SubstrateID'), scribe: g('ScribeID'), ts: e.ts, ev: e };
    });
  }
  function mesWaferList(L, ref) {
    const lo = L.first - 20 * MIN, hi = (L.jobStart != null ? L.jobStart : L.last) + MIN;
    const c = S.ev.filter(e => e.src === 'TRACE' && e.ts >= lo && e.ts <= hi && /out_WaferIDList, 型態: STRING, 內容: "[^"]+"/.test(e.text))
      .map(e => ({ ev: e, ids: e.text.match(/out_WaferIDList, 型態: STRING, 內容: "([^"]+)"/)[1].split('|') }));
    return c.reverse().find(x => ref.some(id => x.ids.includes(id))) || null;
  }

  function waferDetail(L, sc) {
    const second = sc && sc.second, scan = sc && sc.scan;
    const content = (second && second.content) || [];
    const subs = lotSubstrates(L), reads = lotReads(L);
    const ref = content.map(c => c[1]).filter(Boolean).concat(subs.map(s => s.id));
    const mes = mesWaferList(L, ref);
    const slots = (scan && scan.slots) || (second && second.slotMap) || [];
    const n = Math.max(slots.length, ...subs.map(s => s.slot || 0), ...reads.map(r => r.slot || 0), 0);
    if (!n) return '';
    const rows = [];
    let issues = 0;
    for (let i = 1; i <= n; i++) {
      const st = slots[i - 1], c = content[i - 1] || [], sub = subs.find(s => s.slot === i), rd = reads.find(r => r.slot === i);
      if ((!st || st === '1') && !c[1] && !sub && !rd) continue;
      const want = c[1] || '';
      const chk = [];
      if (st && st !== '1' && st !== '3') chk.push('掃片異常');
      if (st === '3' && !want && second) chk.push('有片但沒有指定片號');
      if (mes && want && !mes.ids.includes(want)) chk.push('不在 MES 清單');
      if (sub && want && sub.id && sub.id !== want) chk.push('機台回報片號不同');
      if (mes && rd && rd.id && !mes.ids.includes(rd.id) && mes.ids.some(x => /^[A-Z]{2}\d/.test(x))) chk.push('刻號不在 MES 清單');
      issues += chk.length ? 1 : 0;
      const s = st ? (SLOT_ST[st] || ['?', '代碼 ' + st]) : null;
      const t = sub || rd;
      rows.push('<tr><td class="num">' + i + '</td><td>' + (s ? esc(s[1]) : '<span class="muted">—</span>') + '</td>' +
        '<td class="mono">' + esc(c[0] || '—') + '</td><td class="mono">' + esc(want || '—') + '</td>' +
        '<td class="mono">' + (sub ? esc(sub.id || '—') : '<span class="muted">—</span>') + '</td>' +
        '<td class="mono">' + (rd ? esc(rd.id) + ' <span class="muted small">' + esc(rd.where) + '</span>' : sub ? (sub.scribe ? esc(sub.scribe) : '<span class="muted">空白</span>') : '<span class="muted">—</span>') + '</td>' +
        '<td class="time">' + (t ? '<button class="linkbtn" data-act="ctx" data-id="' + t.ev.id + '">' + fmt(t.ts, false).slice(-8) + '</button>' : '<span class="muted">—</span>') + '</td>' +
        '<td>' + (chk.length ? flowBadge('missing', chk.join('、')) : (want && (mes || sub)) ? flowBadge('ok', '一致') : '<span class="muted small">沒有可比對的資料</span>') + '</td></tr>');
    }
    const link = (ev, label) => ev ? '<button class="linkbtn" data-act="ctx" data-id="' + ev.id + '">' + label + ' ' + fmt(ev.ts, false).slice(-8) + '</button>' : '';
    const raws = sc ? [link(sc.first && sc.first.ev, '第 1 次 S3F17'), link(sc.first && sc.first.ackEv, 'S3F18'), link(scan && scan.ev, '掃片 CEID 87543'), link(sc.cmp && sc.cmp.ev, '片數比對'),
      link(second && second.ev, '第 2 次 S3F17'), link(second && second.ackEv, 'S3F18')].filter(Boolean).join('　') : '';
    return '<details class="scan-detail"' + (issues ? ' open' : '') + '><summary>展開每片詳細結果（片號、刻號）　<span class="muted">' + rows.length + ' 片' +
      (issues ? '，<b style="color:var(--c-fail)">' + issues + ' 片有問題</b>' : sc ? '，全部一致' : '') + '</span></summary>' +
      '<div class="tbl-wrap"><table class="mini"><thead><tr><th class="num">格</th><th>掃片</th><th>批號（EAP 指定）</th><th>片號（EAP 指定）</th><th>機台回報片號</th><th>刻號</th><th>時間</th><th>檢查</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>' +
      '<p class="muted small">EAP 指定：第 2 次 ProceedWithCarrier 的 CONTENTMAP。機台回報：每片完成時 CEID 2 的 SubstrateID。刻號：CEID 2 的 ScribeID（這台機台送空白），或 CMD SubStrateReading 讀到的刻號。' +
      (mes ? 'MES 片號清單（' + link(mes.ev, 'Trace') + '）：' + esc(mes.ids.join(', ')) + '。' : '') + '</p>' +
      (raws ? '<p class="small">原始訊息：' + raws + '</p>' : '') + '</details>';
  }

  function scanCard(L) {
    const scans = findScans(L);
    if (!scans.length) {
      const has = smlCovered(L.mvin != null ? L.mvin : L.first);
      return '<div class="flow"><div class="flow-head"><h3>開門掃片</h3></div><p class="muted small" style="margin:0">' +
        (has ? '這段時間的 SML 裡找不到這個盒子的 ProceedWithCarrier（S3F17），可能在 log 開始前就上機了。'
          : '沒有 SML 檔涵蓋這個批號的上機時間，查不到開門掃片結果（掃片結果在 SML 的 S6F11 CEID 87543）。') + '</p>' + waferDetail(L, null) + '</div>';
    }
    return scans.map(sc => {
      const { first, second, scan, cmp } = sc;
      const ackTxt = x => x && x.ack != null ? (x.ack === '0' ? 'ACK=0 接受' : 'ACK=' + x.ack + ' 被拒絕') : '沒有回覆紀錄';
      const ackOk = x => x && x.ack === '0';
      const slots = (scan && scan.slots) || (second && second.slotMap) || [];
      const content = (second && second.content) || [];
      const occ = slots.filter(v => v === '3').length;
      const bad = slots.filter(v => v !== '1' && v !== '3').length;
      const mismatch = scan && second && second.slotMap && scan.slots && scan.slots.join() !== second.slotMap.join();
      const cmpOk = cmp && /^true$/i.test(cmp.ret);
      const allOk = ackOk(first) && second && ackOk(second) && scan && !bad && (!cmp || cmpOk) && !mismatch;
      const cells = slots.map((v, i) => {
        const s = SLOT_ST[v] || ['?', '代碼 ' + v];
        const c = content[i] || [];
        return '<div class="slot s' + esc(v) + '" title="第 ' + (i + 1) + ' 格：' + s[1] + (c[1] ? '　' + c[0] + ' / ' + c[1] : '') + '">' +
          '<span class="sn">' + (i + 1) + '</span><span class="sv">' + (s[0] ? s[0] + ' ' : '') + s[1] + '</span>' + (c[1] ? '<span class="sw mono">' + esc(c[1]) + '</span>' : '') + '</div>';
      }).join('');
      const step = (n, label, ev, detail, ok) => '<div class="scan-step"><span class="idx">' + n + '</span><b>' + label + '</b>' +
        (ev ? '<button class="linkbtn mono" data-act="ctx" data-id="' + ev.id + '">' + fmt(ev.ts) + '</button>' : '<span class="muted">—</span>') +
        '<span>' + (ok === true ? '<b class="fi">✓</b> ' : ok === false ? '<b class="fi" style="color:var(--c-fail)">✕</b> ' : '') + detail + '</span></div>';
      return '<div class="flow"><div class="flow-head"><h3>開門掃片　<span class="muted">盒號 ' + esc(first.carrier) + '，Port ' + esc(first.ptn) + '</span></h3>' +
        flowBadge(allOk ? 'ok' : 'missing', allOk ? '正常' : '有異常或資料不完整') + '</div>' +
        step(1, '確認盒號（第 1 次 ProceedWithCarrier）', first.ev, esc(ackTxt(first)), ackOk(first)) +
        step(2, '機台掃片（CEID 87543）', scan && scan.ev, scan ? esc(slots.length + ' 格，' + occ + ' 片有片' + (bad ? '，' + bad + ' 格異常（疊片／斜插等）' : '')) : '找不到掃片結果', scan ? !bad : false) +
        step(3, 'EAP 和 MES 比對片數', cmp && cmp.ev, cmp ? esc((cmp.msg || ('回傳 ' + cmp.ret)) + (cmp.byLoc && !/^true$/i.test(cmp.byLoc) ? '（只比對片數，沒有比對位置）' : '')) :
          '<span class="muted">沒有 Trace 紀錄</span>', cmp ? cmpOk : undefined) +
        step(4, '確認 Slot Map（第 2 次 ProceedWithCarrier）', second && second.ev, second ? esc(ackTxt(second) + '，片數 ' + (second.count || '—') + (mismatch ? '，⚠ 和掃片結果不一致' : '')) : '找不到', second ? ackOk(second) && !mismatch : false) +
        (cells ? '<div class="slots">' + cells + '</div>' : '') +
        '<p class="muted small">格子內容來自掃片結果，片號來自第 2 次 ProceedWithCarrier 的 CONTENTMAP。點時間可到時間軸看原文。</p>' + waferDetail(L, sc) + '</div>';
    }).join('');
  }

  /* ---------- 標準流程檢查 ----------
     兩種流程都是從真實 log 整理出來的：
     自動派工（E0185179，以 63TZPW 為例）：派工系統送 PRE_RUN_CHECK 開始
     人工上機（E0174789，10/27 的 12 批都一樣）：RTD 不是 AUTO，盒子人工放上去，從 MVIN 開始
     只比對 CMD log 裡帶有批號的紀錄（DEMAND_PROD、FOUP_REMOVE 等不帶批號，不列入） */
  const FLOWS = {
    auto: { label: '自動派工', steps: [
      { k: 'PRE_RUN_CHECK', n: '派工檢查' },
      { k: 'PRE_RUN_CHECK_RESULT', n: '檢查結果回覆' },
      { k: 'MVIN', n: '進站' },
      { k: 'COMPARE_SCENARIO', n: '情境比對' },
      { k: 'ECS_COMPARE', n: '機台常數比對' },
      { k: 'RMSI_COMPARE', n: 'Recipe 比對' },
      { k: 'JOB_START', n: '作業開始' },
      { k: 'JOB_END', n: '作業結束' },
      { k: 'MVOUT', n: '出站' },
      { k: 'TAKE_OUT_FOUP', n: '退盒' },
    ] },
    manual: { label: '人工上機', steps: [
      { k: 'MVIN', n: '進站' },
      { k: 'COMPARE_SCENARIO', n: '情境比對' },
      { k: 'RMSI_COMPARE', n: 'Recipe 比對' },
      { k: 'JOB_START', n: '作業開始' },
      { k: 'JOB_END', n: '作業結束' },
      { k: 'MVOUT', n: '出站' },
      { k: 'CASSETTE_FUNCTION', n: '換盒' },
      { k: 'WAFER_COUNT', n: '片數回報' },
    ] },
  };
  const FLOW_ST = {
    ok: { icon: '✓', label: '完成' },
    fail: { icon: '!', label: '有失敗', color: 'var(--c-alarm)' },
    missing: { icon: '✕', label: '缺少', color: 'var(--c-fail)' },
    order: { icon: '↕', label: '順序不對', color: 'var(--c-error)' },
    pending: { icon: '…', label: '還沒到' },
    before: { icon: '–', label: 'log 未涵蓋' },
    na: { icon: '–', label: '這台不做' },
    notrace: { icon: '–', label: '只有 CMD 有記' },
    auto: { icon: '⇅', label: '天車' },
    manual: { icon: '✋', label: '人工' },
  };

  const CMD_ONLY_STEP = new Set(['PRE_RUN_CHECK_RESULT']);
  function stepKey(e) {
    if (e.tag === 'JOB_STATUS') { const s = e.data && e.data.JOB_STATUS; return s === 'JOB_START' || s === 'JOB_END' ? s : null; }
    return e.tag;
  }

  function checkFlow(L) {
    // 不帶批號、但盒號相同而且不會是別批的紀錄（例如退盒 TAKE_OUT_FOUP 只帶盒號）也算這批的步驟
    const loose = (L.loose || []).filter(x => x.how === '盒號相同' && !x.amb).map(x => x.e);
    const evs = L.events.concat(loose).sort((a, b) => a.ts - b.ts).map(e => ({ e, k: stepKey(e) }));
    // log 開始前就上機的批號看不到 PRE_RUN_CHECK，所以退盒、機台常數比對也算自動派工的特徵（只看帶批號的紀錄判斷流程類型）
    // 看不到開頭（log 開始前就進站）時，盒號相同的退盒也算自動派工的特徵
    const noStart = !L.events.some(e => e.tag === 'MVIN' || e.tag === 'PRE_RUN_CHECK');
    const mode = L.events.some(e => { const k = stepKey(e); return k === 'PRE_RUN_CHECK' || k === 'TAKE_OUT_FOUP' || k === 'ECS_COMPARE'; }) ||
      (noStart && loose.some(e => stepKey(e) === 'TAKE_OUT_FOUP')) ? 'auto' : 'manual';
    const tpl = FLOWS[mode].steps;
    const firstJob = evs.findIndex(x => x.k === 'JOB_START');
    let cur = 0;
    const steps = tpl.map(s => {
      const idx = [];
      evs.forEach((x, i) => { if (x.k === s.k) idx.push(i); });
      let at = -1;
      if (s.k === 'MVIN') {
        // 重新上機時會有好幾次 MVIN：取作業開始前的最後一次
        const c = idx.filter(i => i >= cur && (firstJob < 0 || i < firstJob));
        at = c.length ? c[c.length - 1] : idx.find(i => i >= cur) ?? -1;
      } else at = idx.find(i => i >= cur) ?? -1;
      const failed = idx.some(i => evs[i].e.cat === 'fail');
      const r = { k: s.k, n: s.n, count: idx.length, failed, ev: at >= 0 ? evs[at].e : (idx.length ? evs[idx[0]].e : null) };
      if (at >= 0) { r.st = failed ? 'fail' : 'ok'; cur = at; }
      else r.st = idx.length ? 'order' : 'unk';
      return r;
    });
    // 沒找到的步驟：後面還有完成的 → 缺少；第一個完成步驟之前 → log 未涵蓋；後面都沒有 → 還沒到
    const firstOk = steps.findIndex(s => s.st === 'ok' || s.st === 'fail');
    let lastOk = -1;
    steps.forEach((s, i) => { if (s.st === 'ok' || s.st === 'fail') lastOk = i; });
    // 這台機台的 CMD 裡完全沒出現過的步驟（例如 E0194458 不做 ECS_COMPARE）：這台本來就不做，不算缺少
    const machTags = L.mach && S.machTags ? S.machTags.get(L.mach) : null;
    steps.forEach((s, i) => {
      if (s.st !== 'unk') return;
      if (machTags && !machTags.has(s.k)) { s.st = 'na'; return; }
      // EAP 回給派工系統的檢查結果（CMD 的 REPLY）不是劇本，Trace 不會記；派工檢查是從 Trace 補的就看不到
      if (CMD_ONLY_STEP.has(s.k) && L.events.some(e => e.synth === 'Trace' && e.tag === 'PRE_RUN_CHECK')) { s.st = 'notrace'; return; }
      s.st = i < firstOk ? 'before' : i < lastOk ? 'missing' : 'pending';
    });
    let prev = null;
    for (const s of steps) {
      if ((s.st === 'ok' || s.st === 'fail') && s.ev) { s.gap = prev != null ? s.ev.ts - prev : null; prev = s.ev.ts; }
    }
    const n = st => steps.filter(s => s.st === st).length;
    const retries = Math.max(0, (L.attempts || []).length - 1);
    const runFail = evs.filter(x => x.k === 'RUN_FAIL').length;
    const bad = n('missing') + n('order') + n('fail');
    let verdict, vst;
    if (bad) { vst = n('missing') ? 'missing' : n('order') ? 'order' : 'fail';
      verdict = [n('missing') && '缺 ' + n('missing') + ' 步', n('order') && n('order') + ' 步順序不對', n('fail') && n('fail') + ' 步有失敗'].filter(Boolean).join('、'); }
    else if (n('before')) { vst = 'before'; verdict = '只有後半段'; }
    else if (n('pending')) { vst = 'pending'; verdict = '進行中或 log 結束'; }
    else { vst = 'ok'; verdict = '完整'; }
    return { mode, label: FLOWS[mode].label, steps, retries, runFail, verdict, vst, bad };
  }

  function flowBadge(st, text) {
    const s = FLOW_ST[st];
    return '<span class="badge flow-' + st + '"><b class="fi"' + (s.color ? ' style="color:' + s.color + '"' : '') + '>' + s.icon + '</b>' + esc(text || s.label) + '</span>';
  }

  function flowCard(L) {
    const F = L.flow;
    const boxes = F.steps.map((s, i) => {
      const s2 = FLOW_ST[s.st];
      const clickable = s.ev ? ' click" data-act="ctx" data-id="' + s.ev.id : '';
      return (i ? '<span class="flow-arrow" aria-hidden="true">→</span>' : '') +
        '<div class="flow-step st-' + s.st + clickable + '"' + (s2.color ? ' style="--st:' + s2.color + '"' : '') + ' title="' + esc(s.k) + (s.count > 1 ? '（出現 ' + s.count + ' 次）' : '') + '">' +
        '<div class="flow-n"><span class="idx">' + (i + 1) + '</span>' + esc(s.n) + '</div>' +
        '<div class="flow-k mono">' + esc(s.k) + '</div>' +
        '<div class="flow-t">' + ((s.st === 'ok' || s.st === 'fail') ? fmt(s.ev.ts, false).slice(-8) + (s.gap != null ? '<span class="muted">　+' + fmtDur(s.gap) + '</span>' : '') :
          s.st === 'order' ? '出現在 ' + fmt(s.ev.ts, false).slice(-8) : '—') + '</div>' +
        '<div class="flow-s"><b class="fi"' + (s2.color ? ' style="color:' + s2.color + '"' : '') + '>' + s2.icon + '</b>' + s2.label +
        (s.ev && s.ev.synth && (s.st === 'ok' || s.st === 'fail') ? ' <span class="muted small" title="CMD 沒有這筆，用 ' + s.ev.synth + ' 補上">來自 ' + s.ev.synth + '</span>' : '') + '</div>' +
        (s.k === 'MVOUT' && L.ato ? '<div class="flow-ato" title="' + esc((ATO_ST[L.ato.st] || ATO_ST.unk)[1] + (L.ato.msg ? '：' + L.ato.msg : '')) + '">' + atoBadge(L.ato) + '</div>' : '') + '</div>';
    }).join('');
    const notes = [];
    if (L.ato) notes.push({ html: '自動出帳（Auto Track Out）：' + atoLine(L.ato) });
    if (F.retries) notes.push('進站 ' + (F.retries + 1) + ' 次（' + (F.runFail ? '有 ' + F.runFail + ' 筆 RUN_FAIL，' : '') + '中斷後重新上機），比對的是第 ' + ((L.mainAttempt || 0) + 1) + ' 次，詳見上面「上機紀錄」');
    if (L.fromTrace) notes.push('沒有這段時間的 CMD log，這批的步驟是從 Trace 劇本開頭帶入的 CMD 內容整理的（和 CMD 記的是同一筆指令），步驟上標「來自 Trace」');
    else if (L.supplemented && L.supplemented.length) notes.push('CMD 沒有記到部分步驟（例如 CMD 檔比較早結束），已用 ' + L.supplemented.join('、') + ' 補上，步驟上標「來自 …」');
    if (F.steps.some(s => s.st === 'before')) notes.push('這個批號在 log 開始前就已經在處理，前面的步驟看不到');
    if (F.steps.some(s => s.st === 'pending')) notes.push('後面的步驟還沒出現：可能還在作業，或 log 在這之前就結束了');
    return '<div class="flow"><div class="flow-head"><h3>流程檢查　<span class="muted">依「' + esc(F.label) + '」標準流程比對</span></h3>' + flowBadge(F.vst, F.verdict) + '</div>' +
      '<div class="flow-steps">' + boxes + '</div>' +
      (notes.length ? '<ul class="flow-notes">' + notes.map(t => '<li>' + (t.html || esc(t)) + '</li>').join('') + '</ul>' : '') +
      '<p class="muted small">點有時間的步驟可到時間軸看前後 30 秒。只比對帶批號的 CMD 紀錄，要貨（DEMAND_PROD）和盒子移走（FOUP_REMOVE）不帶批號，不在這裡檢查。</p></div>';
  }

  // 盒號（CASSETTEID）：每個盒子經手過哪些批次、有幾筆紀錄
  function buildBoxes(ev) {
    const m = new Map();
    for (const e of ev) {
      if (!e.cassette) continue;
      let B = m.get(e.cassette);
      if (!B) { B = { box: e.cassette, n: 0, lots: new Set(), ports: new Set(), fails: 0, first: e.ts, last: e.ts }; m.set(e.cassette, B); }
      B.n++;
      B.last = e.ts;
      if (e.lot) B.lots.add(e.lot);
      if (e.port) B.ports.add(e.port);
      if (e.cat === 'fail') B.fails++;
    }
    return m;
  }

  function normTitle(s) {
    return String(s)
      .replace(/TID[=:]\s*\d+/g, 'TID=#')
      .replace(/\(還有\d+個/g, '(還有#個')
      .replace(/\b(?=[0-9A-Z_]*\d)[0-9A-Z]{14,}\b/g, '#')
      .slice(0, 260);
  }

  function buildGroups(ev) {
    const m = new Map();
    for (const e of ev) {
      if (!e.cat) continue;
      const title = normTitle(e.title);
      const key = e.cat + '|' + e.src + '|' + e.tag + '|' + title;
      e._g = key;
      let g = m.get(key);
      if (!g) { g = { key, cat: e.cat, src: e.src, tag: e.tag, title, items: [] }; m.set(key, g); }
      g.items.push(e);
    }
    return [...m.values()].sort((a, b) => b.items.length - a.items.length || CAT_ORDER.indexOf(a.cat) - CAT_ORDER.indexOf(b.cat));
  }

  function buildScenarios(ev) {
    const m = new Map();
    const get = tag => { let s = m.get(tag); if (!s) { s = { tag, durs: [], maxEv: null, timeout: 0, warn: 0, error: 0 }; m.set(tag, s); } return s; };
    for (const e of ev) {
      if (e.src !== 'TRACE') continue;
      if (e.dur != null) {
        const s = get(e.tag);
        s.durs.push(e.dur);
        if (!s.maxEv || e.dur > s.maxEv.dur) s.maxEv = e;
      }
      if (e.cat === 'timeout' || e.cat === 'warn' || e.cat === 'error') get(e.tag)[e.cat]++;
    }
    const out = [...m.values()];
    for (const s of out) {
      const d = s.durs.slice().sort((a, b) => a - b);
      s.n = d.length;
      s.avg = d.length ? Math.round(d.reduce((a, b) => a + b, 0) / d.length) : null;
      s.p95 = d.length ? d[Math.min(d.length - 1, Math.ceil(d.length * 0.95) - 1)] : null;
      s.max = d.length ? d[d.length - 1] : null;
    }
    return out;
  }

  /* ================= 繪製：分頁切換 ================= */

  function render() {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
    const v = $('#view');
    if (!S.files.length) { v.innerHTML = ''; return; }
    if (S.tab === 'overview') v.innerHTML = viewOverview();
    else if (S.tab === 'anomaly') v.innerHTML = viewAnomaly();
    else if (S.tab === 'lots') v.innerHTML = viewLots();
    else if (S.tab === 'timeline') { v.innerHTML = viewTimelineShell(); renderTimelineResults(); }
    else if (S.tab === 'scenario') v.innerHTML = viewScenario();
    else if (S.tab === 'transfer') v.innerHTML = viewTransfer();
    if (S.tab === 'overview') drawOverviewCharts();
  }

  /* ================= 總覽 ================= */

  function viewOverview() {
    const cnt = {};
    for (const e of S.ev) if (e.cat) cnt[e.cat] = (cnt[e.cat] || 0) + 1;
    const tiles = ['<div class="tile static"><div class="k">事件總數</div><div class="v">' + num(S.ev.length) + '</div></div>']
      .concat(CAT_ORDER.map(c => '<button class="tile" data-act="tlcat" data-cat="' + c + '"><div class="k"><i class="dot" style="background:' +
        CATS[c].color + '"></i>' + CATS[c].label + '</div><div class="v">' + num(cnt[c] || 0) + '</div></button>'));

    const days = [...new Set(S.ev.map(e => fmtDay(e.ts)))];
    const dayOpts = '<option value="">全部日期</option>' + days.map(d => '<option' + (d === S.chartDay ? ' selected' : '') + '>' + d + '</option>').join('');

    const files = S.files.map((f, i) => {
      const I = f.info;
      const an = f.events.reduce((n, e) => n + (e.cat ? 1 : 0), 0);
      return '<tr class="' + (f.on ? '' : 'off') + '">' +
        '<td><input type="checkbox" data-file="' + i + '"' + (f.on ? ' checked' : '') + (I.type ? '' : ' disabled') + ' aria-label="納入分析"></td>' +
        '<td class="mono wrap" title="' + esc(I.path) + '">' + esc(I.name) + '</td>' +
        '<td>' + (I.type ? srcTag(I.type) : '<span class="muted">無法辨識</span>') + '</td>' +
        '<td>' + I.encoding + '</td>' +
        '<td class="time">' + fmtRange(I.start, I.end) + '</td>' +
        '<td class="num">' + num(I.lines) + '</td><td class="num">' + num(I.events) + '</td><td class="num">' + num(an) + '</td>' +
        '<td class="mono">' + esc(I.eqps.join(', ') || '—') + '</td>' +
        '<td class="num">' + fmtSize(I.size) + '</td></tr>';
    }).join('');

    return '<div class="tiles">' + tiles.join('') + '</div>' +
      '<div class="card"><div class="card-head"><div><h2>異常隨時間分布</h2>' +
      '<p class="desc">點一根長條，可到時間軸看那段時間的異常明細。</p></div>' +
      '<div class="chart-controls"><label for="chartDay">日期</label><select id="chartDay">' + dayOpts + '</select></div></div>' +
      '<div class="legend" id="trendLegend"></div><div class="chart" id="trend"></div></div>' +
      '<div class="card"><h2>各類 log 涵蓋時段</h2>' +
      '<p class="desc">三種 log 只有在時間重疊的時段才能互相對照（例如 CMD 的警報對到 SML 的 S5F1）。</p>' +
      '<div class="chart" id="cover"></div><div id="overlap"></div></div>' +
      '<div class="card"><h2>已載入的檔案</h2><p class="desc">取消勾選可把該檔案排除在所有分析之外。</p>' +
      '<div class="tbl-wrap"><table><thead><tr><th>納入</th><th>檔名</th><th>類型</th><th>編碼</th><th>時間範圍</th>' +
      '<th class="num">行數</th><th class="num">事件</th><th class="num">異常</th><th>機台</th><th class="num">大小</th></tr></thead>' +
      '<tbody>' + files + '</tbody></table></div></div>';
  }

  function niceMax(v) {
    if (v <= 0) return 4;
    const raw = v / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].find(m => m * mag >= raw) * mag;
    return { top: step * 4, step };
  }

  function timeTicks(min, max, maxN) {
    const steps = [MIN, 5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY];
    const step = steps.find(s => (max - min) / s <= maxN) || steps[steps.length - 1];
    const out = [];
    for (let t = alignLocal(min, step) + (alignLocal(min, step) < min ? step : 0); t <= max; t += step) out.push(t);
    return { ticks: out, step };
  }
  function tickLabel(t, step, prev) {
    if (step >= DAY) return fmtMD(t);
    if (prev == null || fmtDay(prev) !== fmtDay(t)) return fmtMD(t) + ' ' + fmtHM(t);
    return fmtHM(t);
  }

  function barPath(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h));
    if (!r) return 'M' + x + ',' + y + 'h' + w + 'v' + h + 'h' + (-w) + 'z';
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) +
      'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
  }

  function drawOverviewCharts() { drawTrend(); drawCoverage(); }

  function drawTrend() {
    const el = $('#trend'); if (!el) return;
    const scope = S.chartDay ? S.ev.filter(e => fmtDay(e.ts) === S.chartDay) : S.ev;
    if (!scope.length) { el.innerHTML = '<div class="empty">沒有資料</div>'; $('#trendLegend').innerHTML = ''; return; }
    const min = scope[0].ts, max = scope[scope.length - 1].ts;
    const span = Math.max(max - min, MIN);
    let bucket = span <= 3 * HOUR ? 5 * MIN : span <= 26 * HOUR ? 30 * MIN : span <= 8 * DAY ? HOUR : 6 * HOUR;
    let start = alignLocal(min, bucket);
    let n = Math.floor((max - start) / bucket) + 1;
    while (n > 400) { bucket *= 2; start = alignLocal(min, bucket); n = Math.floor((max - start) / bucket) + 1; }
    const counts = Array.from({ length: n }, () => SERIES.map(() => 0));
    const totals = SERIES.map(() => 0);
    for (const e of scope) {
      if (!e.cat) continue;
      const si = SERIES.findIndex(s => s.cats.includes(e.cat));
      const bi = Math.floor((e.ts - start) / bucket);
      if (si >= 0 && bi >= 0 && bi < n) { counts[bi][si]++; totals[si]++; }
    }
    S._trend = { counts, start, bucket, n };

    $('#trendLegend').innerHTML = SERIES.map((s, i) => '<span><i class="dot" style="background:' + s.color + '"></i>' + s.label + ' <b>' + num(totals[i]) + '</b></span>').join('') +
      '<span class="muted">每根長條 = ' + fmtDur(bucket).replace(' 0 秒', '').replace(' 0 分', '') + '</span>';

    const W = Math.max(480, el.clientWidth || 900), H = 230;
    const m = { l: 40, r: 10, t: 10, b: 30 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const maxStack = Math.max(0, ...counts.map(c => c.reduce((a, b) => a + b, 0)));
    const nm = niceMax(maxStack);
    const top = maxStack ? nm.top : 4, ystep = maxStack ? nm.step : 1;
    const y = v => m.t + ph - (v / top) * ph;
    const bw = pw / n, barW = Math.max(1, Math.min(28, bw * 0.72));
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="異常隨時間分布長條圖">';
    for (let v = 0; v <= top + 1e-9; v += ystep) {
      svg += '<line class="' + (v === 0 ? 'baseline' : 'gridline') + '" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
        '<text x="' + (m.l - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + num(Math.round(v)) + '</text>';
    }
    counts.forEach((c, i) => {
      const x = m.l + i * bw + (bw - barW) / 2;
      let acc = 0;
      const lastSeg = c.reduce((li, v, si) => (v ? si : li), -1);
      c.forEach((v, si) => {
        if (!v) return;
        const y0 = y(acc), y1 = y(acc + v);
        acc += v;
        const d = si === lastSeg && barW >= 6 ? barPath(x, y1, barW, y0 - y1, 4) : 'M' + x + ',' + y1 + 'h' + barW + 'V' + y0 + 'h' + (-barW) + 'z';
        svg += '<path class="seg" d="' + d + '" fill="' + SERIES[si].color + '"/>';
      });
    });
    const tt = timeTicks(start, start + n * bucket, Math.max(2, Math.floor(pw / 95)));
    let prev = null;
    for (const t of tt.ticks) {
      const x = m.l + ((t - start) / bucket) * bw;
      if (x < m.l - 1 || x > W - m.r + 1) continue;
      svg += '<line class="gridline" x1="' + x + '" x2="' + x + '" y1="' + (m.t + ph) + '" y2="' + (m.t + ph + 4) + '"/>' +
        '<text x="' + x + '" y="' + (H - 8) + '" text-anchor="middle">' + tickLabel(t, tt.step, prev) + '</text>';
      prev = t;
    }
    for (let i = 0; i < n; i++) svg += '<rect class="hit" data-i="' + i + '" x="' + (m.l + i * bw) + '" y="' + m.t + '" width="' + bw + '" height="' + ph + '"/>';
    svg += '</svg>';
    el.innerHTML = maxStack ? svg : '<div class="empty">這個範圍沒有異常事件</div>';
  }

  function unionIntervals(list) {
    const s = list.slice().sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const iv of s) { const l = out[out.length - 1]; if (l && iv[0] <= l[1]) l[1] = Math.max(l[1], iv[1]); else out.push(iv.slice()); }
    return out;
  }
  function intersect(a, b) {
    const out = []; let i = 0, j = 0;
    while (i < a.length && j < b.length) {
      const lo = Math.max(a[i][0], b[j][0]), hi = Math.min(a[i][1], b[j][1]);
      if (lo <= hi) out.push([lo, hi]);
      if (a[i][1] < b[j][1]) i++; else j++;
    }
    return out;
  }

  function drawCoverage() {
    const el = $('#cover'); if (!el) return;
    const files = S.files.filter(f => f.on && f.info.type && f.info.start != null);
    if (!files.length) { el.innerHTML = '<div class="empty">沒有資料</div>'; $('#overlap').innerHTML = ''; return; }
    const types = ['CMD', 'SML', 'TRACE'].filter(t => files.some(f => f.info.type === t));
    const min = Math.min(...files.map(f => f.info.start)), max = Math.max(...files.map(f => f.info.end));
    const per = {};
    types.forEach(t => { per[t] = unionIntervals(files.filter(f => f.info.type === t).map(f => [f.info.start, f.info.end])); });
    let ov = types.length >= 2 ? per[types[0]] : [];
    for (const t of types.slice(1)) ov = intersect(ov, per[t]);

    const W = Math.max(480, el.clientWidth || 900), rowH = 26;
    const m = { l: 64, r: 10, t: 6, b: 30 };
    const H = m.t + types.length * rowH + m.b, pw = W - m.l - m.r;
    const span = Math.max(max - min, MIN);
    const x = t => m.l + ((t - min) / span) * pw;
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="各類 log 涵蓋時段">';
    ov.forEach(iv => { svg += '<rect class="overlap" x="' + x(iv[0]) + '" y="' + m.t + '" width="' + Math.max(3, x(iv[1]) - x(iv[0])) + '" height="' + types.length * rowH + '"/>'; });
    types.forEach((t, r) => {
      const yy = m.t + r * rowH;
      svg += '<text x="' + (m.l - 8) + '" y="' + (yy + rowH / 2 + 4) + '" text-anchor="end">' + SRC_LABEL[t] + '</text>';
      svg += '<line class="gridline" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + (yy + rowH / 2) + '" y2="' + (yy + rowH / 2) + '"/>';
      files.filter(f => f.info.type === t).forEach(f => {
        const x0 = x(f.info.start), w = Math.max(3, x(f.info.end) - x0);
        svg += '<rect class="cover" x="' + x0 + '" y="' + (yy + 6) + '" width="' + w + '" height="' + (rowH - 12) + '" rx="3"><title>' +
          esc(f.info.name + '　' + fmtRange(f.info.start, f.info.end)) + '</title></rect>';
      });
    });
    svg += '<line class="baseline" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + (H - m.b) + '" y2="' + (H - m.b) + '"/>';
    const tt = timeTicks(min, max, Math.max(2, Math.floor(pw / 95)));
    let prev = null;
    for (const t of tt.ticks) {
      svg += '<text x="' + x(t) + '" y="' + (H - 10) + '" text-anchor="middle">' + tickLabel(t, tt.step, prev) + '</text>';
      prev = t;
    }
    svg += '</svg>';
    el.innerHTML = svg;

    let msg;
    if (types.length < 2) msg = '目前只載入一種 log，無法交叉對照。';
    else if (!ov.length) msg = '<b>' + types.map(t => SRC_LABEL[t]).join('、') + '</b> 沒有任何時間重疊的時段，無法交叉對照。';
    else msg = '<b>' + types.map(t => SRC_LABEL[t]).join('、') + '</b> 都有資料的時段（圖中淡藍底）：' +
      ov.map(iv => '<button class="linkbtn" data-act="range" data-from="' + iv[0] + '" data-to="' + iv[1] + '">' + fmtRange(iv[0], iv[1]) + '</button>').join('、') +
      '　點時段可在時間軸查看。';
    $('#overlap').innerHTML = '<div class="callout">' + msg + '</div>';
  }

  /* ================= 異常彙整 ================= */

  /* 異常對應到批號：
     1. 紀錄本身帶批號 2. 內容提到批號或盒號 3. 同機台同時段只有一批 4. 同時段多批時依 Port，再不行取最晚開始的一批（推算） */
  function attributeAnoms() {
    const map = new Map();
    const lots = S.lots.filter(L => L.lot !== 'DUMMY').map(L => ({ L, re: wordRe(L.lot), boxes: [...L.cassettes], lo: L.first - 2 * MIN, hi: L.last + 2 * MIN }));
    const byL = new Map(lots.map(x => [x.L, x]));
    for (const g of S.groups) for (const e of g.items) {
      let hit = null, how = '';
      const at = e.lot && lotAt(e.lot, e.ts);
      if (at && byL.has(at)) { hit = byL.get(at); how = '紀錄帶批號'; }
      if (!hit) {
        const near = lots.filter(x => e.ts >= x.lo - 30 * MIN && e.ts <= x.hi + 30 * MIN);
        hit = near.find(x => x.re.test(e.text) || x.boxes.some(b => e.text.includes(b)));
        if (hit) how = '內容提到批號或盒號';
      }
      if (!hit) {
        const c = lots.filter(x => e.ts >= x.lo && e.ts <= x.hi && (!e.eqp || !x.L.eqps.size || x.L.eqps.has(e.eqp)));
        if (c.length === 1) { hit = c[0]; how = '同時段機台上只有這一批'; }
        else if (c.length > 1) {
          hit = (e.port && c.find(x => x.L.ports.has(String(e.port)))) || c.slice().sort((a, b) => b.L.first - a.L.first)[0];
          how = '同時段有多批，依 Port／時間推算';
        }
      }
      if (hit) map.set(e.id, { lot: hit.L.lot, vkey: hit.L.vkey, box: e.cassette && hit.boxes.includes(e.cassette) ? e.cassette : hit.boxes[0] || '', how });
    }
    return map;
  }

  function viewAnomalyBy(groups) {
    const by = S.anom.by, A = S.anomLot || new Map();
    const buckets = new Map();
    for (const g of groups) for (const e of g.items) {
      const a = A.get(e.id);
      const key = a ? (by === 'box' ? a.box || '（沒有盒號）' : a.lot) : '__none';
      let b = buckets.get(key);
      if (!b) { b = { key, items: [], lots: new Set(), boxes: new Set(), how: {} }; buckets.set(key, b); }
      b.items.push(e);
      if (a) { b.lots.add(a.lot); if (a.box) b.boxes.add(a.box); b.how[a.how] = (b.how[a.how] || 0) + 1; }
    }
    const list = [...buckets.values()].sort((x, y) => (x.key === '__none') - (y.key === '__none') || x.items[0].ts - y.items[0].ts);
    const lotOf = n => S.lots.find(L => L.lot === n);
    const rows = list.map(b => {
      b.items.sort((x, y) => x.ts - y.ts);
      const none = b.key === '__none', open = S.anom.openLot === b.key;
      const cnt = {}; b.items.forEach(e => { cnt[e.cat] = (cnt[e.cat] || 0) + 1; });
      const lotsTxt = [...b.lots], eqps = new Set(); lotsTxt.forEach(n => S.lots.filter(L => L.lot === n).forEach(L => L.eqps.forEach(x => eqps.add(x))));
      if (!eqps.size) b.items.forEach(e => { if (e.eqp) eqps.add(e.eqp); });
      const name = none ? '<span class="muted">對不到批號（機台閒置、背景作業等）</span>' : '<b class="mono">' + esc(b.key) + '</b>';
      const other = none ? '' : esc(by === 'box' ? lotsTxt.join(', ') : [...b.boxes].join(', '));
      let html = '<tr class="click' + (open ? ' open' : '') + '" data-act="anomlot" data-key="' + esc(b.key) + '"><td class="nowrap">' + name + '</td><td class="mono">' + other + '</td>' +
        '<td class="mono">' + esc([...eqps].join(', ')) + '</td><td class="time">' + fmt(b.items[0].ts, false) + ' ～ ' + (fmtDay(b.items[0].ts) === fmtDay(b.items[b.items.length - 1].ts) ? fmt(b.items[b.items.length - 1].ts, false).slice(-8) : fmt(b.items[b.items.length - 1].ts, false)) + '</td>' +
        '<td class="nowrap">' + CAT_ORDER.filter(c => cnt[c]).map(c => catBadge(c).replace(CATS[c].label, CATS[c].label + ' ' + cnt[c])).join(' ') + '</td><td class="num"><b>' + num(b.items.length) + '</b></td></tr>';
      if (open) {
        const subs = new Map();
        b.items.forEach(e => { let s = subs.get(e._g); if (!s) { s = { key: e._g, e0: e, items: [] }; subs.set(e._g, s); } s.items.push(e); });
        const sl = [...subs.values()].sort((x, y) => CAT_ORDER.indexOf(x.e0.cat) - CAT_ORDER.indexOf(y.e0.cat) || y.items.length - x.items.length);
        const subRows = sl.map(s => {
          const so = S.anom.openSub === s.key;
          let h = '<tr class="click' + (so ? ' open' : '') + '" data-act="anomsub" data-key="' + esc(s.key) + '"><td>' + catBadge(s.e0.cat) + '</td><td>' + srcTag(s.e0.src) + '</td><td class="mono">' + esc(s.e0.tag) + '</td>' +
            '<td class="wrap">' + esc(normTitle(s.e0.title)) + '</td><td class="num"><b>' + s.items.length + '</b></td><td class="time">' + fmt(s.items[0].ts, false).slice(-8) + '</td></tr>';
          if (so) h += '<tr class="detail"><td colspan="6"><div class="related"><table><tbody>' + s.items.slice(0, 200).map(e => '<tr class="click" data-act="ctx" data-id="' + e.id + '"><td class="time">' + fmt(e.ts) + '</td>' +
            '<td class="wrap">' + esc(e.title) + '</td><td class="muted small">' + esc((A.get(e.id) || {}).how || '') + '</td></tr>').join('') + '</tbody></table></div></td></tr>';
          return h;
        }).join('');
        const how = Object.entries(b.how).map(([k, v]) => k + ' ' + v + ' 筆').join('，');
        html += '<tr class="detail"><td colspan="6"><div class="detail-actions" style="margin:0 0 8px">' +
          (!none && by === 'lot' ? '<button class="btn small" data-act="openlot" data-lot="' + esc(b.key) + '">打開批號 ' + esc(b.key) + ' 的處理過程</button>' : '') +
          (!none && by === 'box' ? '<button class="btn small" data-act="lottl" data-lot="' + esc(b.key) + '">盒號 ' + esc(b.key) + ' 的所有紀錄</button>' : '') +
          (how ? '<span class="muted small">對應方式：' + esc(how) + '</span>' : '') + '</div>' +
          '<table class="mini"><thead><tr><th>分類</th><th>來源</th><th>標籤</th><th>內容（點一列看每一次）</th><th class="num">次數</th><th>首次</th></tr></thead><tbody>' + subRows + '</tbody></table></td></tr>';
      }
      return html;
    }).join('');
    return '<div class="tbl-wrap"><table><thead><tr><th>' + (by === 'box' ? '盒號' : '批號') + '</th><th>' + (by === 'box' ? '批號' : '盒號') + '</th><th>機台</th><th>時間</th><th>異常</th><th class="num">合計</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="muted small">大部分異常（例如 Trace 的 ERROR、機台警報）本身不帶批號，是依「內容提到批號或盒號」或「同機台同時段的批號」對應的；同時段有多批時是推算的，展開後每一筆都會寫出對應方式。</p>';
  }

  function viewAnomaly() {
    const by = {};
    S.groups.forEach(g => { by[g.cat] = (by[g.cat] || 0) + g.items.length; });
    const total = S.groups.reduce((n, g) => n + g.items.length, 0);
    const chips = '<button class="chip' + (S.anom.cat ? '' : ' on') + '" data-act="anomcat" data-cat="">全部 ' + num(total) + '</button>' +
      CAT_ORDER.filter(c => by[c]).map(c => '<button class="chip' + (S.anom.cat === c ? ' on' : '') + '" data-act="anomcat" data-cat="' + c + '"><i class="dot" style="background:' +
        CATS[c].color + '"></i>' + CATS[c].label + ' ' + num(by[c]) + '</button>').join('');
    const groups = S.groups.filter(g => !S.anom.cat || g.cat === S.anom.cat);
    const rows = groups.map(g => {
      const open = S.anom.open === g.key;
      const first = g.items[0].ts, last = g.items[g.items.length - 1].ts;
      let html = '<tr class="click' + (open ? ' open' : '') + '" data-act="anomrow" data-key="' + esc(g.key) + '">' +
        '<td>' + catBadge(g.cat) + '</td><td>' + srcTag(g.src) + '</td><td class="mono">' + esc(g.tag) + '</td>' +
        '<td class="wrap">' + esc(g.title) + '</td><td class="num"><b>' + num(g.items.length) + '</b></td>' +
        '<td class="time">' + fmt(first, false) + '</td><td class="time">' + fmt(last, false) + '</td></tr>';
      if (open) {
        const list = g.items.slice(0, 300).map(e => '<tr><td class="time">' + fmt(e.ts) + '</td><td class="mono">' + esc(e.file) + ':' + e.line + '</td>' +
          '<td class="wrap">' + esc(e.title) + '</td><td><button class="linkbtn" data-act="ctx" data-id="' + e.id + '">看前後 30 秒</button></td></tr>').join('');
        html += '<tr class="detail"><td colspan="7"><div class="detail-actions" style="margin:0 0 8px">' +
          '<button class="btn small" data-act="grouptl" data-key="' + esc(g.key) + '">在時間軸列出這 ' + g.items.length + ' 筆</button></div>' +
          '<div class="related"><table><tbody>' + list + '</tbody></table>' +
          (g.items.length > 300 ? '<p class="muted">只列出前 300 筆</p>' : '') + '</div></td></tr>';
      }
      return html;
    }).join('');
    const seg = '<div class="seg">' + [['lot', '依批號'], ['box', '依盒號'], ['type', '依異常內容']].map(([k, v]) =>
      '<button class="btn small' + (S.anom.by === k ? ' on' : '') + '" data-act="anomby" data-by="' + k + '">' + v + '</button>').join('') + '</div>';
    const desc = S.anom.by === 'type' ? '相同類型、來源與內容的異常合併成一列（TID 等流水號已忽略），依次數排序。點一列可展開每一次發生的時間。'
      : '每個' + (S.anom.by === 'box' ? '盒號' : '批號') + '一列，依時間排序；點一列展開這批的異常（相同內容合併計次），再點一項看每一次，點那一筆會在右側打開詳細內容。';
    const body = !groups.length ? '<div class="empty">沒有異常事件</div>' : S.anom.by !== 'type' ? viewAnomalyBy(groups) :
      '<div class="tbl-wrap"><table><thead><tr><th>分類</th><th>來源</th><th>標籤</th><th>內容</th><th class="num">次數</th><th>首次</th><th>最後</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    const gi = ((S.gb || {}).issues || []).length;
    const gbBanner = gi ? '<div class="flow"><div class="flow-head"><h3 style="color:var(--c-fail)">⚠ GB 變數檢查發現 ' + gi + ' 個問題（上一批的批號沒清掉或和 CMD 不一致）</h3>' +
      '<button class="btn small" data-act="gocheck">查看</button></div></div>' : '';
    return gbBanner + '<div class="card"><div class="card-head"><h2>異常彙整</h2>' + seg + '</div><p class="desc">' + desc + '</p>' +
      '<div class="filters"><span class="chips">' + chips + '</span></div>' + body + '</div>';
  }

  /* ================= 批號頁：精簡步驟、晶圓進度 ================= */

  const STEP_NAME = {
    PRE_RUN_CHECK: '開機前檢查（派工系統要求）', PRE_RUN_CHECK_RESULT: '回覆檢查結果', COMPARE_SCENARIO: '作業情境比對', LIMITTABLE_CHECK: '限制表檢查',
    ECS_COMPARE: '機台常數比對', SMART_RECIPE: '自動選 Recipe', RMSI_COMPARE: 'Recipe 比對', RMSII_COMPARE: 'Recipe 比對 II', GET_LOT_INFO: '讀盒號查批號',
    FOUP_INSTALL_EQP: '盒子上機', MVIN: '進站', MVOUT: '出站', RUN_FAIL: '作業失敗', TAKE_OUT_FOUP: '要求退盒', TAKEOUT_FOUP: '要求退盒', DEMAND_PROD: '要貨',
    WAFER_COUNT: '片數回報', CASSETTE_FUNCTION: '盒子功能', FUNCTION_EXECUTION: '功能執行', E142_OTHER_INFO_INSERT: '晶圓資料回報',
    MeasurementData_Function: '量測資料', EQP_MSG: '機台訊息', SLOTMAP_COMPARE: 'Slot Map 比對', EQP_TRACKIN_CHECK: '進站檢查', EQP_START_CHECK: '開始作業檢查',
    EQP_JOB_END: '作業結束處理', FOUP_REMOVE: '盒子移走', EQP_UN_CLAMP: '鬆開盒子', ADC_UPLOAD: 'ADC 上傳',
  };
  const STEP_SKIP_KEYS = /^(CMD|LOT_?ID|YEAR_CODE|BADGEID|LOT_OPER|EQP_NAME|EQP_ID|MACH_FACILITY|MACH_OPER|MACH_ID|QTY_UNIT|WAFER_INCH|SEND_MQ_LOCATION)$/;
  const PHASES = ['', '派工與到站', '進站與確認', '生產', '完工與退盒'];
  const SML_MILESTONE = new Set(['87500', '87532', '87561', '87504', '87543', '94503', '4', '94510', '87589', '87501']);
  const normTag = s => String(s || '').replace(/_/g, '').toUpperCase();

  function stepInfo(e) {
    const d = e.data || {};
    if (e.tag === 'JOB_STATUS') return '';
    if (e.tag === 'FUNCTION_EXECUTION' && d.FUNCTION_TYPE === 'MVIN_RESULT')
      return '連動機台 ' + (d.SEND_MQ_LOCATION || '?') + ' 進站結果 ' + (d.SEND_RESULT_VALUE || '?') + (d.CASSETTEID ? '　盒號 ' + d.CASSETTEID : d.SEND_RESULT_VALUE === 'True' ? '' : '　沒有帶盒號');
    if (e.tag === 'FUNCTION_EXECUTION' && d.SEND_MQ_LOCATION) return (d.FUNCTION_TYPE || '') + '　連動機台 ' + d.SEND_MQ_LOCATION + (d.CASSETTEID ? '　盒號 ' + d.CASSETTEID : '');
    if (e.tag === 'CASSETTE_FUNCTION' || e.tag === 'FUNCTION_EXECUTION') return (d.ACTION || d.FUNCTION_TYPE || '') + (d.CASSETTEID ? '　盒號 ' + d.CASSETTEID : '');
    const kv = Object.entries(d).filter(([k, v]) => v != null && v !== '' && v !== 'NA' && !STEP_SKIP_KEYS.test(k) && String(v).length < 60);
    return kv.slice(0, 5).map(([k, v]) => k + '=' + v).join('　') || '';
  }

  function buildSteps(L) {
    const items = [];
    const looseInfo = new Map((L.loose || []).map(x => [x.e.id, x]));
    const evs = looseInfo.size ? L.events.concat((L.loose || []).map(x => x.e)).sort((a, b) => a.ts - b.ts) : L.events;
    for (const e of evs) {
      const lx = looseInfo.get(e.id);
      const n0 = items.length;
      stepPush(items, e);
      if (lx) { if (items.length > n0) items[items.length - 1].loose = lx; else { const t = items.find(x => x.res && x.res.ev === e); if (t && !t.loose) t.resLoose = lx; } }
    }
    return finishSteps(L, items);
  }

  function stepPush(items, e) {
    {
      if (e.tag === 'REPORT_MSG') {
        const m = e.title.match(/^EAP_(\S+)\s*(.*)$/);
        const name = m ? m[1] : 'REPORT_MSG', rest = m ? m[2].trim() : e.title;
        const ok = e.cat === 'fail' ? false : /SUCCESS|TransferJobID_|\bOK\b/i.test(rest) ? true : /FAIL|NG\b|ERROR|不|無法/i.test(rest) ? false : null;
        const res = { ok, msg: rest.replace(new RegExp('^EAP_' + name + '_?'), ''), ev: e };
        const tgt = [...items].reverse().find(x => !x.sml && !x.res && e.ts - x.ev.ts <= 60000 && normTag(x.ev.tag === 'JOB_STATUS' ? (x.ev.data || {}).JOB_STATUS : x.ev.tag) === normTag(name));
        if (tgt) tgt.res = res; else items.push({ ev: e, tag: name, res });
        return;
      }
      if (e.tag === 'WAFER_COUNT') {
        const p = items[items.length - 1], slot = ((e.data || {}).Slot_Info || '').split('.').pop();
        if (p && p.tag === 'WAFER_COUNT' && e.ts - p.ev.ts < 30000) { p.slots.push(slot); return; }
        items.push({ ev: e, tag: 'WAFER_COUNT', slots: [slot] });
        return;
      }
      const d = e.data || {};
      const tag = e.tag === 'JOB_STATUS' ? d.JOB_STATUS || e.tag : e.tag;
      let res = e.cat === 'fail' ? { ok: false, msg: e.title, ev: e } : null;
      if (e.tag === 'FUNCTION_EXECUTION' && d.FUNCTION_TYPE === 'MVIN_RESULT')
        res = d.SEND_RESULT_VALUE === 'True' ? { ok: true, msg: '', ev: e } : { ok: false, msg: d.SEND_MQ_LOCATION + ' 回覆進站不通過' + (d.CASSETTEID ? '' : '，沒有帶盒號'), ev: e };
      if (e.tag === 'EQP_MSG' && /fail|error|NG\b|不|無法/i.test(e.title)) res = { ok: false, msg: '', ev: e };
      items.push({ ev: e, tag, res });
    }
  }

  function finishSteps(L, items) {
    // 機台端的重要事件（SML），只取帶這個盒號、而且不是別批 Control Job 的
    const boxes = [...L.cassettes];
    const lo = L.first - 5 * MIN, hi = L.last + 5 * MIN;
    for (const e of S.ev) {
      if (e.src !== 'SML' || e.tag !== 'S6F11' || !SML_MILESTONE.has(String(e.ceid)) || e.ts < lo || e.ts > hi) continue;
      if (!boxes.some(b => e.text.includes("'" + b + "'"))) continue;
      if (/'CJ-/.test(e.text) && !e.text.includes("'CJ-" + L.lot + "'")) continue;
      if (L.events.some(x => x.synth === 'SML' && x.id === e.id)) continue;
      items.push({ ev: e, tag: 'CEID ' + e.ceid, sml: true });
    }
    items.sort((a, b) => a.ev.ts - b.ev.ts);
    const ph = ts => L.jobEnd != null && ts >= L.jobEnd - 500 ? 4 : L.jobStart != null && ts >= L.jobStart - 500 ? 3 : L.mvin != null && ts >= L.mvin - 500 ? 2 : 1;
    items.forEach(x => { x.phase = ph(x.ev.ts); });
    return items;
  }

  function stepsTable(L) {
    const all = buildSteps(L), A = L.attempts || [];
    const multi = A.length > 1;
    const items = multi ? all.filter(x => attemptOf(L, x.ev.ts) === L.mainAttempt) : all;
    let cur = 0, rows = '';
    // 其他次上機（通常是失敗的）：每次收成一個可展開的區塊，放在對應的時間位置
    const other = multi ? A.map((a, i) => i === L.mainAttempt ? null : { a, items: all.filter(x => attemptOf(L, x.ev.ts) === i) }).filter(Boolean) : [];
    const otherBlock = o => '<tr class="phase-row"><td colspan="5"><details class="inline"><summary><b>第 ' + o.a.n + ' 次上機</b> ' + flowBadge(o.a.st, o.a.label) +
      ' <span class="muted">' + fmt(o.a.ts, false).slice(-8) + '，' + o.items.length + ' 個步驟' + (o.a.reason ? '，' + esc(o.a.reason) : '') + '</span>' + (o.a.detail ? ' <b style="color:var(--c-fail)">→ ' + esc(o.a.detail) + '</b>' : '') + '</summary>' +
      '<table class="steps"><tbody>' + o.items.map(stepRow).join('') + '</tbody></table></details></td></tr>';
    const before = other.filter(o => o.a.n - 1 < L.mainAttempt), after = other.filter(o => o.a.n - 1 > L.mainAttempt);
    if (multi) rows += '<tr class="phase-row"><td colspan="5"><b>第 ' + (L.mainAttempt + 1) + ' 次上機</b> <span class="muted">（共 ' + A.length + ' 次，下面是這次的步驟）</span></td></tr>';
    rows = before.map(otherBlock).join('') + rows;
    for (const x of items) {
      if (x.phase !== cur) {
        cur = x.phase;
        const n = items.filter(y => y.phase === cur);
        const span = n.length ? n[n.length - 1].ev.ts - n[0].ev.ts : 0;
        rows += '<tr class="phase-row"><td colspan="5"><b>' + PHASES[cur] + '</b> <span class="muted">' + n.length + ' 個步驟' + (span ? '，' + fmtDur(span) : '') + '</span></td></tr>';
      }
      rows += stepRow(x);
    }
    rows += after.map(otherBlock).join('');
    return '<p class="desc">CMD 的每個步驟一列，結果回報（REPORT_MSG）合併到對應步驟，Trace 劇本收成一個按鈕；另外列出帶這個盒號的機台事件（SML）。' + (multi ? '上機好幾次時，其他次收在可展開的區塊裡。' : '') + '要看每一行原文請切到「原始紀錄」，或點列看前後 30 秒。</p>' +
      '<div class="tbl-wrap"><table class="steps"><thead><tr><th>時間</th><th>步驟</th><th>重點</th><th>結果</th><th>劇本（Trace）</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function stepRow(x) {
      const e = x.ev;
      let name, info;
      if (x.sml) { name = srcTag('SML') + ' ' + esc(ceidName(e.ceid) || '機台事件') + ' <span class="muted mono small">' + esc(x.tag) + '</span>'; info = ''; }
      else {
        name = '<b>' + esc(STEP_NAME[x.tag] || (x.tag === 'JOB_START' ? '作業開始' : x.tag === 'JOB_END' ? '作業結束' : x.tag)) + '</b> <span class="muted mono small">' + esc(x.tag) + '</span>';
        info = x.slots ? x.slots.length + ' 片：' + x.slots.join(', ') : e.synth ? e.title : (e.tag === 'REPORT_MSG' ? '' : stepInfo(e));
        if (e.synth) name += ' <span class="badge" title="CMD 沒有這筆">來自 ' + e.synth + '</span>';
        const lx = x.loose || x.resLoose;
        if (lx) name += ' <span class="badge" title="這筆 CMD 沒有帶批號，' + esc(lx.how) + '歸到這批' + (lx.amb ? '；同時段還有 ' + esc(lx.amb.join('、')) : '') + '">' +
          (lx.amb ? '⚠ 可能是另一批' : lx.how) + '</span>';
      }
      let res = '';
      if (x.res) {
        res = x.res.ok === true ? flowBadge('ok', '成功') : x.res.ok === false ? flowBadge('missing', '失敗') : '';
        const msg = x.res.msg && !/^SUCCESS$/i.test(x.res.msg) ? x.res.msg : '';
        if (msg) res += ' <span class="muted small wrapmsg" title="' + esc(msg) + '">' + esc(msg.slice(0, 90)) + '</span>';
      }
      let run = '';
      if (!x.sml) {
        const r = e.run || (e.synth === 'SML' ? null : runsForEvent(e)[0]);
        if (r) run = '<button class="linkbtn" data-act="runopen" data-run="' + r.id + '" title="打開劇本的 Trace 紀錄">' + runBadge(r.st) + ' ' + (r.dur != null ? fmtDur(r.dur) : '') + '</button>';
      }
      return '<tr class="click" data-act="ctx" data-id="' + e.id + '"><td class="time">' + fmt(e.ts, false).slice(-8) + '</td><td class="nowrap">' + name + '</td>' +
        '<td class="wrap small">' + esc(info) + '</td><td>' + res + '</td><td class="nowrap">' + run + '</td></tr>';
  }

  // 晶圓進度：SML CEID 10（每片完成，帶片號和序號）；沒有 SML 時用 CMD E142_OTHER_INFO_INSERT（每片一筆，推測）
  function findWafers(L) {
    const lo = (L.jobStart != null ? L.jobStart : L.first) - MIN, hi = (L.jobEnd != null ? L.jobEnd : L.last) + 2 * MIN;
    const out = [];
    for (const e of S.ev) {
      if (e.src !== 'SML' || e.tag !== 'S6F11' || String(e.ceid) !== '10' || e.ts < lo || e.ts > hi) continue;
      const As = [...e.text.matchAll(/<A \[\d+\] '([^']*)'>/g)].map(m => m[1]);
      const U4 = [...e.text.matchAll(/<U4 \[1\] (\d+)>/g)].map(m => m[1]);
      if (!As[0] || !(As[0] === L.lot || As[0].startsWith(L.lot + '-'))) continue;
      out.push({ ts: e.ts, ev: e, wafer: As[1] || '', seq: +U4[U4.length - 1] || null });
    }
    if (out.length) return { src: 'SML', list: out };
    const rd = lotReads(L).sort((a, b) => a.ts - b.ts).map((r, i) => ({ ts: r.ts, ev: r.ev, wafer: r.id, seq: i + 1, slot: r.slot }));
    // 讀刻號在每片開始時，E142 在完成時：用「上一片完成到這片完成之間」讀到的刻號對應（不是每片都會讀刻號）
    const e142 = L.events.filter(e => e.tag === 'E142_OTHER_INFO_INSERT');
    const cmd = e142.map((e, i) => {
      const prev = i ? e142[i - 1].ts : -Infinity, r = rd.filter(x => x.ts > prev && x.ts <= e.ts).pop();
      return { ts: e.ts, ev: e, wafer: r ? r.wafer + '（Slot ' + r.slot + '）' : '', seq: null };
    });
    if (cmd.length) return { src: rd.length ? 'CMD+READ' : 'CMD', list: cmd };
    return { src: rd.length ? 'READ' : '', list: rd };
  }

  function waferCard(L) {
    const W = findWafers(L);
    const wc = L.events.filter(e => e.tag === 'WAFER_COUNT');
    if (!W.list.length && !wc.length) return '';
    const qty = +L.qty || 0, n = W.list.length, total = Math.max(qty, n);
    W.list.forEach((w, i) => { if (!w.seq) w.seq = i + 1; w.gap = w.ts - (i ? W.list[i - 1].ts : (L.jobStart != null ? L.jobStart : w.ts)); });
    const state = L.jobEnd != null ? flowBadge('ok', '作業結束，' + n + (qty ? ' / ' + qty : '') + ' 片') :
      L.jobStart != null ? (qty && n >= qty ? flowBadge('fail', n + ' / ' + qty + ' 片都完成了，但沒有作業結束紀錄') :
        flowBadge('pending', '目前完成 ' + n + (qty ? ' / ' + qty : '') + ' 片' + (qty && n < qty ? '，正在做第 ' + (n + 1) + ' 片' : ''))) : '';
    const boxes = Array.from({ length: total }, (_, i) => {
      const w = W.list[i];
      return '<div class="slot ' + (w ? 's3' : 's1') + '"><b>' + (i + 1) + '</b><span>' + (w ? '完成' : '未完成') + '</span>' + (w && w.wafer ? '<small>' + esc(w.wafer) + '</small>' : '') + '</div>';
    }).join('');
    const avg = n > 1 ? fmtDur(Math.round(W.list.slice(1).reduce((s, w) => s + w.gap, 0) / (n - 1))) : '';
    const rows = W.list.map(w => '<tr><td>第 ' + w.seq + ' 片</td><td class="mono">' + esc(w.wafer || '—') + '</td><td class="time"><button class="linkbtn" data-act="ctx" data-id="' + w.ev.id + '">' + fmt(w.ts, false) + '</button></td><td class="num">' + fmtDur(w.gap) + '</td></tr>').join('');
    const srcNote = W.src === 'READ' ? '來源：CMD SubStrateReading，每片在 PreAligner 讀刻號時送一次（片號欄是讀到的刻號），代表這片開始處理，不是完成。' :
      W.src === 'CMD+READ' ? '來源：完成時間用 CMD E142_OTHER_INFO_INSERT（每片一筆，依筆數和片數相同推測）；片號欄是 SubStrateReading 依序讀到的刻號。' : W.src === 'SML' ? '來源：機台每做完一片送的 CEID 10（帶片號和序號）。' : W.src === 'CMD' ? '來源：CMD E142_OTHER_INFO_INSERT，每片一筆（依筆數和片數相同推測，沒有片號）。' : '這段時間沒有每片完成的紀錄。';
    const wcLine = wc.length ? '<p class="desc">片數回報 WAFER_COUNT：' + wc.map(e => ((e.data || {}).Slot_Info || '').split('.').pop()).join(', ') + '　共 ' + wc.length + ' 片，' +
      '<button class="linkbtn" data-act="ctx" data-id="' + wc[0].id + '">' + fmt(wc[0].ts, false) + '</button>' + (L.mvout != null ? '（出站後 ' + fmtDur(wc[0].ts - L.mvout) + '，盒子移走時一次送出，不是即時進度）' : '') + '</p>' : '';
    return '<div class="flow"><div class="flow-head"><h3>晶圓進度　<span class="muted">' + (avg ? '平均每片 ' + avg : '') + '</span></h3><div>' + state + '</div></div>' +
      (n ? '<div class="slots">' + boxes + '</div>' : '') +
      (n ? '<div class="tbl-wrap"><table class="mini"><thead><tr><th>序號</th><th>片號</th><th>完成時間</th><th class="num">距上一片（第 1 片從作業開始算）</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '') +
      '<p class="desc small">' + srcNote + '</p>' + wcLine + '</div>';
  }

  /* ================= 批次追蹤 ================= */

  // 目前選的批號／站：sel 可以是站的 key（53BW9T#2），也可以只有批號（取最後一站）
  function selLot() {
    const s = S.lotView.sel;
    if (!s) return null;
    return S.lots.find(x => x.vkey === s) || S.lots.filter(x => x.lot === s).pop() || null;
  }

  function viewLots() {
    const q = S.lotView.q.trim().toLowerCase();
    const lots = S.lots.filter(L => !q || [L.lot, ...L.cassettes, L.recipe || '', ...L.eqps].join(' ').toLowerCase().includes(q));
    const cur = selLot();
    const rows = lots.map(L => '<tr class="click' + (cur === L ? ' open' : '') + '" data-act="lotrow" data-lot="' + esc(L.vkey) + '">' +
      '<td class="mono nowrap"><b>' + esc(L.lot) + '</b>' + (L.visits.length > 1 ? ' <span class="badge" title="這批在好幾台機台／好幾站作業，這是第 ' + (L.visitIdx + 1) + ' 站">第 ' + (L.visitIdx + 1) + '／' + L.visits.length + ' 站</span>' : '') + (L.attempts.length > 1 ? ' <span class="badge flow-missing" title="同一批上機 ' + L.attempts.length + ' 次">重上 ' + (L.attempts.length - 1) + ' 次</span>' : '') + '</td><td class="mono">' + esc([...L.cassettes].join(', ')) + '</td>' +
      '<td>' + esc([...L.ports].join(', ')) + '</td><td class="mono">' + esc([...L.eqps].join(', ') || '—') + '</td>' +
      '<td class="mono recipe">' + esc(L.recipe || '—') + '</td><td>' + esc(L.oper || '—') + '</td><td class="num">' + esc(L.qty || '—') + '</td>' +
      '<td class="time">' + (L.mvin ? fmt(L.mvin, false) : '—') + '</td><td class="time">' + (L.mvout ? fmt(L.mvout, false) : '—') + '</td>' +
      '<td class="num nowrap">' + fmtDur(L.dur) + '</td><td class="nowrap">' + esc(L.status) + '</td>' +
      '<td class="nowrap"' + (L.ato && L.ato.msg ? ' title="' + esc(L.ato.msg) + '"' : '') + '>' + (L.ato ? atoBadge(L.ato) : '<span class="muted">—</span>') + '</td>' +
      '<td class="nowrap">' + modeBadge(L.mode) + '</td><td class="nowrap">' + flowBadge(L.flow.vst, L.flow.verdict) + '</td>' +
      '<td class="num">' + (L.fails ? catBadge('fail').replace(CATS.fail.label, String(L.fails)) : '0') + '</td><td class="num">' + (L.alarms.length ? catBadge('alarm').replace(CATS.alarm.label, String(L.alarms.length)) : '0') + '</td><td class="num">' + L.events.length + '</td></tr>').join('');
    let detail = '';
    const L = cur;
    if (L) {
      let evs = L.events;
      if (S.lotView.withOthers) {
        const lo = L.first - 30 * MIN, hi = L.last + 30 * MIN;
        const ids = new Set(evs.map(e => e.id));
        // 整個字比對：查 44BWCZ 時不要把子批 44BWCZB003 也算進來
        const re = wordRe(L.lot);
        const more = S.ev.filter(e => e.ts >= lo && e.ts <= hi && !ids.has(e.id) && re.test(e.text));
        evs = evs.concat(more).sort((a, b) => a.ts - b.ts);
      }
      const steps = evs.map(e => '<tr class="click" data-act="ctx" data-id="' + e.id + '"><td class="time">' + fmt(e.ts) + '</td><td>' + srcTag(e.src) + '</td>' +
        '<td>' + catBadge(e.cat) + '</td><td class="mono">' + esc(e.tag) + '</td><td class="wrap">' + esc(e.title) + '</td></tr>').join('');
      // 同一批跑好幾站：每一站一個按鈕切換
      const stations = L.visits.length > 1 ? '<div class="filters" style="margin:6px 0">' + L.visits.map((V, i) =>
        '<button class="chip' + (V === L ? ' on' : '') + '" data-act="openlot" data-lot="' + esc(V.vkey) + '">第 ' + (i + 1) + ' 站　' + esc([V.mach || [...V.eqps][0] || '', V.oper ? '站 ' + V.oper : ''].filter(Boolean).join(' ')) +
        '　' + (V.mvin ? fmt(V.mvin, false) : fmt(V.first, false)) + '　' + esc(V.status) + (V.ato && V.ato.st === 'ok' ? '，已自動出帳' : V.ato && (V.ato.st === 'skip' || V.ato.st === 'fail') ? '，沒有自動出帳' : '') + (V.attempts.length > 1 ? '，重上 ' + (V.attempts.length - 1) + ' 次' : '') + '</button>').join('') +
        '</div><p class="muted small" style="margin:0">這批在 ' + L.visits.length + ' 個站作業過（依機台和作業站分開），下面看的是第 ' + (L.visitIdx + 1) + ' 站。不同站各自算進出站、重上和流程。</p>' : '';
      detail = '<div class="card"><div class="card-head"><div><h2>批號 ' + esc(L.lot) + ' 的處理過程' + (L.visits.length > 1 ? '　<span class="muted">第 ' + (L.visitIdx + 1) + ' 站' + (L.mach ? ' ' + esc(L.mach) : '') + (L.oper ? '，站 ' + esc(L.oper) : '') + '</span>' : '') + '</h2>' + stations +
        '<p class="desc">盒號 ' + esc([...L.cassettes].join(', ')) + '　Recipe ' + esc(L.recipe || '—') + '　' + esc(L.status) +
        (L.dur != null ? '　進站到出站 ' + fmtDur(L.dur) : '') + (L.attempts.length > 1 ? '（第 ' + (L.mainAttempt + 1) + ' 次上機，共 ' + L.attempts.length + ' 次）' : '') + '。點任一列可到時間軸看前後 30 秒。</p>' +
        '<p class="desc">上下貨方式：' + modeBadge(L.mode) + (L.mode && L.mode.why ? ' <span class="muted">' + esc(L.mode.why) + '</span>' : '') + '</p>' +
        (L.ato ? '<p class="desc">自動出帳：' + atoLine(L.ato) + '</p>' : '') + xferAlarmHtml(L) + '</div>' +
        '<div class="filters" style="margin:0"><button class="btn small" data-act="lottl" data-lot="' + esc(L.lot) + '">在時間軸查看</button></div></div>' +
        attemptCard(L) + flowCard(L) + compareCard(L) + jobCard(L) + gbCard(L) + scanCard(L) + waferCard(L) + alarmCard(L) +
        '<div class="flow"><div class="flow-head"><h3>處理紀錄</h3><div class="seg">' +
        '<button class="btn small' + (S.lotView.raw ? '' : ' on') + '" data-act="lotmode" data-mode="steps">精簡步驟</button>' +
        '<button class="btn small' + (S.lotView.raw ? ' on' : '') + '" data-act="lotmode" data-mode="raw">原始紀錄</button></div></div>' +
        (S.lotView.raw
          ? '<div class="filters"><label><input type="checkbox" id="lotOthers"' + (S.lotView.withOthers ? ' checked' : '') + '> 也列出提到這個批號的 SML / Trace 紀錄</label></div>' +
            '<div class="tbl-wrap"><table><thead><tr><th>時間</th><th>來源</th><th>分類</th><th>標籤</th><th>內容</th></tr></thead><tbody>' + steps + '</tbody></table></div>'
          : stepsTable(L)) + '</div></div>';
    }
    // 盒號查詢結果
    let hits = '';
    if (q) {
      const boxes = [...S.boxes.values()].filter(B => B.box.toLowerCase().includes(q))
        .sort((a, b) => (a.box.toLowerCase() === q ? -1 : 0) - (b.box.toLowerCase() === q ? -1 : 0) || b.n - a.n).slice(0, 6);
      hits = boxes.map(B => '<div class="hit-card"><h3><span class="k">盒號</span><span class="mono">' + esc(B.box) + '</span></h3>' +
        '<p class="muted">' + fmtRange(B.first, B.last) + '</p>' +
        '<p>CMD 紀錄 ' + num(B.n) + ' 筆　Port ' + esc([...B.ports].join(', ') || '—') +
        (B.fails ? '　' + catBadge('fail').replace(CATS.fail.label, '失敗 ' + B.fails) : '') + '</p>' +
        '<div class="lots">' + ([...B.lots].map(l => '<button class="chip" data-act="openlot" data-lot="' + esc(l) + '">批號 ' + esc(l) + '</button>').join('') ||
          '<span class="muted">沒有對應的批號</span>') + '</div>' +
        '<div class="detail-actions"><button class="btn small" data-act="lottl" data-lot="' + esc(B.box) + '">在時間軸查看這個盒號（含 SML / Trace）</button></div></div>').join('');
      if (hits) hits = '<div class="hits">' + hits + '</div>';
    }
    return '<div class="card"><h2>批次追蹤（批號／盒號）</h2><p class="desc">從 CMD log 整理每個批號（LOT）的進站（MVIN）、作業開始/結束、出站（MVOUT）；沒有 CMD 的時段改用 Trace 劇本帶入的同一筆指令。輸入批號或盒號查詢；點一列可看完整處理過程。</p>' +
      '<div class="filters"><input type="search" id="lotQ" placeholder="輸入批號或盒號（也可查 Recipe、機台）" value="' + esc(S.lotView.q) + '">' +
      '<span class="muted">' + lots.length + ' 個批號' + (q && S.boxes.size ? '，' + [...S.boxes.keys()].filter(b => b.toLowerCase().includes(q)).length + ' 個盒號' : '') + '</span></div>' + hits +
      (lots.length ? '<div class="tbl-wrap"><table><thead><tr><th>批號</th><th>盒號</th><th>Port</th><th>機台</th><th>Recipe</th><th>站別</th><th class="num">數量</th>' +
        '<th>進站</th><th>出站</th><th class="num">處理時間</th><th>狀態</th><th title="出站後 EAP 呼叫 MES 自動出帳（Auto Track Out）的結果，只有 Trace 看得到">自動出帳</th><th>上下貨</th><th>流程檢查</th><th class="num">失敗</th><th class="num">警報</th><th class="num">事件</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty">' + (q ? '沒有符合「' + esc(S.lotView.q) + '」的批號' : '沒有找到批號資料（需要 CMD 或 Trace log）') + '</div>') + '</div>' + detail;
  }

  /* ================= 時間軸 ================= */

  // 整個字比對：查 44BWCZ 時不要把子批 44BWCZB003 也算進來（前後不能緊接英數字）
  function wordRe(s) {
    return new RegExp('(^|[^0-9A-Za-z])' + String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![0-9A-Za-z])');
  }

  function tlMatches() {
    const f = S.tl, q = f.q.trim().toLowerCase();
    const lotRe = f.lot ? wordRe(f.lot) : null;
    return S.ev.filter(e => {
      if (!f.src[e.src]) return false;
      if (f.cat === 'any') { if (!e.cat) return false; } else if (f.cat && e.cat !== f.cat) return false;
      if (f.from != null && e.ts < f.from) return false;
      if (f.to != null && e.ts > f.to) return false;
      if (f.group && e._g !== f.group) return false;
      if (f.run != null) { const r = S.runOf.get(e.id); if (!r || r.id !== f.run) return false; }
      if (lotRe && e.lot !== f.lot && e.cassette !== f.lot && !lotRe.test(e.text)) return false; // 批號或盒號，完全比對
      if (q) { if (e._lc === undefined) e._lc = (e.tag + ' ' + e.title + ' ' + e.text).toLowerCase(); if (!e._lc.includes(q)) return false; }
      return true;
    });
  }

  function viewTimelineShell() {
    const f = S.tl;
    const catOpts = [['', '全部事件'], ['any', '只看異常']].concat(CAT_ORDER.map(c => [c, CATS[c].label]))
      .map(([v, l]) => '<option value="' + v + '"' + (f.cat === v ? ' selected' : '') + '>' + l + '</option>').join('');
    const srcChips = ['CMD', 'SML', 'TRACE'].map(s => '<button class="chip' + (f.src[s] ? ' on' : '') + '" data-act="src" data-src="' + s + '" title="' + SRC_DESC[s] + '">' +
      (f.src[s] ? '✓ ' : '') + SRC_LABEL[s] + '</button>').join('');
    const special = [];
    if (f.lot) special.push('<button class="chip on" data-act="rmlot">' + (S.boxes.has(f.lot) ? '盒號' : '批號') + '：' + esc(f.lot) + ' ✕</button>');
    if (f.run != null) special.push('<button class="chip on" data-act="rmrun">劇本執行：' + esc(f.runLabel || '') + ' ✕</button>');
    if (f.group) special.push('<button class="chip on" data-act="rmgroup" title="' + esc(f.groupLabel) + '">異常群組：' + esc(f.groupLabel.slice(0, 40)) + ' ✕</button>');
    return '<div class="card"><h2>時間軸</h2><p class="desc">三種 log 依時間合併在一起。點一列看原始內容、同 TID 的對應訊息，或前後 30 秒發生的所有事。</p>' +
      '<div class="filters">' +
      '<span class="chips">' + srcChips + '</span>' +
      '<select id="tlCat" aria-label="分類">' + catOpts + '</select>' +
      '<input type="search" id="tlQ" placeholder="搜尋文字（批號、盒號、ALID、元件名稱…）" value="' + esc(f.q) + '">' +
      '<label>從 <input type="datetime-local" step="1" id="tlFrom" value="' + toInput(f.from) + '"></label>' +
      '<label>到 <input type="datetime-local" step="1" id="tlTo" value="' + toInput(f.to) + '"></label>' +
      special.join('') +
      '<button class="btn ghost small" data-act="tlclear">清除篩選</button></div>' +
      '<div id="tlResults"></div></div>';
  }

  function renderTimelineResults(scrollToOpen) {
    const box = $('#tlResults'); if (!box) return;
    const list = tlMatches();
    const pages = Math.max(1, Math.ceil(list.length / PAGE));
    if (S.tl.page >= pages) S.tl.page = pages - 1;
    const from = S.tl.page * PAGE, slice = list.slice(from, from + PAGE);
    const rows = slice.map(e => {
      const open = S.tl.open === e.id;
      let html = '<tr class="click' + (open ? ' open' : '') + '" data-act="tlrow" data-id="' + e.id + '" id="ev' + e.id + '">' +
        '<td class="time">' + fmt(e.ts) + '</td><td>' + srcTag(e.src) + '</td><td>' + catBadge(e.cat) + '</td>' +
        '<td class="mono">' + esc(e.src === 'SML' ? e.dir + ' ' + e.tag : e.tag) + '</td><td class="wrap">' + esc(evTitle(e)) + '</td></tr>';
      if (open) html += '<tr class="detail"><td colspan="5">' + eventDetail(e) + '</td></tr>';
      return html;
    }).join('');
    const pager = pages > 1 ? '<div class="pager"><button class="btn small" data-act="page" data-p="' + (S.tl.page - 1) + '"' + (S.tl.page ? '' : ' disabled') + '>上一頁</button>' +
      '第 ' + (S.tl.page + 1) + ' / ' + pages + ' 頁<button class="btn small" data-act="page" data-p="' + (S.tl.page + 1) + '"' + (S.tl.page < pages - 1 ? '' : ' disabled') + '>下一頁</button></div>' : '';
    box.innerHTML = '<p class="count-line">符合 ' + num(list.length) + ' 筆' + (list.length > PAGE ? '，顯示第 ' + num(from + 1) + '–' + num(from + slice.length) + ' 筆' : '') + '</p>' +
      (list.length ? '<div class="tbl-wrap"><table><thead><tr><th>時間</th><th>來源</th><th>分類</th><th>標籤</th><th>內容</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + pager
        : '<div class="empty">沒有符合條件的事件</div>');
    if (scrollToOpen && S.tl.open != null) {
      const r = document.getElementById('ev' + S.tl.open);
      if (r) r.scrollIntoView({ block: 'center' });
    }
  }

  function eventDetail(e) {
    const kv = [['檔案', e.file + ' 第 ' + e.line + ' 行'], ['等級', e.level]];
    if (e.src === 'CMD') kv.push(['類型', e.dir]);
    if (e.src === 'SML') kv.push(['方向', e.way === 'Rcvd' ? 'EAP 收到（機台 → EAP）' : 'EAP 送出（EAP → 機台）'], ['訊息', e.tag + ' ' + e.name]);
    if (e.src === 'TRACE' && e.tagRaw !== e.tag) kv.push(['劇本實例', e.tagRaw]);
    if (e.component) kv.push(['元件', e.component]);
    [['批號', e.lot], ['盒號', e.cassette], ['Port', e.port], ['機台', e.eqp], ['Recipe', e.recipe], ['TID', e.tid],
      ['CEID', e.ceid && e.ceid + (ceidName(e.ceid) ? ' ' + ceidName(e.ceid) : '')], ['CEID 說明', e.ceid && (DICT.ceid[e.ceid] || {}).note],
      ['ALID', e.alid], ['ALID 說明', e.alid && DICT.alid && (DICT.alid[e.alid] || {}).note]]
      .forEach(([k, v]) => { if (v != null && v !== '') kv.push([k, v]); });
    if (e.dur != null) kv.push(['劇本耗時', fmtDur(e.dur)]);
    const raw = e.src === 'CMD' && e.data ? e.text.slice(0, e.text.indexOf('{')) + '\n' + JSON.stringify(e.data, null, 2) : e.text;

    let related = '';
    if (e.tid != null) {
      const rel = (S.tidIdx.get(e.tid) || []).filter(x => x !== e && Math.abs(x.ts - e.ts) <= 120000).slice(0, 30);
      if (rel.length) related = '<div class="related"><b>同 TID ' + e.tid + ' 的紀錄（前後 2 分鐘內）</b><table><tbody>' +
        rel.map(x => '<tr class="click" data-act="ctx" data-id="' + x.id + '"><td class="time">' + fmt(x.ts) + '</td><td>' + srcTag(x.src) + '</td><td>' + catBadge(x.cat) +
          '</td><td class="mono">' + esc(x.src === 'SML' ? x.dir + ' ' + x.tag : x.tag) + '</td><td class="wrap">' + esc(x.title) + '</td></tr>').join('') + '</tbody></table></div>';
    }
    return '<div class="kv">' + kv.map(([k, v]) => '<span><b>' + k + '</b>' + esc(v) + '</span>').join('') + '</div>' +
      '<div class="detail-actions"><button class="btn small" data-act="ctx" data-id="' + e.id + '">看前後 30 秒（全部來源）</button>' +
      (e.lot ? '<button class="btn small" data-act="openlot" data-lot="' + esc(e.lot) + '">追蹤批號 ' + esc(e.lot) + '</button>' : '') +
      (e.cassette ? '<button class="btn small" data-act="lottl" data-lot="' + esc(e.cassette) + '">盒號 ' + esc(e.cassette) + ' 的所有紀錄</button>' : '') + '</div>' +
      runSection(e) + related + '<details class="rawbox"' + (e.src !== 'CMD' || !covered(e.ts) ? ' open' : '') + '><summary>原始內容</summary><pre class="raw">' + esc(raw) + '</pre></details>';
  }

  /* ---------- 右側詳細面板：在批次追蹤、搬運頁看單筆紀錄或劇本，不離開目前頁面 ---------- */
  const drawerHist = [];
  function openDrawer(o, back) {
    let d = document.getElementById('drawer');
    if (!back) { if (d && d.classList.contains('on') && d._cur) drawerHist.push(d._cur); else drawerHist.length = 0; }
    if (!d) {
      d = document.createElement('aside');
      d.id = 'drawer';
      d.addEventListener('click', onClick);
      document.body.appendChild(d);
    }
    let title, body;
    if (o.run) {
      const r = o.run;
      title = '劇本 ' + esc(r.inst) + '　<span class="muted">' + fmt(r.ts) + '</span>';
      const lines = r.lines.map(x => '<tr class="click" data-act="ctx" data-id="' + x.id + '"><td class="time">' + fmt(x.ts, false).slice(-12) + '</td><td class="mono small">' + esc(x.component || '') + '</td><td class="wrap small">' + esc(x.title) + '</td></tr>').join('');
      body = runCard(r) + '<details class="scan-detail" open><summary>這次執行的每一行 Trace（' + r.lines.length + ' 行，點一行看原文）</summary>' +
        '<div class="tbl-wrap"><table class="mini"><tbody>' + lines + '</tbody></table></div></details>';
    } else {
      const e = o.ev;
      title = srcTag(e.src) + ' ' + esc(e.src === 'SML' ? e.dir + ' ' + e.tag : e.tag) + '　<span class="muted">' + fmt(e.ts) + '</span>';
      body = '<p class="wrap">' + esc(evTitle(e)) + '</p>' + eventDetail(e).replace('data-act="ctx" data-id="' + e.id + '">看前後 30 秒（全部來源）', 'data-act="ctxgo" data-id="' + e.id + '">到時間軸看前後 30 秒（全部來源）');
    }
    d._cur = o;
    d.innerHTML = '<div class="drawer-head">' + (drawerHist.length ? '<button class="btn small ghost" data-act="drawerback">← 返回</button>' : '') + '<h3>' + title + '</h3>' +
      '<button class="btn small ghost" data-act="drawerclose" title="關閉（Esc）">✕ 關閉</button></div><div class="drawer-body">' + body + '</div>';
    d.classList.add('on');
    d.querySelector('.drawer-body').scrollTop = 0;
  }
  function closeDrawer() { const d = document.getElementById('drawer'); if (d) d.classList.remove('on'); }
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') closeDrawer(); });

  function goTimeline(opts) {
    closeDrawer();
    S.tl =Object.assign(defaultTl(), opts || {});
    if (S.tl.focus != null) {
      const list = tlMatches();
      const idx = list.findIndex(e => e.id === S.tl.focus);
      if (idx >= 0) { S.tl.page = Math.floor(idx / PAGE); S.tl.open = S.tl.focus; }
      delete S.tl.focus;
    }
    S.tab = 'timeline';
    render();
    renderTimelineResults(true);
    if (S.tl.open == null) window.scrollTo({ top: 0 });
  }

  /* ================= 劇本串連：CMD → Trace 劇本 → SML =================
     Trace 的每一行都帶 [劇本名稱#編號]，同一次執行從「建立劇本變數／ScenarioStart」開始。
     - 劇本之間：元件寫「完成 "X" 劇本(非)同步呼叫」，緊接著建立的 X 就是被它呼叫的
     - 機台事件：[PrimaryIn] 寫「S6F11 (TID:n) 開始執行處理程序」「CEID:x 對應的邏輯元件」
     - SML：元件寫「傳送/收到 SxFy …訊息(TID=n)」，用 TID + SxFy 對到 SML log
     - CMD：CMD 名稱就是劇本名稱，取 3 秒內、參數最吻合的那一次 */

  const DICT = window.CIM_DICT || { ceid: {}, alid: {} };

  function buildRuns(ev) {
    const runs = [], runOf = new Map(), ceidAuto = new Map(), smlRuns = new Map(), runsByName = new Map();
    const byFile = new Map();
    for (const e of ev) if (e.src === 'TRACE') { let a = byFile.get(e.file); if (!a) byFile.set(e.file, a = []); a.push(e); }
    const spans = [], fileEnd = new Map();
    for (const list of byFile.values()) {
      list.sort((a, b) => a.line - b.line);
      spans.push([list[0].ts, list[list.length - 1].ts]);
      fileEnd.set(list[0].file, Math.max(...list.map(x => x.ts)));
      const open = new Map(), pending = [];
      let prim = null;
      for (const e of list) {
        const t = e.text;
        let m;
        while (pending.length && e.ts - pending[0].ts > 5000) pending.shift();
        if (e.tag === 'SYSTEM') continue;
        if (e.tagRaw === 'PrimaryIn') {
          if ((m = t.match(/(S\d+F\d+) \(TID:(\d+)\) 開始執行處理程序/))) prim = { sf: m[1], tid: +m[2], ts: e.ts, ev: e };
          else if (prim && (m = t.match(/CEID:(\w+) 對應的邏輯元件:\s*"([^"]+)"/))) {
            prim.ceid = m[1]; prim.logic = m[2];
            if (!ceidAuto.has(m[1])) ceidAuto.set(m[1], m[2]);
          }
          if ((m = t.match(/完成 "([^"]+)" 劇本(?:同步|非同步)呼叫/))) pending.push({ name: m[1], ts: e.ts, prim, comp: e.component, from: null });
          continue;
        }
        let run = open.get(e.tagRaw);
        const startish = /建立劇本LI變數|劇本沒有LI變數|產生劇本總共耗時|"ScenarioStart"/.test(t);
        if (!run || (startish && run.started)) {
          run = { id: runs.length, name: e.tag, inst: e.tagRaw, file: e.file, ts: e.ts, last: e.ts, lines: [], path: [], secs: [], ws: [],
            children: [], parent: null, prim: null, callerComp: '', warn: 0, err: 0, msg: '', end: '', started: false, dur: null };
          for (let i = pending.length - 1; i >= 0; i--) {
            const p = pending[i];
            if (p.name === e.tag) {
              pending.splice(i, 1);
              run.callerComp = p.comp || '';
              if (p.from) { run.parent = p.from; p.from.children.push(run); } else run.prim = p.prim;
              break;
            }
          }
          runs.push(run); open.set(e.tagRaw, run);
          let a = runsByName.get(run.name); if (!a) runsByName.set(run.name, a = []); a.push(run);
        }
        run.lines.push(e); runOf.set(e.id, run);
        if (e.ts > run.last) run.last = e.ts;
        const c = e.component;
        if (c === 'ScenarioStart') run.started = true;
        else if (c && run.path[run.path.length - 1] !== c) run.path.push(c);
        if (c && /^ScenarioEnd/.test(c)) run.end = c;
        if (e.dur != null) run.dur = e.dur;
        if (e.level === 'WARN') { run.warn++; if (!run.warnTitle) run.warnTitle = e.title; }
        if (e.level === 'ERROR') run.err++;
        if ((m = t.match(/完成 "([^"]+)" 劇本(?:同步|非同步)呼叫/))) pending.push({ name: m[1], ts: e.ts, from: run, comp: c });
        const re = /(傳送|收到)(S\d+F\d+) (\w+)訊息\(TID=(\d+)\)/g;
        while ((m = re.exec(t))) run.secs.push({ out: m[1] === '傳送', sf: m[2], kind: m[3], tid: +m[4], ts: e.ts, comp: c, ev: e });
        if (c && /^WS_/.test(c) && /呼叫的方法名稱/.test(t)) {
          const w = { comp: c, svc: (t.match(/呼叫的服務名稱:\s*(\S+)/) || [])[1] || '', method: (t.match(/呼叫的方法名稱:\s*(\S+)/) || [])[1] || '',
            ret: (t.match(/執行後回傳:\s*(\S+)/) || [])[1] || '', outs: [], ev: e };
          const pd = t.split('產生PD變數')[1] || '';
          const ro = /名稱:\s*(out_\w+),\s*型態:\s*\w+,\s*內容:\s*"([^"]*)"/g;
          while ((m = ro.exec(pd))) if (m[2]) w.outs.push([m[1], m[2]]);
          run.ws.push(w);
        }
        if ((m = t.match(/設定 TV\[(?:MSG_TO_REPORT|MSG_TO_EQP)\] = "([^"]+)"/))) run.msg = m[1];
      }
    }
    // Trace 的 TID 對到 SML
    const findSml = (tid, sf, ts) => (S.tidIdx.get(tid) || []).find(x => x.src === 'SML' && x.tag === sf && Math.abs(x.ts - ts) < 10000) || null;
    const addSml = (sml, run) => { if (!sml) return; let a = smlRuns.get(sml.id); if (!a) smlRuns.set(sml.id, a = []); if (!a.includes(run)) a.push(run); };
    for (const r of runs) {
      for (const s of r.secs) { s.sml = findSml(s.tid, s.sf, s.ts); addSml(s.sml, r); }
      if (r.prim) {
        if (r.prim.sml === undefined) r.prim.sml = findSml(r.prim.tid, r.prim.sf, r.prim.ts);
        addSml(r.prim.sml, r);
      }
      r.st = runStatus(r, fileEnd.get(r.file));
      markRunFail(r);
    }
    return { runs, runOf, ceidAuto, smlRuns, runsByName, traceSpans: spans };
  }

  // 失敗分支：走到名稱含 Fail/Error/NG/Abort/Timeout 的元件（送 SECS 的元件如 S10F3_SendErrorMessage 不算），或有 ERROR
  // 需注意：服務回傳 False 但劇本照常走完，或有 WARN
  const BAD_COMP = c => /Fail|Error|_NG|NG_|Abort|TimeOut|Timeout/.test(c) && !/^S\d+F\d+_/.test(c);
  /* 名稱有 Fail／Error 的元件不一定是失敗分支：例如 LG_GetTrackOutFail_Long_Msg 是 WebService 回傳 True 後「走成功路徑」去組回報訊息。
     只有「走失敗路徑」進去的，或劇本裡有 WebService 回傳 False、或不知道怎麼進去的，才算走到失敗分支 */
  function badComps(r) {
    const viaOk = new Set(), viaFail = new Set();
    for (const e of r.lines) for (const m of (e.text || '').matchAll(/走(成功|失敗)路徑\s*\(元件名稱:\s*"?([^")\s]+)"?\)/g)) (m[1] === '成功' ? viaOk : viaFail).add(m[2]);
    const wsFalse = r.ws.some(w => /^false$/i.test(w.ret));
    return r.path.filter(c => BAD_COMP(c) && (wsFalse || viaFail.has(c) || !viaOk.has(c)));
  }
  function runStatus(r, fileEnd) {
    const why = [], note = [];
    r.bad = badComps(r);
    r.bad.forEach(c => why.push('走到 ' + c));
    if (r.err) why.push(r.err + ' 行 ERROR');
    const wsFalse = r.ws.filter(w => /^false$/i.test(w.ret)).map(w => w.comp);
    if (wsFalse.length) note.push([...new Set(wsFalse)].join('、') + ' 回傳 False');
    if (why.length) return { k: 'fail', why: why.concat(note) };
    if (r.warn) note.push(r.warn + ' 行 WARN：' + (r.warnTitle || '').slice(0, 160) + (r.warn > 1 ? ' 等' : ''));
    if (note.length) return { k: 'warn', why: note };
    if (!r.end && r.dur == null && fileEnd - r.last < 30000) return { k: 'open', why: ['沒有看到結束，log 檔在這之後就結束了'] };
    return { k: 'ok', why: [] };
  }
  // 走到失敗分支的劇本：把第一個失敗元件那一行標成「失敗回報」，讓它出現在異常彙整和時間軸
  // 標題用劇本名稱（不含 #編號）加原因，同樣的失敗才會合併成一列
  function markRunFail(r) {
    for (const e of r.lines) if (e._runFail) { e.cat = e._origCat; e.title = e._origTitle; e._runFail = false; }
    if (r.st.k !== 'fail') return;
    const e = r.lines.find(x => x.component && (r.bad || []).includes(x.component)) || r.lines.find(x => x.level === 'ERROR') ||
      (r.ws.find(w => /^false$/i.test(w.ret)) || {}).ev || r.lines[0];
    e._origCat = e.cat; e._origTitle = e.title; e._runFail = true; e._lc = undefined;
    e.cat = 'fail';
    const ws = r.ws.filter(w => /^false$/i.test(w.ret)).map(w => (w.method || w.comp) + ' 回傳 False');
    e.title = '劇本 ' + r.name + ' 走到失敗分支' + (ws.length ? '：' + [...new Set(ws)].join('、') : '') + (r.msg ? '：' + r.msg : '');
  }

  const RUN_ST = {
    ok: { icon: '✓', label: '正常' },
    fail: { icon: '✕', label: '失敗分支', color: 'var(--c-fail)' },
    warn: { icon: '!', label: '需注意', color: 'var(--c-warn)' },
    open: { icon: '…', label: '沒有結束紀錄' },
  };

  function ceidName(id) {
    if (id == null) return '';
    const d = DICT.ceid && DICT.ceid[id];
    if (d && d.name) return d.name;
    const a = S.ceidAuto && S.ceidAuto.get(String(id));
    return a ? a.replace(/^LG_/, '').replace(/_\d+$/, '') : '';
  }
  function evTitle(e) {
    const n = e.ceid ? ceidName(e.ceid) : '';
    return e.title + (n ? '〔' + n + '〕' : '');
  }

  function covered(ts) { return (S.traceSpans || []).some(([a, b]) => ts >= a - 1000 && ts <= b + 1000); }

  // 一筆紀錄對應的劇本執行
  function runsForEvent(e) {
    if (e.src === 'TRACE') { const r = S.runOf.get(e.id); return r ? [r] : []; }
    if (e.src === 'SML') return S.smlRuns.get(e.id) || [];
    const cands = (S.runsByName.get(e.tag) || []).filter(r => Math.abs(r.ts - e.ts) <= 3000);
    if (cands.length) {
      // 參數最吻合的優先（CMD 的參數值會出現在劇本開頭的變數區），再比時間
      const vals = Object.values(e.data || {}).map(String).filter(v => v.length >= 3 && v !== 'NA' && v !== e.tag);
      const score = r => { const head = r.lines.slice(0, 3).map(x => x.text).join('\n'); return vals.filter(v => head.includes(v)).length; };
      cands.sort((a, b) => score(b) - score(a) || Math.abs(a.ts - e.ts) - Math.abs(b.ts - e.ts));
      return [cands[0]];
    }
    // 沒有同名劇本（例如回覆類的 CMD）：找當時正在跑、而且內容提到這個名稱的劇本
    return S.runs.filter(r => e.ts >= r.ts - 1000 && e.ts <= r.last + 1000 && r.lines.some(x => x.text.includes(e.tag))).slice(0, 3);
  }

  function rootTrigger(r) {
    const chain = [];
    let x = r;
    while (x) { chain.unshift(x); if (!x.parent) break; x = x.parent; }
    return { chain, prim: chain[0].prim };
  }

  function runBadge(st) {
    const s = RUN_ST[st.k];
    return '<span class="badge" title="' + esc(st.why.join('；')) + '"><b class="fi"' + (s.color ? ' style="color:' + s.color + '"' : '') + '>' + s.icon + '</b>' + s.label + '</span>';
  }

  function smlLine(x, extra) {
    return '<tr class="click" data-act="ctx" data-id="' + x.id + '"><td class="time">' + fmt(x.ts) + '</td><td>' + srcTag('SML') + '</td>' +
      '<td class="mono nowrap">' + esc(x.dir + ' ' + x.tag) + '</td><td class="wrap">' + esc(evTitle(x)) + (extra ? ' <span class="muted">' + esc(extra) + '</span>' : '') + '</td></tr>';
  }

  function runCard(r, depth) {
    depth = depth || 0;
    const { chain, prim } = rootTrigger(r);
    const parts = [];
    // 觸發來源
    if (prim) {
      const ce = prim.ceid ? 'CEID ' + prim.ceid + (ceidName(prim.ceid) ? '〔' + ceidName(prim.ceid) + '〕' : '') : '';
      parts.push('<div class="run-row"><b>觸發來源</b><span>機台送來 ' + esc(prim.sf) + ' ' + esc(ce) + (prim.logic ? ' → 邏輯元件 <span class="mono">' + esc(prim.logic) + '</span>' : '') +
        (prim.sml ? ' <button class="linkbtn" data-act="ctx" data-id="' + prim.sml.id + '">看 SML 原文</button>' : '') + '</span></div>');
    }
    else if (!r.parent) {
      // 外部系統送來的 CMD REQUEST（例如派工系統的 PRE_RUN_CHECK）
      const req = S.ev.find(x => x.src === 'CMD' && x.tag === r.name && x.dir === 'REQUEST' && Math.abs(x.ts - r.ts) <= 3000);
      if (req) parts.push('<div class="run-row"><b>觸發來源</b><span>外部系統送來的 CMD REQUEST <button class="linkbtn mono" data-act="ctx" data-id="' + req.id + '">' + esc(req.tag) + ' ' + fmt(req.ts) + '</button></span></div>');
    }
    if (chain.length > 1 || r.callerComp) {
      parts.push('<div class="run-row"><b>呼叫順序</b><span class="mono">' + (prim ? 'PrimaryIn → ' : '') +
        chain.map(x => x === r ? '<b>' + esc(x.inst) + '</b>' : '<button class="linkbtn mono" data-act="ctx" data-id="' + x.lines[0].id + '">' + esc(x.inst) + '</button>').join(' → ') + '</span></div>');
    }
    // 服務呼叫
    if (r.ws.length) {
      parts.push('<div class="run-row"><b>服務呼叫</b><div>' + r.ws.map(w => '<div class="ws"><span class="mono">' + esc(w.method || w.comp) + '</span>' +
        (w.svc ? ' <span class="muted">（' + esc(w.svc) + '）</span>' : '') + ' → <b' + (/^false$/i.test(w.ret) ? ' style="color:var(--c-fail)"' : '') + '>' + esc(w.ret || '?') + '</b>' +
        w.outs.map(([k, v]) => '<div class="ws-out"><span class="mono muted">' + esc(k) + '</span> ' + esc(v) + '</div>').join('') + '</div>').join('') + '</div></div>');
    }
    if (r.msg) parts.push('<div class="run-row"><b>回報訊息</b><span>' + esc(r.msg) + '</span></div>');
    // 判斷路徑
    if (r.path.length) {
      parts.push('<div class="run-row"><b>走過的元件</b><span class="path">' + r.path.map(c => {
        const bad = (r.bad || []).includes(c);
        return '<span class="pc' + (bad ? ' bad' : '') + '">' + (bad ? '✕ ' : '') + esc(c) + '</span>';
      }).join('<span class="muted"> → </span>') + '</span></div>');
    }
    // SECS 訊息
    const secs = r.secs.filter(s => s.sml);
    if (r.secs.length) {
      parts.push('<div class="run-row"><b>SECS 訊息</b><div>' + (secs.length ? '<table class="mini"><tbody>' + secs.map(s => smlLine(s.sml, s.comp)).join('') + '</tbody></table>' : '') +
        (r.secs.length > secs.length ? '<p class="muted small">' + (r.secs.length - secs.length) + ' 則在 SML log 裡找不到（SML 檔可能沒有涵蓋這段時間）：' +
          esc(r.secs.filter(s => !s.sml).map(s => (s.out ? '送 ' : '收 ') + s.sf + ' TID=' + s.tid).join('、')) + '</p>' : '') + '</div></div>');
    }
    // 呼叫的其他劇本
    if (r.children.length) {
      parts.push('<div class="run-row"><b>呼叫的劇本</b><div>' + r.children.map(ch => '<div class="child">' + runBadge(ch.st) + ' <button class="linkbtn mono" data-act="runopen" data-run="' + ch.id + '">' + esc(ch.inst) + '</button>' +
        ' <span class="muted">' + fmtDur(ch.dur) + (ch.msg ? '　' + esc(ch.msg.slice(0, 80)) : '') + '</span></div>').join('') + '</div></div>');
    }
    // 對應的 CMD
    const names = new Set([r.name, ...r.children.map(c => c.name)]);
    const mine = new Set([r, ...r.children]);
    const cmds = S.ev.filter(x => x.src === 'CMD' && names.has(x.tag) && x.ts >= r.ts - 3000 && x.ts <= r.last + 3000 && runsForEvent(x).some(y => mine.has(y))).slice(0, 12);
    if (cmds.length) {
      parts.push('<div class="run-row"><b>對應的 CMD</b><table class="mini"><tbody>' + cmds.map(x => '<tr class="click" data-act="ctx" data-id="' + x.id + '"><td class="time">' + fmt(x.ts) + '</td><td>' +
        catBadge(x.cat) + '</td><td class="mono nowrap">' + esc(x.tag) + '</td><td class="wrap">' + esc(x.title) + '</td></tr>').join('') + '</tbody></table></div>');
    }
    return '<div class="run st-' + r.st.k + '"' + (RUN_ST[r.st.k].color ? ' style="--st:' + RUN_ST[r.st.k].color + '"' : '') + '>' +
      '<div class="run-head"><b class="mono">' + esc(r.inst) + '</b>' + runBadge(r.st) +
      '<span class="muted">' + fmt(r.ts) + '　耗時 ' + fmtDur(r.dur) + (r.end ? '　結束於 ' + esc(r.end) : '') + '</span>' +
      '<span class="spacer"></span><button class="btn small" data-act="runtl" data-run="' + r.id + '">看這次執行的 ' + r.lines.length + ' 行 Trace</button></div>' +
      (r.st.why.length && r.st.k !== 'ok' ? '<p class="run-why">' + esc(r.st.why.join('；')) + '</p>' : '') +
      parts.join('') + '</div>';
  }

  function runSection(e) {
    if (e.src === 'TRACE' && !S.runOf.get(e.id)) return '';
    const rs = runsForEvent(e);
    let head, body;
    if (e.src === 'CMD') head = '對應的 Trace 劇本';
    else if (e.src === 'SML') head = e.tag === 'S6F11' ? 'EAP 怎麼處理這個事件（Trace）' : '送出或收到這則訊息的劇本（Trace）';
    else head = '這一行屬於的劇本執行';
    if (rs.length) body = rs.map(r => runCard(r)).join('');
    else if (!S.traceSpans.length) body = '<p class="muted">沒有載入 Trace 檔。</p>';
    else if (!covered(e.ts)) body = '<p class="muted">這段時間沒有 Trace 檔（目前的 Trace 只涵蓋 ' + S.traceSpans.map(([a, b]) => fmtRange(a, b)).join('、') + '）。可以用「看前後 30 秒」看同時間的 SML。</p>';
    else body = '<p class="muted">找不到對應的劇本。</p>';
    return '<div class="runs"><h4>' + head + '</h4>' + body + '</div>';
  }

  /* ================= 搬運指令（TransferJob） =================
     搬入：CEID 87501（料已移走）→ DEMAND_PROD → LoadPortDemandProd（帶機台、Port）→ 回傳 TransferJobID
     搬出：CEID 87589（可以卸盒）→ TAKE_OUT_FOUP → LoadPortDemandTakeOutFOUP（帶機台、Port、盒號）→ 回傳 TransferJobID
     TransferJobID = 盒號(8) + 產生時間 yyyyMMddHHmmss + 2 碼
     來源：有 Trace 用劇本的服務呼叫（最完整）；沒有 Trace 的時段用 CMD 的 REPORT_MSG（EAP_DEMAND_PROD / EAP_TAKEOUT_FOUP）
     到達：之後第一次讀到這個盒號（CMD GET_LOT_INFO，或 SML CEID 87532/87561）；移走：SML CEID 87501 帶這個盒號 */

  /* 盒子的實際動作（到站、移走、可上貨、可下貨、夾住、鬆開、讀到盒號）：
     CMD 只記「搬運指令有沒有產生」，盒子真的到了／被取走要看機台事件。各機台 CEID 編號不同（E0194458 到站是 8、E0194456 是 13020101），
     但 Trace 會寫出 CEID 對應的邏輯元件名稱（LG_MATERIAL_ARRIVED_…），依名稱分類；沒有 Trace 的時段用 SML 的 S6F11（CEID 對照 Trace 學到的名稱，或已知的 87501／87532／87561）。 */
  const CARRIER_KIND = [[/MATERIAL_?ARRIVED|CARRIER_?ARRIVED/i, 'arrive'], [/MATERIAL_?REMOVED|CARRIER_?REMOVED/i, 'remove'], [/REA?DY?_?TO_?UNLOAD/i, 'readyUnload'],
    [/REA?DY?_?TO_?LOAD/i, 'readyLoad'], [/UNCLAMP/i, 'unclamp'], [/CLAMP/i, 'clamp'], [/RFID/i, 'rfid']];
  const CARRIER_TXT = { arrive: '盒子到站', remove: '盒子移走', readyLoad: '可以上貨', readyUnload: '可以下貨', clamp: '夾住', unclamp: '鬆開', rfid: '讀盒號' };
  const carrierKind = logic => (CARRIER_KIND.find(([re]) => re.test(logic)) || [])[1] || null;
  function traceMachines() {
    const cnt = new Map();
    for (const e of S.ev) if (e.src === 'TRACE') for (const m of (e.text || '').matchAll(/\bE\d{7}\b/g)) { let c = cnt.get(e.file); if (!c) cnt.set(e.file, c = {}); c[m[0]] = (c[m[0]] || 0) + 1; }
    const out = new Map();
    for (const [f, c] of cnt) out.set(f, Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]);
    return out;
  }
  function buildCarrierEvents() {
    const out = [], tm = traceMachines();
    const byFile = new Map();
    for (const e of S.ev) if (e.src === 'TRACE') { let a = byFile.get(e.file); if (!a) byFile.set(e.file, a = []); a.push(e); }
    for (const [file, list] of byFile) {
      list.forEach((e, i) => {
        if (e.tagRaw !== 'PrimaryIn') return;
        const m = (e.text || '').match(/CEID:(\w+) 對應的邏輯元件:\s*"([^"]+)"/);
        if (!m) return;
        const kind = carrierKind(m[2]);
        if (!kind) return;
        // Port：後面幾行的 Check_Port 判斷值，或觸發的 SET_PORT_INFO 帶的 PORTID
        let port = '';
        for (let k = i + 1; k < Math.min(list.length, i + 12) && list[k].ts - e.ts < 1500; k++) {
          const t = list[k].text || '';
          const p = /元件名稱: "[^"]*Check_?Port"/i.test(t) ? t.match(/判斷 "(\d)" 等於 "\d" => 成立/) : t.match(/名稱: PORTID, 型態: A, 值: "(\d)"/);
          if (p) { port = 'P0' + p[1]; break; }
        }
        out.push({ ts: e.ts, ev: e, kind, ceid: m[1], logic: m[2], eqp: tm.get(file) || '', port, foup: '', src: 'TRACE' });
      });
    }
    // SML：Trace 沒涵蓋的時段
    for (const e of S.ev) {
      if (e.src !== 'SML' || e.tag !== 'S6F11') continue;
      const logic = (S.ceidAuto && S.ceidAuto.get(String(e.ceid))) || ({ 87501: 'MATERIAL_REMOVED', 87532: 'MATERIAL_ARRIVED', 87561: 'MATERIAL_ARRIVED' })[e.ceid] || '';
      const kind = carrierKind(logic);
      if (!kind || out.some(x => x.ceid === String(e.ceid) && Math.abs(x.ts - e.ts) < 3000)) continue;
      out.push({ ts: e.ts, ev: e, kind, ceid: String(e.ceid), logic, eqp: e.eqp || '', port: '', foup: ((e.text || '').match(/'(\w{8})'/) || [])[1] || '', src: 'SML' });
    }
    return out.sort((a, b) => a.ts - b.ts);
  }

  function buildJobs() {
    const jobs = [];
    S.carrier = buildCarrierEvents();
    const g = (t, re) => (t.match(re) || [])[1];
    for (const r of S.runs) {
      const w = r.ws.find(x => /^LoadPortDemand(Prod|TakeOutFOUP)$/.test(x.method));
      if (!w) continue;
      const t = w.ev.text, pre = t.split('產生PD變數')[0];
      const id = (w.outs.find(o => o[0] === 'out_TransferJobID') || [])[1] || '';
      const msg = (w.outs.find(o => o[0] === 'out_Message') || [])[1] || r.msg || '';
      jobs.push({ kind: /Prod$/.test(w.method) ? 'in' : 'out', src: 'TRACE', ts: w.ev.ts, ev: w.ev, run: r,
        eqp: g(pre, /in_EQPName, 型態: \w+, 值: "([^"]*)"/) || '', port: g(pre, /in_PortID, 型態: \w+, 值: "([^"]*)"/) || '',
        foup: g(pre, /in_FoupID, 型態: \w+, 值: "([^"]*)"/) || (id ? id.slice(0, 8) : ''), id, ok: /^true$/i.test(w.ret), msg: id ? '' : msg,
        trig: r.prim || (r.parent && rootTrigger(r).prim) || null });
    }
    // 沒有 Trace 的時段：用 CMD 的回報補上
    for (const e of S.ev) {
      if (e.src !== 'CMD' || e.tag !== 'REPORT_MSG') continue;
      const m = e.title.match(/^EAP_(DEMAND_PROD|TAKEOUT_FOUP)\s+(.*)$/);
      if (!m) continue;
      const kind = m[1] === 'DEMAND_PROD' ? 'in' : 'out', id = g(m[2], /TransferJobID_(\w+)/) || '';
      if (jobs.some(j => j.kind === kind && (id ? j.id === id : Math.abs(j.ts - e.ts) < 5000))) continue;
      const fm = S.mach && S.mach.get(e.file);
      jobs.push({ kind, src: 'CMD', ts: e.ts, ev: e, eqp: g(m[2], /EQP:(\w+)/) || (e.eqp || '') || (fm && !fm.startsWith('dir:') ? fm : ''), port: g(m[2], /Port:(\w+)/) || (e.port ? 'P0' + e.port : ''),
        foup: id ? id.slice(0, 8) : '', id, ok: e.cat !== 'fail' && !!id, msg: id ? '' : m[2], trig: null });
    }
    jobs.sort((a, b) => a.ts - b.ts);
    const s6 = S.ev.filter(e => e.src === 'SML' && e.tag === 'S6F11' && /^(87501|87532|87561)$/.test(e.ceid));
    for (const j of jobs) {
      j.lot = '';
      if (!j.foup) {
        // 產生失敗的搬出指令沒有盒號：對到同機台、在這之前最後有紀錄的批號（10 分鐘內）
        // 例如作業結束後要退盒，或進站失敗（RUN_FAIL）後要退盒
        if (j.kind === 'out') {
          let best = null, bt = j.ts - 10 * MIN;
          for (const L of S.lots) {
            if (j.eqp && L.eqps.size && !L.eqps.has(j.eqp)) continue;
            let t = -Infinity;
            for (const e of L.events) if (e.ts <= j.ts + 3000 && e.ts > t) t = e.ts;
            if (t > bt) { bt = t; best = L; }
          }
          if (best) j.lot = best.lot;
        }
        continue;
      }
      const near = e => e.ts > j.ts && e.ts - j.ts < 30 * MIN;
      if (j.kind === 'in') {
        const a = s6.find(e => near(e) && (e.ceid === '87532' || e.ceid === '87561') && e.text.includes("'" + j.foup + "'")) ||
          S.ev.find(e => near(e) && e.src === 'CMD' && e.tag === 'GET_LOT_INFO' && e.cassette === j.foup);
        if (a) j.done = a;
      } else {
        const rm = s6.find(e => near(e) && e.ceid === '87501' && e.text.includes("'" + j.foup + "'"));
        if (rm) j.done = rm;
      }
      // 上面找不到的話：用機台事件（Trace 或 SML）裡同一台、同一個 Port 的盒子到站／移走
      if (!j.done) {
        const want = j.kind === 'in' ? 'arrive' : 'remove';
        const c = S.carrier.find(x => x.kind === want && near(x) && (!x.eqp || !j.eqp || x.eqp === j.eqp) && (!x.port || !j.port || x.port === j.port) && (!x.foup || x.foup === j.foup));
        if (c) { j.done = c.ev; j.doneBy = c; }
      }
      // 同一個盒號、時間最接近的批號（CMD 可能比 Trace 早結束，所以容許到最後一筆紀錄後 2 小時）
      const cands = S.lots.filter(L => L.cassettes.has(j.foup) && j.ts >= L.first - 30 * MIN && j.ts <= L.last + 2 * HOUR);
      cands.sort((a, b) => Math.abs(a.first - j.ts) - Math.abs(b.first - j.ts));
      if (cands.length) j.lot = cands[0].lot;
    }
    return jobs;
  }

  /* 盒子到站：每一次 MATERIAL_ARRIVED（Trace／SML），沒有的話用 CMD 的 EAP_FOUP_INSTALL_EQP_CHECK（到站當下報）、
     再沒有就用 EAP_FOUP_INSTALL_EQP（讀到盒號、查完批號才報，比實際放上晚幾秒）。
     有對到搬入指令的，把到站時間補進那筆指令；對不到的（RTD 手動派貨、人工放上）另外列一列 */
  function buildArrivals() {
    const evMach = e => { if (e.eqp) return e.eqp; const m = S.mach && S.mach.get(e.file); return m && !m.startsWith('dir:') ? m : ''; };
    const cmdLike = S.ev.filter(e => e.src === 'CMD').concat(S.cmdTrace || []).sort((a, b) => a.ts - b.ts);
    const evName = e => String((e.data || {}).EVENT || '');
    const list = [];
    const sameM = (a, b) => !a || !b || a === b;
    for (const c of S.carrier || []) if (c.kind === 'arrive') list.push({ ts: c.ts, ev: c.ev, src: c.src, eqp: c.eqp, port: c.port, foup: c.foup, ceid: c.ceid, logic: c.logic, how: 'arrive' });
    for (const e of cmdLike) {
      const n = evName(e);
      if (n !== 'EAP_FOUP_INSTALL_EQP_CHECK' && n !== 'EAP_FOUP_INSTALL_EQP') continue;
      if (e.cat === 'fail') continue;
      const eqp = evMach(e), port = e.port ? 'P0' + String(e.port).replace(/^P?0?/, '') : '';
      // 同一次到站已經有紀錄（機台事件或 CHECK）就不再算：CHECK 在到站 1 秒內，INSTALL 在到站後 1 分鐘內
      const win = n === 'EAP_FOUP_INSTALL_EQP_CHECK' ? 3000 : 90 * 1000;
      if (list.some(a => sameM(a.eqp, eqp) && (!a.port || !port || a.port === port) && e.ts - a.ts <= win && a.ts - e.ts <= 3000)) continue;
      list.push({ ts: e.ts, ev: e, src: e.synth ? 'Trace' : 'CMD', eqp, port, foup: n === 'EAP_FOUP_INSTALL_EQP' ? (e.cassette || '') : '', how: n === 'EAP_FOUP_INSTALL_EQP' ? 'install' : 'check' });
    }
    list.sort((a, b) => a.ts - b.ts);
    // 同一次到站可能同時有 Trace 和 SML（不同 CEID，相差 1 秒左右）：5 秒內合併，留最早那筆、補上盒號
    const merged = [];
    for (const a of list) {
      const p = merged.find(x => a.ts - x.ts < 5000 && sameM(x.eqp, a.eqp) && (!x.port || !a.port || x.port === a.port) && (!x.foup || !a.foup || x.foup === a.foup));
      if (p) { if (!p.foup) p.foup = a.foup; if (!p.eqp) p.eqp = a.eqp; if (!p.port) p.port = a.port; continue; }
      merged.push(a);
    }
    const used = new Set();
    const out = [];
    for (const a of merged) {
      // 盒號：到站後 1 分鐘內同一台的 FOUP_INSTALL_EQP／GET_LOT_INFO
      if (!a.foup) {
        const f = cmdLike.find(e => e.cassette && e.ts >= a.ts - 2000 && e.ts - a.ts < MIN && sameM(evMach(e), a.eqp) &&
          (e.tag === 'GET_LOT_INFO' || evName(e) === 'EAP_FOUP_INSTALL_EQP') && /^\w{6,}$/.test(e.cassette) && e.cassette !== 'NA');
        if (f) { a.foup = f.cassette; if (!a.port && f.port) a.port = 'P0' + String(f.port).replace(/^P?0?/, ''); }
      }
      // 有些機台（E0194456）先報夾住才報到站：記下夾住時間，比較接近實際放上的時間
      const cl = (S.carrier || []).filter(c => c.kind === 'clamp' && sameM(c.eqp, a.eqp) && c.ts <= a.ts && a.ts - c.ts < 5000).pop();
      if (cl) a.clamp = cl;
      // 對到搬入指令：同一台、30 分鐘內、還沒被別的到站用掉
      const j = (S.jobs || []).filter(j => j.kind === 'in' && j.ok && !used.has(j) && sameM(j.eqp, a.eqp) && (!j.port || !a.port || j.port === a.port) &&
        (!j.foup || !a.foup || j.foup === a.foup) && j.ts <= a.ts && a.ts - j.ts < 30 * MIN).pop();
      if (j) {
        used.add(j); j.arrive = a;
        if (!j.done || j.done.ts > a.ts || !j.doneBy) { j.done = a.ev; j.doneBy = a; }
        continue;
      }
      // 沒有搬入指令：找派工系統（RTD）在 10 分鐘內送來的 PRE_RUN_CHECK（同盒號，或同一台）
      const prc = cmdLike.filter(e => e.tag === 'PRE_RUN_CHECK' && e.ts <= a.ts && a.ts - e.ts < 10 * MIN &&
        (a.foup ? e.cassette === a.foup : sameM(evMach(e), a.eqp))).pop();
      const prcOk = prc && cmdLike.find(e => e.tag === 'REPORT_MSG' && evName(e) === 'EAP_PRE_RUN_CHECK' && e.ts >= prc.ts && e.ts <= a.ts && (!e.cassette || !prc.cassette || e.cassette === prc.cassette));
      a.kind = 'arrive'; a.prc = prc || null; a.prcOk = prcOk || null; a.lot = '';
      if (a.foup) {
        const cands = S.lots.filter(L => L.cassettes.has(a.foup) && (!a.eqp || !L.eqps.size || L.eqps.has(a.eqp)) && a.ts >= L.first - 30 * MIN && a.ts <= L.last + 2 * HOUR);
        cands.sort((x, y) => Math.abs(x.first - a.ts) - Math.abs(y.first - a.ts));
        if (cands.length) a.lot = cands[0].lot;
      }
      if (!a.lot && prc && prc.lot) a.lot = prc.lot;
      out.push(a);
    }
    return out;
  }

  /* 各機台的 CEID 定義：Trace 收到 S6F11 時會寫「CEID:x 對應的邏輯元件:"LG_…"」，這就是 EAP 對這台機台的設定。
     SML 只有 CEID 數字，用和 Trace 重疊最多的機台當作這個 SML 檔的機台 */
  const CEID_CAT = [[/REA?DY?_?TO_?UNLOAD/i, '可以下貨'], [/REA?DY?_?TO_?LOAD/i, '可以上貨'], [/MATERIAL_?ARRIVED|CARRIER_?ARRIVED/i, '盒子到站'],
    [/MATERIAL_?REMOVED|CARRIER_?REMOVED/i, '盒子移走'], [/UNCLAMP/i, '鬆開盒子'], [/CLAMP/i, '夾住盒子'], [/RFID/i, '讀盒號'],
    [/JOB_?START/i, '作業開始'], [/JOB_?END/i, '作業結束'], [/WAFER_?COUNT/i, '片數'], [/Process_Complete/i, '單片完成'],
    [/SPC|ReportData|Measure/i, '量測資料'], [/ALARM/i, '警報'], [/RECIPE|PPID/i, 'Recipe'], [/ONLINE|OFFLINE|REMOTE|LOCAL|CONTROL/i, '連線狀態'], [/PORT|ACCESS/i, 'Port 狀態']];
  const ceidCat = logic => (CEID_CAT.find(([re]) => re.test(logic || '')) || [])[1] || '';
  function buildCeidTable() {
    const tm = traceMachines(), byEqp = new Map();
    const slot = (eqp, id) => { let m = byEqp.get(eqp); if (!m) byEqp.set(eqp, m = new Map()); let x = m.get(id); if (!x) m.set(id, x = { ceid: id, logic: '', nTrace: 0, nSml: 0, first: null, last: null }); return x; };
    for (const e of S.ev) {
      if (e.src !== 'TRACE' || e.tagRaw !== 'PrimaryIn') continue;
      const m = (e.text || '').match(/CEID:(\w+) 對應的邏輯元件:\s*"([^"]+)"/);
      if (!m) continue;
      const x = slot(tm.get(e.file) || '（機台不明）', m[1]);
      x.logic = x.logic || m[2]; x.nTrace++;
      if (!x.first || e.ts < x.first.ts) x.first = e; if (!x.last || e.ts > x.last.ts) x.last = e;
    }
    // SML 檔 → 機台
    const smlIds = new Map();
    for (const e of S.ev) if (e.src === 'SML' && e.ceid) { let s = smlIds.get(e.file); if (!s) smlIds.set(e.file, s = new Set()); s.add(String(e.ceid)); }
    const smlMach = new Map();
    for (const [f, ids] of smlIds) {
      let best = '', bn = 1;
      for (const [eqp, m] of byEqp) { const n = [...ids].filter(i => m.has(i)).length; if (n > bn) { bn = n; best = eqp; } }
      smlMach.set(f, best);
    }
    for (const e of S.ev) {
      if (e.src !== 'SML' || !e.ceid) continue;
      const x = slot(smlMach.get(e.file) || 'SML（機台不明）', String(e.ceid));
      x.nSml++;
      if (!x.first || e.ts < x.first.ts) x.first = e; if (!x.last || e.ts > x.last.ts) x.last = e;
    }
    for (const m of byEqp.values()) for (const x of m.values()) {
      const d = (DICT.ceid || {})[x.ceid] || {};
      x.dict = d.name ? d : null;
      x.cat = ceidCat(x.logic) || (x.logic ? '' : ceidCat(d.name || ''));
    }
    return { byEqp, smlMach };
  }

  /* ================= 機台與 Port 狀態（SET_PORT_INFO） =================
     EAP 用 S1F3 問機台，再用 SetPortInfo 回報：連線狀態、每個 Port 的 IDLE/BUSY、存取模式 AUTO（天車）/ MANUAL（人工）
     沒有 Trace 的時段，用要貨失敗訊息裡的 Conn_Status / Port_Status / Access_Mode 補上 */

  function buildPorts() {
    const recs = [];
    const g = (t, n) => (t.match(new RegExp(n + ', 型態: \\w+, 值: "([^"]*)"')) || [])[1] || '';
    for (const r of S.runs) {
      for (const e of r.lines) {
        if (!/呼叫的方法名稱: SetPortInfo/.test(e.text)) continue;
        const t = e.text.split('產生PD變數')[0];
        const rt = rootTrigger(r), root = { prim: rt.prim, name: rt.chain[0].name, callerComp: rt.chain[0].callerComp };
        recs.push({ ts: e.ts, ev: e, src: 'TRACE', eqp: g(t, 'eqpName'), port: g(t, 'portId'), conn: g(t, 'connStatus'),
          status: g(t, 'portIdStatus'), access: g(t, 'portAccessMode'),
          why: root.prim ? 'CEID ' + root.prim.ceid + (ceidName(root.prim.ceid) ? ' ' + ceidName(root.prim.ceid) : '') : root.name !== 'SET_PORT_INFO' ? root.name : (root.callerComp || '定時更新') });
      }
    }
    for (const j of S.jobs || []) {
      if (j.src !== 'CMD' || !j.msg) continue;
      const m = j.msg.match(/Conn_Status:(\w*)\s*\|\s*Port_Status:(\w*)\s*\|\s*Access_Mode:(\w*)/);
      if (m) recs.push({ ts: j.ts, ev: j.ev, src: 'CMD', eqp: j.eqp, port: j.port, conn: m[1], status: m[2], access: m[3], why: '要貨失敗訊息' });
    }
    recs.sort((a, b) => a.ts - b.ts);
    // 派工系統（RTD）這台機台的模式：只出現在要貨／退盒的回覆訊息裡（RTD_Mode、RTD_Port_Status）
    //   RTD_Mode:SELECT → 派工系統是選批模式，EAP 自己要貨會被拒絕；空值 → 派工系統沒設定；要貨成功 → 推定是 AUTO；「Port 不存於系統中」→ 派工系統沒登記這個 Port
    const rtd = [];
    for (const j of S.jobs || []) {
      const t = j.msg || '', what = j.kind === 'in' ? '要貨' : '退盒';
      const base = { ts: j.ts, ev: j.ev, src: j.src, eqp: j.eqp, port: j.port };
      const m = t.match(/RTD_Mode:(\w*)\s*\|\s*RTD_Port_Status:(\w*)/);
      if (m) rtd.push(Object.assign(base, { mode: m[1] || '空', portSt: m[2] || '', why: what + '失敗訊息' + (m[1] ? '' : '（RTD_Mode 是空的）') }));
      else if (/不存於系統中/.test(t)) rtd.push(Object.assign(base, { mode: '未登記', portSt: '', why: what + '失敗：派工系統沒有 ' + (j.port || '這個 Port') }));
      else if (j.ok && j.kind === 'in') rtd.push(Object.assign(base, { mode: 'AUTO', portSt: '', why: '要貨成功（' + j.id + '），推定派工系統是 AUTO' }));
    }
    // 派工系統送派工檢查（PRE_RUN_CHECK）後盒子到站，但 EAP 沒有要貨、沒有搬運單 → 是派工系統選批派貨，推斷當時是 SELECT。
    // AUTO 模式下派工系統也會送派工檢查，但那時 EAP 有搬入指令（到站會對到那筆指令，不會出現在這裡），所以不會誤判
    const hms = t => fmt(t, false).slice(-8);
    for (const a of S.arrivals || []) {
      if (!a.prc || !a.eqp) continue;
      rtd.push({ ts: a.prc.ts, ev: a.prc, src: a.prc.synth ? 'Trace' : 'CMD', eqp: a.eqp, port: a.port, mode: 'SELECT', portSt: '', inferred: true,
        why: '推斷：派工系統 ' + hms(a.prc.ts) + ' 送派工檢查' + (a.lot || a.prc.lot ? '（' + (a.lot || a.prc.lot) + '）' : '') + '，' + hms(a.ts) + ' 盒子到站，EAP 沒有要貨也沒有搬運單，所以是派工系統選批派貨' });
    }
    rtd.sort((a, b) => a.ts - b.ts);
    // 只留「有變化」的紀錄，另外記下每個機台、Port 的全部紀錄供查詢
    const last = new Map(), changes = [];
    for (const x of recs) {
      const k = x.eqp + '|' + x.port, p = last.get(k);
      // HeartBeat 斷線時只知道連線狀態，Port 狀態和存取模式是劇本預設值，沿用前一筆
      if (x.why === 'HeartBeat') { x.why = 'HeartBeat（連線檢查）'; if (p) { x.status = p.status; x.access = p.access; } }
      x.changed = !p ? [] : ['conn', 'status', 'access'].filter(f => p[f] !== x[f]);
      if (!p || x.changed.length) changes.push(x);
      last.set(k, x);
    }
    return { recs, changes, last, rtd };
  }

  // 某時間點某機台（Port）的存取模式：取之前 12 小時內最近一筆；沒有的話取之後 1 小時內最早一筆
  function accessAt(eqp, port, ts) {
    let before = null, after = null;
    for (const x of (S.ports || { recs: [] }).recs) {
      if (x.eqp !== eqp || (port && x.port !== port) || !MODE_TXT[x.access] || /HeartBeat/.test(x.why)) continue;
      if (x.ts <= ts + 5000) { if (ts - x.ts <= 12 * HOUR && (!before || x.ts >= before.ts)) before = x; }
      else if (x.ts - ts <= 3 * HOUR && (!after || x.ts < after.ts)) after = x;
    }
    return before || after;
  }

  const MODE_TXT = { AUTO: '天車', MANUAL: '人工', UNK: '不確定', SEL: '天車（手動派貨）' };
  function modeBadge(m) {
    if (!m) return '<span class="muted">—</span>';
    const one = (k, pre) => flowBadge(k === 'AUTO' || k === 'SEL' ? 'auto' : k === 'MANUAL' ? 'manual' : 'before', (pre || '') + MODE_TXT[k]);
    if (!m.load && !m.unload) return one(m.kind);
    const a = m.load && m.load.kind, b = m.unload && m.unload.kind;
    if (a && a === b) return one(a);
    return [a ? one(a, '上 ') : '', b ? one(b, '下 ') : ''].filter(Boolean).join(' ');
  }

  /* 派工系統主動送的派工檢查（PRE_RUN_CHECK）之後多久盒子到站。
     到站時間依序取：機台回報到站（Trace／SML）、FOUP_INSTALL_EQP(_CHECK)、帶這個盒號的 GET_LOT_INFO，都沒有就用進站時間。
     5 分鐘內到站才算（10/29 天車搬入是 1.5～2 分鐘） */
  function rtdDelivery(L, tIn, eqp, arr) {
    const evs = L.events.concat((L.loose || []).map(x => x.e));
    const prc = evs.filter(e => e.tag === 'PRE_RUN_CHECK' && e.ts <= tIn && e.ts >= tIn - 30 * MIN).pop();
    if (!prc) return null;
    const okEv = evs.find(e => e.tag === 'REPORT_MSG' && (e.data || {}).EVENT === 'EAP_PRE_RUN_CHECK' && e.ts >= prc.ts && e.ts <= tIn);
    if (okEv && okEv.cat === 'fail') return null;
    const base = okEv ? okEv.ts : prc.ts;
    let arrive = null, how = '';
    if (arr && arr.ts >= base && arr.ts <= tIn) { arrive = arr.ts; how = '機台回報到站'; }
    if (arrive == null) {
      const fi = evs.filter(e => e.ts >= base && e.ts <= tIn && (/FOUP_INSTALL/.test((e.data || {}).EVENT || '') || (e.tag === 'GET_LOT_INFO' && (!e.cassette || L.cassettes.has(e.cassette))))).sort((a, b) => a.ts - b.ts)[0];
      if (fi) { arrive = fi.ts; how = fi.tag === 'GET_LOT_INFO' ? '讀到盒號、查批號' : '盒子放上機台'; }
    }
    if (arrive == null) { arrive = tIn; how = '以進站時間計'; }
    if (arrive - base > 5 * MIN) return null;
    return { prc, okEv, base, arrive, how };
  }

  /* 上貨、下貨分開判斷，因為常常不一樣（例如人工放上、天車搬走）：
     上貨：有成功的搬入指令才算天車；Port 是 AUTO 但沒有成功的搬入指令（例如要貨都因 RTD Mode 不是 AUTO 失敗）→ 不確定；MANUAL → 人工
     下貨：有成功的搬出指令（TransferJobID）→ 天車；搬出指令失敗（例如 Access Mode 不是 AUTO）→ 人工；都沒有就看出站時的存取模式 */
  function markModes() {
    for (const j of S.jobs.concat(S.arrivals || [])) {
      const x = accessAt(j.eqp, j.port, j.ts);
      j.mode = x ? { kind: x.access } : null;
    }
    for (const L of S.lots) {
      L.mode = null;
      const eqp = L.mach || [...L.eqps][0], port = [...L.ports][0];
      const sameEqp = j => !j.eqp || !eqp || j.eqp === eqp || L.eqps.has(j.eqp);
      const portId = port ? 'P0' + port : '';
      const acc = t => eqp && (accessAt(eqp, portId, t) || accessAt(eqp, '', t));
      // 上貨
      const tIn = L.mvin != null ? L.mvin : L.first;
      let load = null;
      const inJob = S.jobs.find(j => j.kind === 'in' && j.ok && sameEqp(j) && (isLotAt(L, j.lot, j.ts) || (j.foup && L.cassettes.has(j.foup))) && j.ts <= tIn + MIN && j.ts >= tIn - 2 * HOUR);
      if (L.mvin == null && !inJob) { /* 沒進站（例如只做派工檢查的測試批）：不判斷 */ }
      else if (inJob) load = { kind: 'AUTO', why: '有搬入指令 ' + inJob.id + (inJob.done ? '，盒子在指令產生後 ' + fmtDur(inJob.done.ts - inJob.ts) + ' 到達' : '（沒看到到達紀錄）') };
      else {
        const x = acc(tIn);
        const failed = S.jobs.filter(j => j.kind === 'in' && !j.ok && sameEqp(j) && (!j.port || !portId || j.port === portId) && j.ts <= tIn && j.ts >= tIn - 2 * HOUR);
        const fw = failed.length ? '；進站前 2 小時內這個 Port 要貨 ' + failed.length + ' 次，全部失敗' + (/RTD Mode不是AUTO/.test(failed[failed.length - 1].msg || '') ? '（RTD Mode 不是 AUTO）' : '') : '';
        const arr = [...S.carrier].reverse().find(c => c.kind === 'arrive' && c.ts <= tIn && c.ts >= tIn - HOUR && (!c.eqp || !eqp || c.eqp === eqp));
        const aw = arr ? '；機台在 ' + fmt(arr.ts, false).slice(-8) + ' 回報盒子到站（' + arr.logic + '），但前面沒有搬入指令' : '';
        // 派工系統是 SELECT 時：製造部在派工系統手動選批派貨 → 派工系統送 PRE_RUN_CHECK → 天車把盒子夾過來。
        // 不經 EAP 要貨（DEMAND_PROD 會被「RTD Mode不是AUTO」拒絕），所以 EAP 沒有搬入指令，但一樣是天車上貨
        const rtd = rtdDelivery(L, tIn, eqp, arr);
        const recentManual = x && x.access === 'MANUAL' && rtd && rtd.arrive - x.ts < 30 * MIN;
        if (rtd && !recentManual) {
          const rm = (S.ports.rtd || []).filter(r => r.eqp === eqp && r.mode !== '未登記' && !r.inferred && r.ts <= rtd.arrive + 30 * MIN && rtd.arrive - r.ts < 12 * HOUR).pop();
          load = { kind: 'SEL', why: '製造部手動派貨（派工模式 ' + (rm ? rm.mode === '空' ? '未設定，' + fmt(rm.ts, false).slice(-8) + ' 的紀錄' : rm.mode + '，' + fmt(rm.ts, false).slice(-8) + ' 的紀錄' : '沒有紀錄') + '）：' +
            '派工系統 ' + fmt(rtd.prc.ts, false).slice(-8) + ' 送派工檢查（PRE_RUN_CHECK）' + (rtd.okEv ? '，' + fmt(rtd.okEv.ts, false).slice(-8) + ' 通過' : '') +
            '，' + fmtDur(rtd.arrive - rtd.base) + ' 後天車把盒子放上機台（' + rtd.how + '）。這種派貨不經 EAP 要貨，所以沒有搬入指令' + fw +
            (x && x.access === 'MANUAL' ? '。最後一次看到 Port 是 MANUAL（' + fmt(x.ts, false) + '），之後沒有紀錄；天車放貨時 Port 應已切 AUTO' : '') };
        }
        else if (x && x.access === 'AUTO') load = { kind: 'UNK', why: 'Port 是 AUTO（' + fmt(x.ts, false) + '），但沒有成功的搬入指令' + fw + aw + '，可能是人工放上或用其他方式派車，log 無法確定' };
        else if (x && x.access === 'MANUAL') load = { kind: 'MANUAL', why: '進站時 ' + x.port + ' 的存取模式 MANUAL（' + fmt(x.ts, false) + '），沒有成功的搬入指令' };
      }
      // 下貨
      let unload = null;
      const tOut = L.mvout != null ? L.mvout : L.jobEnd != null ? L.jobEnd : null;
      if (tOut != null) {
        const outs = S.jobs.filter(j => j.kind === 'out' && sameEqp(j) && (isLotAt(L, j.lot, j.ts) || (j.foup && L.cassettes.has(j.foup))) && j.ts >= tOut - 2 * MIN && j.ts <= tOut + HOUR);
        const ok = outs.find(j => j.ok), bad = outs.find(j => !j.ok);
        if (ok) unload = { kind: 'AUTO', why: '有搬出指令 ' + ok.id + (ok.done ? '，盒子在指令產生後 ' + fmtDur(ok.done.ts - ok.ts) + ' 被取走' : '（log 裡沒看到盒子被取走的紀錄）') };
        else if (bad) unload = { kind: 'MANUAL', why: '搬出指令產生失敗：' + String(bad.msg || '').split(',')[0].slice(0, 80) };
        else { const x = acc(tOut); if (x && MODE_TXT[x.access]) unload = { kind: x.access === 'AUTO' ? 'UNK' : 'MANUAL', why: '沒有搬出指令紀錄，出站時存取模式 ' + x.access }; }
      }
      if (!load && !unload) continue;
      const kind = load && unload ? (load.kind === unload.kind ? load.kind : 'MIX') : (load || unload).kind;
      L.mode = { kind, load, unload, why: [load ? '上貨：' + load.why : '', unload ? '下貨：' + unload.why : ''].filter(Boolean).join('。') };
    }
    const pool = lotAlarmPool(S.ev);
    for (const L of S.lots) L.xfer = xferAlarms(L, pool);
  }

  /* 上下貨期間的機台警報（不在「進站～出站」裡，所以作業期間的警報卡片看不到）：
     上貨：派工檢查（或搬入指令）到進站；沒有的話取進站前 10 分鐘
     下貨：出站（沒有就用作業結束）到盒子被取走後 2 分鐘；沒看到取走就到搬出指令後 15 分鐘（再沒有就出站後 15 分鐘）
     兩段都不超過同一台機台下一批的第一筆紀錄。E84 是天車和 Load Port 的交握，這兩段的 E84 警報代表天車放貨／取貨的交握出問題 */
  function xferAlarms(L, pool) {
    const eqp = L.mach || [...L.eqps][0] || '';
    const sameEqp = j => !j.eqp || !eqp || j.eqp === eqp || L.eqps.has(j.eqp);
    const mine = (j, kind) => j.kind === kind && sameEqp(j) && (isLotAt(L, j.lot, j.ts) || (j.foup && L.cassettes.has(j.foup)));
    const next = S.lots.filter(o => o !== L && (o.mach || [...o.eqps][0]) === eqp && o.first > (L.mvin != null ? L.mvin : L.first)).sort((a, b) => a.first - b.first)[0];
    const cap = next ? next.first : Infinity;
    const out = { load: null, unload: null };
    const pick = (lo, hi) => pool.filter(a => {
      const q = a.eqp || (a.src === 'CMD' && S.mach ? S.mach.get(a.file) : '') || '';
      return a.ts >= lo && a.ts <= hi && (!q || q.startsWith('dir:') || !eqp || q === eqp || L.eqps.has(q));
    });
    if (L.mvin != null) {
      const evs = L.events.concat((L.loose || []).map(x => x.e));
      const prc = evs.filter(e => e.tag === 'PRE_RUN_CHECK' && e.ts <= L.mvin && e.ts >= L.mvin - 30 * MIN)[0];
      const inJob = S.jobs.filter(j => mine(j, 'in') && j.ok && j.ts <= L.mvin && j.ts >= L.mvin - 2 * HOUR).pop();
      const lo = prc ? prc.ts : inJob ? inJob.ts : L.mvin - 10 * MIN;
      out.load = { lo, hi: L.mvin, from: prc ? '派工檢查' : inJob ? '搬入指令' : '進站前 10 分鐘', alarms: pick(lo, L.mvin) };
    }
    const tOut = L.mvout != null ? L.mvout : L.jobEnd;
    if (tOut != null) {
      const outJob = S.jobs.filter(j => mine(j, 'out') && j.ts >= tOut - 2 * MIN && j.ts <= tOut + HOUR)[0];
      let hi = outJob && outJob.done ? outJob.done.ts + 2 * MIN : outJob ? outJob.ts + 15 * MIN : tOut + 15 * MIN;
      const to = outJob && outJob.done ? '盒子被取走後 2 分鐘' : outJob ? '搬出指令後 15 分鐘' : '出站後 15 分鐘';
      // 同一台機台換成別的盒子的搬運指令（例如另一個盒子退盒），之後的警報就不算這批
      const other = S.jobs.find(j => j.foup && !L.cassettes.has(j.foup) && sameEqp(j) && j.ts > tOut && j.ts < hi);
      // CMD 的搬運紀錄時間是回報時間，指令本身會早一點，所以往前留 1 分鐘
      hi = Math.min(hi, cap, other ? other.ts - MIN : Infinity);
      out.unload = { lo: tOut, hi, to, job: outJob, alarms: pick(tOut, hi) };
    }
    return out;
  }

  /* ---------- 機台模式時間軸 ----------
     每台機台一張：連線、各 Port 存取模式、派工系統模式、上機批號，依時間畫成色帶。
     一個狀態從這筆紀錄持續到下一筆不同的紀錄；第一筆之前沒有資料就留白。
     顏色只分四類（天車可用／人工・本機／選批／其他），每段都寫出文字，不只靠顏色 */
  const MT_CLASS = v => /^(ONLINE_REMOTE|AUTO)$/.test(v) ? 'mt-auto' : /^(ONLINE_LOCAL|MANUAL)$/.test(v) ? 'mt-manual' : v === 'SELECT' ? 'mt-select' : 'mt-other';
  const MT_TXT = { ONLINE_REMOTE: '遠端 REMOTE', ONLINE_LOCAL: '本機 LOCAL', OFFLINE: '離線 OFFLINE', AUTO: 'AUTO', MANUAL: 'MANUAL', SELECT: 'SELECT', '空': '未設定', '未登記': '未登記' };
  function machineTimeline() {
    const P = S.ports || {};
    const recs = (P.recs || []).filter(x => x.eqp), rtd = (P.rtd || []).filter(x => x.eqp);
    const eqps = [...new Set(recs.map(x => x.eqp).concat(rtd.map(x => x.eqp)))].sort();
    if (!eqps.length) return '';
    // 最後一筆同狀態紀錄之後超過 30 分鐘都沒有紀錄：實線只畫到最後一筆後 10 分鐘，後面畫成「沒有紀錄」
    const GAP = 30 * MIN, HOLD = 10 * MIN;
    const segs = (list, val, end) => {
      const out = [];
      for (const x of list) {
        const v = val(x);
        if (!v) continue;
        const cur = out[out.length - 1];
        if (cur && cur.v === v && x.ts - cur.last <= GAP) { cur.n++; cur.last = x.ts; continue; }
        if (cur) cur.to = x.ts;
        out.push({ v, from: x.ts, last: x.ts, to: end, x, n: 1 });
      }
      return out;
    };
    const cards = eqps.map(eqp => {
      const r = recs.filter(x => x.eqp === eqp && !/HeartBeat/.test(x.why) || (x.eqp === eqp && x.conn === 'OFFLINE'));
      const rdAll = rtd.filter(x => x.eqp === eqp);
      // 「Port 不存於系統中」是派工系統沒登記這個 Port，不是模式；另外寫成註記，沒有其他模式紀錄時才畫進來
      const unreg = rdAll.filter(x => x.mode === '未登記');
      const rd = rdAll.length > unreg.length ? rdAll.filter(x => x.mode !== '未登記') : rdAll;
      const lots = S.lots.filter(L => L.mach === eqp || (!L.mach && L.eqps.has(eqp)));
      const ts = r.map(x => x.ts).concat(rd.map(x => x.ts), lots.map(L => L.first), lots.map(L => L.last));
      let lo = Math.min(...ts), hi = Math.max(...ts);
      if (hi - lo < 10 * MIN) { lo -= 5 * MIN; hi += 5 * MIN; }
      const pct = t => ((t - lo) / (hi - lo) * 100).toFixed(3);
      const hm = t => fmt(t, false).slice(-8);
      const bar = (s, label, extra) => {
        const solidTo = s.to - s.last > GAP ? Math.min(s.to, s.last + HOLD) : s.to;
        const w = Math.max(0.15, (solidTo - s.from) / (hi - lo) * 100);
        const tip = label + '｜' + hm(s.from) + ' ～ ' + (solidTo >= hi ? '最後' : hm(solidTo)) + '（最後一筆 ' + hm(s.last) + '）' + (extra ? '｜' + extra : '');
        let h = '<button class="mt-seg ' + MT_CLASS(s.v) + '" style="left:' + pct(s.from) + '%;width:' + w.toFixed(3) + '%" title="' + esc(tip) + '" data-act="ctx" data-id="' + s.x.ev.id + '"><span>' + esc(label) + '</span></button>';
        if (solidTo < s.to) {
          const gw = (s.to - solidTo) / (hi - lo) * 100;
          h += '<span class="mt-gap" style="left:' + pct(solidTo) + '%;width:' + gw.toFixed(3) + '%" title="' + esc(hm(s.last) + ' 之後' + (s.to >= hi ? '' : '到 ' + hm(s.to)) + ' 沒有紀錄，這段期間的狀態不確定（最後看到的是 ' + label + '）') + '"><span>沒有紀錄</span></span>';
        }
        return h;
      };
      const lane = (name, sub, html) => '<div class="mt-lane"><div class="mt-name">' + name + (sub ? '<small>' + sub + '</small>' : '') + '</div><div class="mt-track">' + html + '</div></div>';
      const lanes = [];
      const conn = segs(r, x => x.conn, hi);
      if (conn.length) lanes.push(lane('連線', '', conn.map(s => bar(s, MT_TXT[s.v] || s.v, '依據：' + s.x.why + (s.n > 1 ? '，同狀態 ' + s.n + ' 筆' : ''))).join('')));
      const ports = [...new Set(r.map(x => x.port).filter(Boolean))].sort();
      for (const p of ports) {
        const a = segs(r.filter(x => x.port === p), x => x.access, hi);
        if (a.length) lanes.push(lane(p + ' 存取模式', 'AUTO＝天車', a.map(s => bar(s, (MT_TXT[s.v] || s.v), '依據：' + s.x.why)).join('')));
      }
      const m = segs(rd, x => x.mode, hi);
      const rdWhy = s => {
        let w = s.x.why + (s.x.portSt ? '，RTD Port ' + s.x.portSt : '');
        if (s.x.inferred) {
          const ok = rd.find(x => !x.inferred && x.mode === s.v && x.ts >= s.from && x.ts <= s.last);
          w += ok ? '；' + hm(ok.ts) + ' ' + ok.why + '確認是 ' + s.v : '；這段沒有要貨回覆訊息可以確認';
        }
        return w;
      };
      lanes.push(lane('派工模式', 'RTD', m.length ? m.map(s => bar(s, MT_TXT[s.v] || s.v, rdWhy(s))).join('')
        : '<span class="mt-none">沒有紀錄（只出現在要貨／退盒的回覆訊息裡）</span>'));
      if (lots.length) lanes.push(lane('上機批號', '進站～出站', lots.map(L => {
        const a = L.mvin != null ? L.mvin : L.first, b = L.mvout != null ? L.mvout : L.last;
        const ld = L.mode && L.mode.load ? '上貨 ' + MODE_TXT[L.mode.load.kind] : '';
        const w = Math.max(0.4, (b - a) / (hi - lo) * 100);
        return '<button class="mt-seg mt-lot" style="left:' + pct(a) + '%;width:' + w.toFixed(3) + '%" title="' + esc(L.vkey + '｜' + hm(a) + ' ～ ' + hm(b) + (ld ? '｜' + ld : '')) + '" data-act="openlot" data-lot="' + esc(L.vkey) + '"><span>' + esc(L.vkey) + '</span></button>';
      }).join('')));
      const tk = timeTicks(lo, hi, 8);
      let prev = null;
      const axis = tk.ticks.map(t => { const s = '<span style="left:' + pct(t) + '%">' + tickLabel(t, tk.step, prev) + '</span>'; prev = t; return s; }).join('');
      const grid = tk.ticks.map(t => '<i style="left:' + pct(t) + '%"></i>').join('');
      const ports0 = [...new Set(unreg.map(x => x.port).filter(Boolean))];
      const note = unreg.length && rd !== rdAll ? '<p class="muted small" style="margin:4px 0 0">另外：派工系統沒有登記 ' + esc(ports0.join('、') || '這台的 Port') +
        '（退盒／要貨失敗訊息「Port 不存於系統中」' + unreg.length + ' 次，' + hm(unreg[0].ts) + ' ～ ' + hm(unreg[unreg.length - 1].ts) + '），所以天車無法派車取貨</p>' : '';
      return '<div class="mt-card"><h3>' + esc(eqp) + ' <span class="muted small">' + fmt(lo, false) + ' ～ ' + fmt(hi, false) + '</span></h3>' + note +
        '<div class="mt-body"><div class="mt-grid">' + grid + '</div>' + lanes.join('') + '<div class="mt-lane mt-axisrow"><div class="mt-name"></div><div class="mt-axis">' + axis + '</div></div></div></div>';
    });
    const key = [['mt-auto', '天車可用（REMOTE、AUTO）'], ['mt-manual', '人工／本機（LOCAL、MANUAL）'], ['mt-select', '派工系統選批（SELECT）'], ['mt-other', '其他（離線、未設定、未登記）']]
      .map(([c, t]) => '<span class="mt-key"><i class="' + c + '"></i>' + t + '</span>').join('');
    return '<div class="card"><h2>機台模式時間軸</h2><p class="desc">每台機台的連線、各 Port 存取模式、派工系統（RTD）模式，和同一時間在機台上的批號。' +
      '一個狀態從這筆紀錄持續到下一筆不同的紀錄，第一筆之前留白；超過 30 分鐘沒有任何紀錄的時段畫成虛線「沒有紀錄」，那段期間的狀態不確定；滑過色塊看起訖時間和依據，點色塊看原始紀錄，點批號打開批號頁。' +
      '派工模式只出現在要貨／退盒的回覆訊息：<b>SELECT</b> 時 EAP 自己要貨會被拒絕（「RTD Mode不是AUTO」），改由派工系統選批後送派工檢查。' +
      '另外，派工系統送派工檢查後盒子到站、EAP 卻沒有要貨也沒有搬運單，也推斷當時是 SELECT，從派工檢查那一刻開始畫（滑過色塊會寫「推斷」）。</p>' +
      '<div class="mt-keys">' + key + '</div>' + cards.join('') + '</div>';
  }

  function viewPorts() {
    const P = S.ports || { changes: [], last: new Map() };
    const tl = '';
    if (!P.recs || !P.recs.length) return tl + '<div class="card"><h2>機台與 Port 狀態</h2><div class="empty">沒有 SET_PORT_INFO 紀錄（需要 Trace，或 CMD 的要貨失敗訊息）</div></div>';
    const cur = [...P.last.values()].sort((a, b) => (a.eqp + a.port).localeCompare(b.eqp + b.port));
    const curRows = cur.map(x => '<tr><td class="mono">' + esc(x.eqp) + '</td><td>' + esc(x.port) + '</td><td class="mono">' + esc(x.conn) + '</td><td>' + esc(x.status) + '</td>' +
      '<td>' + esc(x.access) + ' ' + (MODE_TXT[x.access] ? modeBadge({ kind: x.access }) : '') + '</td><td class="time"><button class="linkbtn" data-act="ctx" data-id="' + x.ev.id + '">' + fmt(x.ts, false) + '</button></td></tr>').join('');
    const hl = (x, f) => x.changed.includes(f) ? '<b>' + esc(x[f]) + '</b>' : esc(x[f]);
    const chRows = P.changes.map(x => '<tr><td class="time"><button class="linkbtn" data-act="ctx" data-id="' + x.ev.id + '">' + fmt(x.ts, false) + '</button></td>' +
      '<td class="mono">' + esc(x.eqp) + '</td><td>' + esc(x.port) + '</td><td class="mono">' + hl(x, 'conn') + '</td><td>' + hl(x, 'status') + '</td><td>' + hl(x, 'access') + '</td>' +
      '<td>' + (x.changed.length ? '變更：' + x.changed.map(f => ({ conn: '連線', status: 'Port 狀態', access: '存取模式' })[f]).join('、') : '<span class="muted">第一筆</span>') + '</td>' +
      '<td class="muted">' + esc(x.why) + '</td><td>' + srcTag(x.src) + '</td></tr>').join('');
    return tl + '<div class="card"><h2>機台與 Port 狀態</h2><p class="desc">來自 SET_PORT_INFO：EAP 用 S1F3 問機台後回報給系統。' +
      '存取模式 <b>AUTO</b> = 天車上下貨，<b>MANUAL</b> = 人工上下貨。自動派工要同時符合：連線 ONLINE_REMOTE、Port IDLE、存取模式 AUTO、派工系統（RTD）這台機台設成 AUTO 且有登記這個 Port。' +
      '沒有 Trace 的時段用要貨失敗訊息裡的狀態補上。</p>' +
      '<h3>最後狀態</h3><div class="tbl-wrap"><table><thead><tr><th>機台</th><th>Port</th><th>連線</th><th>Port 狀態</th><th>存取模式</th><th>時間</th></tr></thead><tbody>' + curRows + '</tbody></table></div>' +
      '<h3>狀態變化（只列有改變的時間點，粗體是變動的欄位）</h3><div class="tbl-wrap"><table><thead><tr><th>時間</th><th>機台</th><th>Port</th><th>連線</th><th>Port 狀態</th><th>存取模式</th><th>變更</th><th>觸發</th><th>來源</th></tr></thead><tbody>' + chRows + '</tbody></table></div></div>';
  }

  /* ================= GB 全域變數（EAP 記住的狀態） =================
     Trace 條件式的運算結果「設定 GB[名稱] = "值"」。PortA_xxx = P01、PortB_xxx = P02（C、D 依序）。
     MVIN 時把 MES 的批號資料寫進 PortX_*，機台事件（PrimaryIn）時讀出來用，盒子移走後清成 0。 */
  const GB_KEY = ['LOTID', 'CASSETTEID', 'PortState', 'Scenario_Next_Index', 'RECIPE', 'WAFERSLOT', 'DEVICE', 'LOTOPER'];
  const GB_NOISE = /^(RTHM_|LT_LotID$)/;
  // 清空的寫法各機台不同：0、NA、N/A、NULL、NONE、空字串都算「沒有東西」
  const gbEmpty = v => !v || /^(0|NA|N\/A|NULL|NONE|-)$/i.test(String(v).trim());

  function buildGB() {
    const fileEqp = {};
    ((S.ports || {}).recs || []).forEach(x => { if (x.src === 'TRACE' && x.eqp && !fileEqp[x.ev.file]) fileEqp[x.ev.file] = x.eqp; });
    const recs = [], cur = new Map();
    for (const e of S.ev) {
      if (e.src !== 'TRACE' || e.text.indexOf('設定 GB[') < 0) continue;
      for (const m of e.text.matchAll(/設定 GB\[(\w+)\] = "([^"]*)"/g)) {
        const name = m[1], val = m[2];
        if (/_MACH_NAME$/.test(name) && !gbEmpty(val) && !fileEqp[e.file]) fileEqp[e.file] = val;
        const eqp = fileEqp[e.file] || '';
        const pm = name.match(/^(?:TestSch_)?Port([A-D])_(.+)$/);
        const k = eqp + '|' + name, prev = cur.get(k);
        cur.set(k, val);
        const run = S.runOf.get(e.id);
        recs.push({ ts: e.ts, ev: e, eqp, port: pm ? 'P0' + (pm[1].charCodeAt(0) - 64) : '', field: pm ? pm[2] : name, name, val, prev, changed: prev !== val,
          scen: run ? run.name : e.tag, run });
      }
    }
    // 同一次劇本執行對同一個 Port 的變更合成一筆
    const changes = [];
    for (const r of recs) {
      if (!r.changed) continue;
      const gk = (r.run ? 'r' + r.run.id : 'e' + r.ev.id) + '|' + r.eqp + '|' + (r.port || (GB_NOISE.test(r.name) ? 'noise' : 'global'));
      let c = changes.length && changes[changes.length - 1].gk === gk ? changes[changes.length - 1] : null;
      if (!c) { c = { gk, ts: r.ts, ev: r.ev, eqp: r.eqp, port: r.port, noise: !r.port && GB_NOISE.test(r.name), scen: r.scen, run: r.run, items: [] }; changes.push(c); }
      const old = c.items.find(x => x.field === r.field);
      if (old) old.val = r.val; else c.items.push({ field: r.field, prev: r.prev, val: r.val });
    }
    for (const c of changes) {
      c.items.sort((a, b) => (GB_KEY.indexOf(a.field) + 1 || 99) - (GB_KEY.indexOf(b.field) + 1 || 99));
      const lot = c.items.find(x => x.field === 'LOTID');
      c.lot = lot && !gbEmpty(lot.val) ? lot.val : '';
      // 批號被清成 0／NA（盒子移走）
      c.clear = !!(c.port && lot && !c.lot && (!gbEmpty(lot.prev) || c.items.some(x => x.field === 'PortState' && x.val === 'MATERIAL_REMOVED')));
    }
    return { recs, changes };
  }

  /* GB 變數沒清掉的檢查（機故、異常結束後 PortX_* 沒有被清成 0，下一批會被當成上一批）：
     1. 寫入新批號時，Port 上還記著另一批（上一批沒清掉）
     2. 盒子到達 Port（MATERIAL_ARRIVED）時，Port 上還記著上一批
     3. CMD 對某批做作業開始／結束、出站、退盒等動作時，EAP 記的 Port 批號是另一批 */
  const GB_CMD_TAGS = new Set(['JOB_STATUS', 'MVOUT', 'WAFER_COUNT', 'E142_OTHER_INFO_INSERT', 'TAKE_OUT_FOUP', 'RUN_FAIL', 'CASSETTE_FUNCTION', 'EQP_MSG']);
  function gbIssues(recs) {
    const issues = [], st = new Map();
    const cmd = S.ev.filter(e => e.src === 'CMD' && e.lot && e.port && GB_CMD_TAGS.has(e.tag) && covered(e.ts));
    const items = recs.map(r => ({ ts: r.ts, r })).concat(cmd.map(e => ({ ts: e.ts, e }))).sort((a, b) => a.ts - b.ts);
    const seen = new Set();
    const lotOf = (eqp, port) => st.get(eqp + '|Port' + String.fromCharCode(64 + +port.replace(/\D/g, '')) + '_LOTID');
    const empty = gbEmpty;
    for (const it of items) {
      if (it.r) {
        const r = it.r;
        if (r.port && r.field === 'LOTID' && !empty(r.val)) {
          const cur = st.get(r.eqp + '|' + r.name);
          if (!empty(cur) && cur !== r.val) issues.push({ kind: 'overwrite', ts: r.ts, ev: r.ev, eqp: r.eqp, port: r.port, old: cur, lot: r.val, scen: r.scen,
            text: '寫入新批號 ' + r.val + ' 時，' + r.port + ' 上還記著 ' + cur + '（上一批沒清掉）' });
        }
        if (r.port && r.field === 'PortState' && r.val === 'MATERIAL_ARRIVED') {
          const cur = lotOf(r.eqp, r.port);
          if (!empty(cur)) issues.push({ kind: 'arrive', ts: r.ts, ev: r.ev, eqp: r.eqp, port: r.port, old: cur, lot: '', scen: r.scen,
            text: '盒子放上 ' + r.port + ' 時，EAP 還記著上一批 ' + cur + '（盒子移走時沒清掉）' });
        }
        st.set(r.eqp + '|' + r.name, r.val);
      } else {
        const e = it.e, L = lotAt(e.lot, e.ts);
        const eqp = e.eqp || (L && [...L.eqps][0]) || '';
        const cur = lotOf(eqp, String(e.port));
        if (empty(cur) || cur === e.lot) continue;
        const k = eqp + e.port + e.lot + cur;
        const old = issues.find(x => x.key === k);
        if (old) { old.n++; continue; }
        issues.push({ kind: 'mismatch', key: k, n: 1, ts: e.ts, ev: e, eqp, port: 'P0' + e.port, old: cur, lot: e.lot, scen: e.tag,
          text: 'CMD 對 ' + e.lot + ' 做 ' + e.tag + (e.data && e.data.JOB_STATUS ? ' ' + e.data.JOB_STATUS : '') + '，但 EAP 記的 P0' + e.port + ' 批號是 ' + cur });
      }
    }
    return issues;
  }

  function gbIssueTable(list) {
    const K = { overwrite: '上一批沒清掉', arrive: '到站時沒清掉', mismatch: '批號不一致' };
    return '<div class="tbl-wrap"><table class="mini"><thead><tr><th>時間</th><th>機台</th><th>Port</th><th>類型</th><th>說明</th><th>相關批號</th></tr></thead><tbody>' +
      list.map(i => '<tr class="click" data-act="ctx" data-id="' + i.ev.id + '"><td class="time">' + fmt(i.ts, false) + '</td><td class="mono">' + esc(i.eqp) + '</td><td>' + esc(i.port) + '</td>' +
        '<td>' + flowBadge('missing', K[i.kind]) + '</td><td class="wrap">' + esc(i.text) + (i.n > 1 ? '（共 ' + i.n + ' 筆）' : '') + '</td>' +
        '<td class="nowrap">' + [i.old, i.lot].filter(Boolean).map(l => '<button class="linkbtn mono" data-act="openlot" data-lot="' + esc(l) + '">' + esc(l) + '</button>').join(' ') + '</td></tr>').join('') +
      '</tbody></table></div>';
  }

  function gbItems(c, max) {
    let show = c.items.filter(x => GB_KEY.includes(x.field) || !c.port).slice(0, max);
    if (!show.length) show = c.items.slice(0, 4);
    const rest = c.items.length - show.length;
    const one = x => '<span class="gbv"><b>' + esc(x.field) + '</b> ' + (x.prev != null ? '<s class="muted">' + esc(x.prev || '空') + '</s> → ' : '') + esc(x.val || '空') + '</span>';
    return show.map(one).join(' ') + (rest > 0 ? ' <details class="inline"><summary class="muted small">另外 ' + rest + ' 個欄位</summary>' + c.items.filter(x => !show.includes(x)).map(one).join(' ') + '</details>' : '');
  }

  function viewGB() {
    const G = S.gb || { changes: [] };
    if (!G.changes.length) return '<div class="card"><h2>EAP 記錄的 Port 狀態（GB 全域變數）</h2><div class="empty">沒有 GB 變數紀錄（需要 Trace）</div></div>';
    const portCh = G.changes.filter(c => c.port), glob = G.changes.filter(c => !c.port && !c.noise), noise = G.changes.filter(c => c.noise);
    const iss = G.issues || [];
    const issueBox = '<div class="flow" id="gbcheck"><div class="flow-head"><h3>GB 變數檢查　<span class="muted">上一批的批號／盒號有沒有清掉</span></h3>' +
      (iss.length ? flowBadge('missing', iss.length + ' 個問題') : flowBadge('ok', '沒有發現問題')) + '</div>' +
      (iss.length ? gbIssueTable(iss) : '') +
      '<p class="muted small">檢查三件事：① MVIN 寫入新批號時 Port 上是否還記著別批 ② 盒子放上 Port（MATERIAL_ARRIVED）時是否還記著上一批 ③ CMD 對某批做作業開始／結束、出站、退盒時，EAP 記的 Port 批號是否是同一批。' +
      '機故或異常結束後 PortX_* 沒清成 0，EAP 收到機台事件時會用錯批號，後面那批就可能失敗。只檢查有 Trace 的時段。</p></div>';
    const row = c => '<tr class="click" data-act="ctx" data-id="' + c.ev.id + '"><td class="time">' + fmt(c.ts, false) + '</td><td class="mono">' + esc(c.eqp || '—') + '</td>' +
      (c.port !== undefined ? '<td>' + esc(c.port || '—') + '</td>' : '') +
      '<td class="mono small">' + (c.run ? '<button class="linkbtn" data-act="runopen" data-run="' + c.run.id + '">' + esc(c.scen) + '</button>' : esc(c.scen)) + '</td>' +
      '<td class="wrap">' + (c.clear ? flowBadge('before', '清掉批號（盒子離開 Port）') + ' ' : c.lot ? flowBadge('ok', '寫入批號 ' + c.lot) + ' ' : '') + gbItems(c, 8) + '</td></tr>';
    const head = '<thead><tr><th>時間</th><th>機台</th><th>Port</th><th>哪個劇本改的</th><th>變更（舊值 → 新值）</th></tr></thead>';
    return '<div class="card"><h2>EAP 記錄的 Port 狀態（GB 全域變數）</h2><p class="desc">GB 是 EAP 所有劇本共用的全域變數，只在 Trace 看得到。MVIN 時把 MES 的批號資料寫進 PortA_*（P01）、PortB_*（P02），' +
      '之後收到機台事件時用它知道 Port 上是哪一批，盒子移走後清成 0。這裡只列出值有改變的時間點，同一次劇本執行的變更合成一列；粗體是欄位名稱，刪除線是舊值。</p>' + issueBox +
      '<h3>每個 Port</h3><div class="tbl-wrap"><table>' + head + '<tbody>' + portCh.map(row).join('') + '</tbody></table></div>' +
      (glob.length ? '<h3>其他全域狀態（連線、警報、功能開關等）</h3><div class="tbl-wrap"><table>' + head + '<tbody>' + glob.map(row).join('') + '</tbody></table></div>' : '') +
      (noise.length ? '<details class="scan-detail"><summary>燈號（RTHM_LightTower、LT_LotID）' + noise.length + ' 次變化</summary><div class="tbl-wrap"><table>' + head + '<tbody>' + noise.map(row).join('') + '</tbody></table></div></details>' : '') + '</div>';
  }

  // 批號頁：EAP 什麼時候把這批寫進哪個 Port、記錄的內容、什麼時候清掉
  function gbCard(L) {
    const ch = (S.gb || { changes: [] }).changes.filter(c => c.port);
    const sets = ch.filter(c => isLotAt(L, c.lot, c.ts));
    const iss = ((S.gb || {}).issues || []).filter(i => isLotAt(L, i.lot, i.ts) || isLotAt(L, i.old, i.ts));
    const issHtml = iss.length ? '<div class="flow-warn"><b style="color:var(--c-fail)">⚠ GB 變數有問題</b>' + gbIssueTable(iss) + '</div>' : '';
    if (!sets.length) return iss.length ? '<div class="flow"><div class="flow-head"><h3>EAP 記錄的 Port 資料</h3></div>' + issHtml + '</div>' : '';
    const out = sets.map(s => {
      const after = ch.filter(c => c.eqp === s.eqp && c.port === s.port && c.ts >= s.ts && (c === s || c.ts > s.ts));
      const end = after.find(c => c !== s && (c.clear || (c.lot && c.lot !== L.lot)));
      const during = after.filter(c => !end || c.ts < end.ts || c === end);
      const val = f => { let v = ''; during.filter(c => c !== end).forEach(c => c.items.forEach(x => { if (x.field === f && !gbEmpty(x.val)) v = x.val; })); return v; };
      const box = val('CASSETTEID'), rcp = val('RECIPE');
      const boxOk = !box || L.cassettes.has(box), rcpOk = !rcp || !L.recipe || L.recipe.indexOf(rcp) === 0 || rcp.indexOf(L.recipe) === 0;
      const states = during.flatMap(c => c.items.filter(x => x.field === 'PortState' || x.field === 'Scenario_Next_Index').map(x => ({ c, x })));
      return '<div class="small" style="margin:6px 0"><b>' + esc(s.eqp) + ' ' + esc(s.port) + '</b>　' +
        '寫入 <button class="linkbtn" data-act="ctx" data-id="' + s.ev.id + '">' + fmt(s.ts, false).slice(-8) + '</button>（' + esc(s.scen) + '）　' +
        (end ? '清掉 <button class="linkbtn" data-act="ctx" data-id="' + end.ev.id + '">' + fmt(end.ts, false).slice(-8) + '</button>（' + esc(end.scen) + '）' : '<span class="muted">log 結束前沒有清掉</span>') + '</div>' +
        '<div class="kv">' + [['盒號', box, boxOk], ['Recipe', rcp, rcpOk], ['片數', val('WAFERSLOT')], ['站別', val('LOTOPER')], ['產品', val('DEVICE')], ['PID', val('PID')]]
          .filter(x => x[1]).map(([k, v, ok]) => '<span><b>' + k + '</b>' + esc(v) + (ok === false ? ' <b style="color:var(--c-fail)">⚠ 和 CMD 不一致</b>' : '') + '</span>').join('') + '</div>' +
        (states.length ? '<p class="small">Port 狀態變化：' + states.map(({ c, x }) => '<button class="linkbtn" data-act="ctx" data-id="' + c.ev.id + '">' + fmt(c.ts, false).slice(-8) + '</button> ' +
          esc(x.field === 'PortState' ? x.val : '下一步 ' + x.val)).join(' → ') + '</p>' : '');
    }).join('');
    return '<div class="flow"><div class="flow-head"><h3>EAP 記錄的 Port 資料　<span class="muted">Trace 的 GB 全域變數</span></h3>' +
      (iss.length ? flowBadge('missing', iss.length + ' 個問題') : flowBadge('ok', '沒有殘留上一批')) + '</div>' + issHtml + out +
      '<p class="muted small">EAP 收到機台事件時，是用這裡記錄的批號判斷 Port 上是哪一批；盒號或 Recipe 和 CMD 不一致時會標出來。</p></div>';
  }

  // 到站是怎麼知道的
  function arriveHow(a) {
    if (a.how === 'arrive') return (a.logic || '到站') + (a.ceid ? '（CEID ' + a.ceid + '，' + (a.src === 'SML' ? 'SML' : 'Trace') + '）' : '');
    if (a.how === 'check') return 'EAP_FOUP_INSTALL_EQP_CHECK（CMD，到站當下報）';
    return 'EAP_FOUP_INSTALL_EQP（CMD，讀到盒號後才報，比實際放上晚幾秒）';
  }
  const clampNote = a => a && a.clamp ? '　這台先報夾住：<button class="linkbtn" data-act="ctx" data-id="' + a.clamp.ev.id + '">' + fmt(a.clamp.ts, false).slice(-8) + '</button>（早 ' + fmtDur(a.ts - a.clamp.ts) + '）' : '';
  function arriveRow(a, withLot) {
    const t0 = a.prcOk || a.prc;
    const why = a.prc ? '派工系統（RTD）手動派貨，EAP 沒有搬運單' : '前 10 分鐘沒有搬入指令或派工檢查，可能是人工放上';
    return '<tr class="arrive-row"><td class="nowrap">⇣ 到站</td><td class="mono">' + esc(a.eqp || '—') + '</td><td>' + esc(a.port || '—') + '</td>' +
      '<td class="nowrap">' + (a.mode ? esc(a.mode.kind) : '<span class="muted">—</span>') + '</td>' +
      '<td class="time">' + (a.prc ? '<button class="linkbtn" data-act="ctx" data-id="' + a.prc.id + '">' + fmt(a.prc.ts, false).slice(-8) + '</button> <span class="muted">PRE_RUN_CHECK</span>' : '<span class="muted">—</span>') + '</td>' +
      '<td class="time"><span class="muted">沒有搬入指令</span></td>' +
      '<td class="mono">' + (a.foup ? '<button class="linkbtn mono" data-act="lottl" data-lot="' + esc(a.foup) + '">' + esc(a.foup) + '</button>' : '—') + '</td>' +
      (withLot ? '<td class="mono">' + (a.lot ? '<button class="linkbtn mono" data-act="openlot" data-lot="' + esc(a.lot) + '">' + esc(a.lot) + '</button>' : '—') + '</td>' : '') +
      '<td class="mono small muted">—</td>' +
      '<td class="nowrap">' + flowBadge(a.prc ? 'ok' : 'pending', '已到達') + ' <button class="linkbtn" data-act="ctx" data-id="' + a.ev.id + '">' + (withLot ? fmt(a.ts, false) : fmt(a.ts, false).slice(-8)) + '</button>' +
      (t0 ? ' <span class="muted">派工檢查後 ' + fmtDur(a.ts - t0.ts) + '</span>' : '') +
      '<div class="muted small wrapmsg">' + esc(arriveHow(a)) + clampNote(a) + '</div><div class="muted small wrapmsg">' + why + '</div></td>' +
      '<td><span class="muted">' + esc(a.src) + '</span></td></tr>';
  }

  function jobRows(list, withLot) {
    return list.map(j => {
      if (j.kind === 'arrive') return arriveRow(j, withLot);
      const st = j.ok ? (j.done ? 'ok' : 'pending') : 'missing';
      const stText = j.ok ? (j.done ? (j.kind === 'in' ? '已到達' : '已移走') : '後續沒有紀錄') : '產生失敗';
      return '<tr><td class="nowrap">' + (j.kind === 'in' ? '⇣ 搬入' : '⇡ 搬出') + '</td><td class="mono">' + esc(j.eqp) + '</td><td>' + esc(j.port || '—') + '</td>' +
        '<td class="nowrap">' + (j.mode ? esc(j.mode.kind) : '<span class="muted">—</span>') + '</td>' +
        '<td class="time">' + (j.trig ? '<button class="linkbtn" data-act="ctx" data-id="' + (j.trig.sml ? j.trig.sml.id : j.trig.ev.id) + '">' + fmt(j.trig.ts, false).slice(-8) + '</button> <span class="muted">CEID ' + esc(j.trig.ceid || '') + '</span>' : '<span class="muted">—</span>') + '</td>' +
        '<td class="time nowrap"><button class="linkbtn" data-act="ctx" data-id="' + j.ev.id + '">' + (withLot ? fmt(j.ts, false) : fmt(j.ts, false).slice(-8)) + '</button>' + (j.trig ? ' <span class="muted">+' + fmtDur(j.ts - j.trig.ts) + '</span>' : '') + '</td>' +
        '<td class="mono">' + (j.foup ? '<button class="linkbtn mono" data-act="lottl" data-lot="' + esc(j.foup) + '">' + esc(j.foup) + '</button>' : '—') + '</td>' +
        (withLot ? '<td class="mono">' + (j.lot ? '<button class="linkbtn mono" data-act="openlot" data-lot="' + esc(j.lot) + '">' + esc(j.lot) + '</button>' : '—') + '</td>' : '') +
        '<td class="mono small">' + esc(j.id || '—') + '</td>' +
        '<td class="nowrap">' + flowBadge(st, stText) + (j.done ? ' <button class="linkbtn" data-act="ctx" data-id="' + j.done.id + '">' + fmt(j.done.ts, false).slice(-8) + '</button> <span class="muted">' + fmtDur(j.done.ts - j.ts) + '</span>' : '') +
        (j.arrive ? '<div class="muted small wrapmsg">' + esc(arriveHow(j.arrive)) + clampNote(j.arrive) + '</div>' : '') +
        (j.msg ? '<div class="muted small wrapmsg" title="' + esc(j.msg) + '">' + esc(j.msg.split('|')[0].replace(/^EQP:\w+,?\s*/, '').replace(/,\s*Conn_Status:.*$/, '').trim().slice(0, 80)) + '</div>' : '') + '</td>' +
        '<td>' + (j.src === 'TRACE' ? '<button class="linkbtn" data-act="runopen" data-run="' + j.run.id + '">劇本</button>' : '<span class="muted">CMD</span>') + '</td></tr>';
    }).join('');
  }
  const JOB_HEAD = (withLot) => '<thead><tr><th>種類</th><th>機台</th><th>Port</th><th title="當時 Port 的存取模式（SET_PORT_INFO）">存取模式</th><th>觸發</th><th>指令產生</th><th>盒號</th>' + (withLot ? '<th>批號</th>' : '') +
    '<th>TransferJobID</th><th>結果（到達／移走時間、花多久）</th><th>來源</th></tr></thead>';

  function viewTransfer() {
    const jobs = S.jobs || [], arr = S.arrivals || [];
    const n = k => jobs.filter(k).length;
    const tiles = [['搬入指令', n(j => j.kind === 'in')], ['搬出指令', n(j => j.kind === 'out')], ['產生失敗', n(j => !j.ok)],
      ['到站（沒有搬入指令）', arr.length],
      ['平均搬入時間', (() => { const d = jobs.filter(j => j.kind === 'in' && j.done).map(j => j.done.ts - j.ts); return d.length ? fmtDur(Math.round(d.reduce((a, b) => a + b, 0) / d.length)) : '—'; })()]]
      .map(([k, v]) => '<div class="tile static"><div class="k">' + k + '</div><div class="v">' + (typeof v === 'number' ? num(v) : v) + '</div></div>').join('');
    return machineTimeline() + '<div class="card"><h2>搬運指令</h2><p class="desc">EAP 向派工系統（RTD）要求搬入或搬出盒子的紀錄。' +
      '搬入：機台報「料已移走」（CEID 87501）後，DEMAND_PROD 呼叫 LoadPortDemandProd；搬出：機台報「可以卸盒」（CEID 87589）後，TAKE_OUT_FOUP 呼叫 LoadPortDemandTakeOutFOUP。' +
      '成功會回傳 TransferJobID（盒號 + 產生時間）。有 Trace 的時段資料最完整；沒有 Trace 時改用 CMD 的回報，沒有觸發時間。' +
      '盒子到站的時間來自機台回報的 MATERIAL_ARRIVED（Trace／SML），沒有的話用 CMD 的 EAP_FOUP_INSTALL_EQP_CHECK／EAP_FOUP_INSTALL_EQP。' +
      '沒有搬入指令的到站（RTD 手動派貨、人工放上）另外列成「⇣ 到站」。</p>' +
      '<div class="tiles">' + tiles + '</div>' +
      (jobs.length || arr.length ? '<div class="tbl-wrap"><table>' + JOB_HEAD(true) + '<tbody>' + jobRows(jobs.concat(arr).sort((a, b) => a.ts - b.ts), true) + '</tbody></table></div>' : '<div class="empty">沒有搬運指令紀錄</div>') + '</div>' +
      viewCeidByEqp() + viewPorts() + viewGB();
  }

  function jobCard(L) {
    const jobs = (S.jobs || []).concat(S.arrivals || []).filter(j => isLotAt(L, j.lot, j.ts)).sort((a, b) => a.ts - b.ts);
    if (!jobs.length) return '';
    return '<div class="flow"><div class="flow-head"><h3>搬運指令　<span class="muted">這個批號的盒子被要求搬入或搬出的紀錄</span></h3></div>' +
      '<div class="tbl-wrap"><table>' + JOB_HEAD(false) + '<tbody>' + jobRows(jobs, false) + '</tbody></table></div></div>';
  }

  /* ================= 劇本耗時 ================= */

  function viewScenario() {
    const q = S.scenView.q.trim().toLowerCase();
    const key = S.scenView.sort;
    const list = S.scen.filter(s => s.n && (!q || s.tag.toLowerCase().includes(q)))
      .sort((a, b) => key === 'n' ? b.n - a.n : key === 'avg' ? b.avg - a.avg : key === 'issue' ? (b.timeout + b.warn + b.error) - (a.timeout + a.warn + a.error) : b.max - a.max);
    const top = Math.max(1, ...list.map(s => s.max));
    const rows = list.map(s => '<tr><td class="mono"><b>' + esc(s.tag) + '</b></td><td class="num">' + num(s.n) + '</td>' +
      '<td class="num">' + fmtDur(s.avg) + '</td><td class="num">' + fmtDur(s.p95) + '</td>' +
      '<td><div class="bar-cell"><i style="width:' + Math.max(2, (s.max / top) * 140) + 'px"></i><span class="num">' + fmtDur(s.max) + '</span></div></td>' +
      '<td class="time"><button class="linkbtn" data-act="ctx" data-id="' + s.maxEv.id + '">' + fmt(s.maxEv.ts, false) + '</button></td>' +
      '<td class="num">' + (s.timeout || '') + '</td><td class="num">' + (s.warn || '') + '</td><td class="num">' + (s.error || '') + '</td></tr>').join('');
    const sortOpts = [['max', '最長耗時'], ['avg', '平均耗時'], ['n', '執行次數'], ['issue', '逾時 / WARN / ERROR 數']]
      .map(([v, l]) => '<option value="' + v + '"' + (key === v ? ' selected' : '') + '>' + l + '</option>').join('');
    return '<div class="card"><h2>劇本耗時</h2><p class="desc">從 Trace 的「執行劇本流程總共耗時」統計每個劇本的執行時間，找出偏慢或常出問題的流程。點「最長發生於」可看當時前後發生的事。</p>' +
      '<div class="filters"><input type="search" id="scenQ" placeholder="搜尋劇本名稱…" value="' + esc(S.scenView.q) + '">' +
      '<label>排序 <select id="scenSort">' + sortOpts + '</select></label></div>' +
      (list.length ? '<div class="tbl-wrap"><table><thead><tr><th>劇本</th><th class="num">次數</th><th class="num">平均</th><th class="num">P95</th><th>最長</th><th>最長發生於</th>' +
        '<th class="num">逾時</th><th class="num">WARN</th><th class="num">ERROR</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<div class="empty">沒有劇本耗時資料（需要 Trace log）</div>') + '</div>' + viewCeid();
  }

  // CEID 對照表：SML 出現過的 CEID + 字典檔 + Trace 自動對應
  function viewCeid() {
    const cnt = new Map();
    for (const e of S.ev) if (e.src === 'SML' && e.ceid) { const c = cnt.get(e.ceid) || { n: 0, first: e }; c.n++; cnt.set(e.ceid, c); }
    const ids = new Set([...cnt.keys(), ...S.ceidAuto.keys(), ...Object.keys(DICT.ceid || {})]);
    if (!ids.size) return '';
    const rows = [...ids].sort((a, b) => (cnt.get(b) || { n: 0 }).n - (cnt.get(a) || { n: 0 }).n || (+a) - (+b)).map(id => {
      const d = (DICT.ceid || {})[id] || {}, auto = S.ceidAuto.get(id), c = cnt.get(id);
      const src = d.name ? (d.source === 'guess' ? '字典檔（推測）' : '字典檔') : auto ? 'Trace 自動' : '—';
      return '<tr><td class="mono num">' + esc(id) + '</td><td>' + esc(ceidName(id) || '（未知）') + '</td><td class="mono">' + esc(auto || '—') + '</td>' +
        '<td class="wrap">' + esc(d.note || '') + '</td><td class="nowrap">' + src + '</td>' +
        '<td class="num">' + (c ? '<button class="linkbtn" data-act="ceidtl" data-ceid="' + esc(id) + '">' + num(c.n) + '</button>' : '0') + '</td></tr>';
    }).join('');
    return '<div class="card"><h2>CEID 對照表</h2><p class="desc">機台事件代碼的意思。名稱先看字典檔 <span class="mono">data/dictionary.js</span>，沒有的話用 Trace 裡「CEID 對應的邏輯元件」自動產生。' +
      '要補充或修正，直接編輯字典檔後重新整理網頁。點次數可在時間軸列出這個 CEID 的所有事件。</p>' +
      '<div class="tbl-wrap"><table><thead><tr><th class="num">CEID</th><th>名稱</th><th>Trace 邏輯元件</th><th>說明</th><th>來源</th><th class="num">SML 次數</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  // 各機台的 CEID 定義（Trace 的「CEID 對應的邏輯元件」）
  function viewCeidByEqp() {
    const t = S.ceidTbl;
    if (!t || !t.byEqp.size) return '';
    const KEY = ['盒子到站', '盒子移走', '夾住盒子', '鬆開盒子', '讀盒號', '可以上貨', '可以下貨', '作業開始', '作業結束'];
    const eqps = [...t.byEqp.keys()].sort();
    const blocks = eqps.map(eqp => {
      const m = t.byEqp.get(eqp);
      const rows = [...m.values()].sort((a, b) => {
        const ia = KEY.indexOf(a.cat), ib = KEY.indexOf(b.cat);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || (+a.ceid) - (+b.ceid);
      });
      const sum = KEY.slice(0, 2).map(k => { const x = rows.find(r => r.cat === k); return x ? k.replace('盒子', '') + ' ' + x.ceid : ''; }).filter(Boolean).join('、');
      const smlFiles = [...t.smlMach].filter(([, e]) => e === eqp).map(([f]) => f);
      const body = rows.map(x => '<tr><td class="mono num">' + esc(x.ceid) + '</td><td class="mono">' + esc(x.logic || '—') + '</td>' +
        '<td class="nowrap">' + (x.cat ? esc(x.cat) : '<span class="muted">—</span>') + '</td>' +
        '<td class="wrap small">' + (x.dict ? esc(x.dict.name) + (x.dict.note ? '：' + esc(x.dict.note) : '') : '') + '</td>' +
        '<td class="num">' + (x.nTrace || '') + '</td><td class="num">' + (x.nSml ? '<button class="linkbtn" data-act="ceidtl" data-ceid="' + esc(x.ceid) + '">' + num(x.nSml) + '</button>' : '') + '</td>' +
        '<td class="time nowrap">' + (x.first ? '<button class="linkbtn" data-act="ctx" data-id="' + x.first.id + '">' + fmt(x.first.ts, false) + '</button>' : '') + '</td></tr>').join('');
      return '<details class="ceid-eqp"' + (eqps.length <= 3 ? ' open' : '') + '><summary><b class="mono">' + esc(eqp) + '</b>　' + rows.length + ' 個 CEID' +
        (sum ? '　<span class="muted">' + esc(sum) + '</span>' : '') + (smlFiles.length ? '　<span class="muted small">SML：' + esc(smlFiles.join('、')) + '</span>' : '') + '</summary>' +
        '<div class="tbl-wrap"><table><thead><tr><th class="num">CEID</th><th>EAP 設定的邏輯元件</th><th>分類（從名稱判斷）</th><th>字典檔</th>' +
        '<th class="num">Trace 次數</th><th class="num">SML 次數</th><th>第一次出現</th></tr></thead><tbody>' + body + '</tbody></table></div></details>';
    }).join('');
    return '<div class="card"><h2>各機台的 CEID 定義</h2><p class="desc">每台機台的事件代碼（CEID）編號都不一樣（例如到站：E0194458 是 8、E0194456 是 13020101）。' +
      '這裡整理 Trace 收到機台事件時寫的「CEID:x 對應的邏輯元件:"LG_…"」，也就是 EAP 對這台機台的設定；分類是從元件名稱判斷的。' +
      '只會列出這段 log 裡發生過的事件，完整定義要看機台原廠的 GEM／SECS 手冊或 EAP 的設定。SML 只有 CEID 數字，用和 Trace 重疊最多的機台當作 SML 的機台。</p>' + blocks + '</div>';
  }

  /* ================= 事件處理 ================= */

  function onClick(ev) {
    const t = ev.target.closest('[data-act]');
    if (!t || ev.target.closest('input[type=checkbox]')) return;
    const a = t.dataset.act;
    if (a === 'tlcat') goTimeline({ cat: t.dataset.cat });
    else if (a === 'range') goTimeline({ from: +t.dataset.from, to: +t.dataset.to });
    else if (a === 'anomcat') { S.anom.cat = t.dataset.cat; S.anom.open = null; render(); }
    else if (a === 'gocheck') { S.tab = 'transfer'; render(); const x = document.getElementById('gbcheck'); if (x) x.scrollIntoView({ block: 'start' }); }
    else if (a === 'anomby') { S.anom.by = t.dataset.by; S.anom.openLot = null; S.anom.openSub = null; render(); }
    else if (a === 'anomlot') { S.anom.openLot = S.anom.openLot === t.dataset.key ? null : t.dataset.key; S.anom.openSub = null; render(); }
    else if (a === 'anomsub') { S.anom.openSub = S.anom.openSub === t.dataset.key ? null : t.dataset.key; render(); }
    else if (a === 'anomrow') { S.anom.open = S.anom.open === t.dataset.key ? null : t.dataset.key; render(); }
    else if (a === 'grouptl') {
      const g = S.groups.find(x => x.key === t.dataset.key);
      goTimeline({ group: g.key, groupLabel: CATS[g.cat].label + ' ' + g.title });
    } else if (a === 'ctx' && (S.tab === 'lots' || S.tab === 'transfer' || S.tab === 'anomaly' || t.closest('#drawer'))) {
      // 批次追蹤、搬運頁：在右側面板看詳細，不跳到時間軸
      openDrawer({ ev: S.all[+t.dataset.id] });
    } else if ((a === 'runopen' || a === 'runtl') && (S.tab === 'lots' || S.tab === 'transfer' || S.tab === 'anomaly') && !t.closest('#drawer')) {
      openDrawer({ run: S.runs[+t.dataset.run] });
    } else if (a === 'drawerclose') closeDrawer();
    else if (a === 'drawerback') { const p = drawerHist.pop(); if (p) openDrawer(p, true); }
    else if (a === 'runopen' && t.closest('#drawer')) openDrawer({ run: S.runs[+t.dataset.run] });
    else if (a === 'ctx' || a === 'ctxgo') {
      const e = S.all[+t.dataset.id];
      closeDrawer();
      goTimeline({ from: e.ts - 30000, to: e.ts + 30000, focus: e.id });
    } else if (a === 'lotrow') { S.lotView.sel = S.lotView.sel === t.dataset.lot ? null : t.dataset.lot; render(); }
    else if (a === 'lottl') goTimeline({ lot: t.dataset.lot });
    else if (a === 'lotmode') { S.lotView.raw = t.dataset.mode === 'raw'; render(); }
    else if (a === 'openlot') { closeDrawer(); S.tab = 'lots'; S.lotView.sel = t.dataset.lot; S.lotView.q = ''; render(); window.scrollTo({ top: 0 }); }
    else if (a === 'tlrow') {
      const id = +t.dataset.id;
      S.tl.open = S.tl.open === id ? null : id;
      renderTimelineResults();
    } else if (a === 'src') { S.tl.src[t.dataset.src] = !S.tl.src[t.dataset.src]; S.tl.page = 0; render(); }
    else if (a === 'rmlot') { S.tl.lot = ''; S.tl.page = 0; render(); }
    else if (a === 'rmgroup') { S.tl.group = ''; S.tl.groupLabel = ''; S.tl.page = 0; render(); }
    else if (a === 'tlclear') { S.tl = defaultTl(); render(); }
    else if (a === 'runtl' || a === 'runopen') {
      const r = S.runs[+t.dataset.run];
      closeDrawer();
      goTimeline({ run: r.id, runLabel: r.inst + ' ' + fmt(r.ts, false), focus: a === 'runopen' ? r.lines[0].id : undefined });
    } else if (a === 'ceidtl') goTimeline({ q: 'CEID ' + t.dataset.ceid + ' ', src: { CMD: false, SML: true, TRACE: false } });
    else if (a === 'rmrun') { S.tl.run = null; S.tl.page = 0; render(); }
    else if (a === 'page') { S.tl.page = +t.dataset.p; S.tl.open = null; renderTimelineResults(); $('#tlResults').scrollIntoView({ block: 'start' }); }
  }

  let debounce = null;
  function onInput(ev) {
    const id = ev.target.id;
    if (id === 'tlQ') {
      clearTimeout(debounce);
      debounce = setTimeout(() => { S.tl.q = ev.target.value; S.tl.page = 0; S.tl.open = null; renderTimelineResults(); }, 250);
    } else if (id === 'lotQ' || id === 'scenQ') {
      clearTimeout(debounce);
      const el = ev.target, pos = el.selectionStart;
      debounce = setTimeout(() => {
        if (id === 'lotQ') S.lotView.q = el.value; else S.scenView.q = el.value;
        render();
        const n = document.getElementById(id); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
      }, 250);
    }
  }

  function onChange(ev) {
    const t = ev.target;
    if (t.dataset.file !== undefined) { S.files[+t.dataset.file].on = t.checked; refreshActive(); return; }
    if (t.id === 'chartDay') { S.chartDay = t.value; drawTrend(); }
    else if (t.id === 'tlCat') { S.tl.cat = t.value; S.tl.page = 0; S.tl.open = null; renderTimelineResults(); }
    else if (t.id === 'tlFrom') { S.tl.from = fromInput(t.value); S.tl.page = 0; renderTimelineResults(); }
    else if (t.id === 'tlTo') { S.tl.to = fromInput(t.value); S.tl.page = 0; renderTimelineResults(); }
    else if (t.id === 'lotOthers') { S.lotView.withOthers = t.checked; render(); }
    else if (t.id === 'cmpRef' || t.id === 'cmpAtt' || t.id === 'cmpAll') {
      const C = S.lotView.cmp;
      if (t.id === 'cmpRef') C.ref = t.value; else if (t.id === 'cmpAtt') C.att = +t.value; else C.all = t.checked;
      const y = window.scrollY; render(); window.scrollTo({ top: y });
    }
    else if (t.id === 'scenSort') { S.scenView.sort = t.value; render(); }
  }

  // 趨勢圖的滑鼠提示與點擊
  function onChartMove(ev) {
    const tip = $('#tip');
    const hit = ev.target.closest && ev.target.closest('#trend .hit');
    if (!hit || !S._trend) { tip.hidden = true; return; }
    const i = +hit.dataset.i, T = S._trend;
    const a = T.start + i * T.bucket, b = a + T.bucket;
    const c = T.counts[i];
    const total = c.reduce((x, y) => x + y, 0);
    tip.innerHTML = '<div class="t">' + fmt(a, false).slice(0, 11) + ' – ' + (fmtDay(a) === fmtDay(b - 1) ? fmtHM(b) : fmt(b, false).slice(0, 11)) + '</div>' +
      SERIES.slice().reverse().map(s => { const k = SERIES.indexOf(s); return '<div class="r"><span><i class="dot" style="background:' + s.color + '"></i>' + s.label + '</span><b>' + num(c[k]) + '</b></div>'; }).join('') +
      '<div class="r" style="margin-top:4px"><span>合計</span><b>' + num(total) + '</b></div>';
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let x = ev.clientX + 14, y = ev.clientY + 14;
    if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - 14;
    if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - 14;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  function onChartClick(ev) {
    const hit = ev.target.closest && ev.target.closest('#trend .hit');
    if (!hit || !S._trend) return;
    const T = S._trend, a = T.start + (+hit.dataset.i) * T.bucket;
    $('#tip').hidden = true;
    goTimeline({ from: a, to: a + T.bucket - 1, cat: 'any' });
  }

  /* ================= 初始化 ================= */

  function init() {
    $('#btnFolder').onclick = () => $('#inFolder').click();
    $('#btnFiles').onclick = () => $('#inFiles').click();
    $('#inFolder').onchange = e => { loadFiles([...e.target.files]); e.target.value = ''; };
    $('#inFiles').onchange = e => { loadFiles([...e.target.files]); e.target.value = ''; };
    $('#btnClear').onclick = () => {
      S.files = []; S.tl = defaultTl(); S.anom = { cat: '', open: null }; S.lotView.sel = null; S.chartDay = ''; S.tab = 'overview';
      rebuild();
    };
    // 頂部快速查詢：批號或盒號 → 批次追蹤頁；完全符合某個批號就直接展開
    $('#quick').onsubmit = e => {
      e.preventDefault();
      const v = $('#quickQ').value.trim();
      if (!v) return;
      const lot = S.lots.find(L => L.lot.toLowerCase() === v.toLowerCase());
      S.tab = 'lots';
      S.lotView.q = v;
      S.lotView.sel = lot ? lot.lot : null;
      render();
      window.scrollTo({ top: 0 });
    };
    document.querySelectorAll('.tabs button').forEach(b => { b.onclick = () => { closeDrawer(); S.tab = b.dataset.tab; render(); window.scrollTo({ top: 0 }); }; });

    const view = $('#view');
    view.addEventListener('click', onClick);
    view.addEventListener('input', onInput);
    view.addEventListener('change', onChange);
    view.addEventListener('mousemove', onChartMove);
    view.addEventListener('mouseleave', () => { $('#tip').hidden = true; });
    view.addEventListener('click', onChartClick);

    // 拖放（整個視窗都可以放）
    let depth = 0;
    window.addEventListener('dragenter', e => { e.preventDefault(); depth++; document.body.classList.add('dragging'); $('#drop').classList.add('over'); });
    window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('dragging'); $('#drop').classList.remove('over'); } });
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', async e => {
      e.preventDefault(); depth = 0;
      document.body.classList.remove('dragging'); $('#drop').classList.remove('over');
      const dt = e.dataTransfer;
      if (!dt) return;
      // dataTransfer 只在事件當下有效，await 之前先把檔案和資料夾項目都取出來
      const plain = [...(dt.files || [])];
      const entries = [...(dt.items || [])].filter(i => i.kind === 'file')
        .map(i => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
      let files = [];
      readErrors = 0;
      if (entries.length) {
        status('讀取拖進來的檔案…');
        files = (await Promise.all(entries.map(en => readEntry(en, '')))).flat();
      }
      // 有些拖曳來源（壓縮檔、郵件附件、部分程式）拿不到資料夾項目，改用一般檔案清單
      if (!files.length) files = plain;
      if (!files.length) {
        status(readErrors ? '有 ' + readErrors + ' 個檔案讀不到。' + READ_HINT : '拖進來的不是檔案，請從檔案總管拖曳 log 檔或資料夾，或改用「選擇資料夾」', 8000);
        return;
      }
      loadFiles(files);
    });

    let rz = null;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.tab === 'overview' && S.files.length) drawOverviewCharts(); }, 150); });

    // 測試用：window.CIMLog.loadFiles([...File])
    window.CIMLog = { loadFiles, state: S };
  }

  init();
})();
