/*
 * CIM / EAP log 解析器
 * 支援三種 log：CMD（JSON 指令）、SML（SECS 訊息）、Trace（劇本執行過程）
 * 同時可在瀏覽器（window.LogParsers）與 Node（require）中使用，方便測試。
 *
 * 每一筆解析結果都是同一種「事件」格式：
 * {
 *   ts:    毫秒時間戳（本機時區）
 *   src:   'CMD' | 'SML' | 'TRACE'
 *   file:  來源檔名
 *   line:  在檔案中的起始行號（1 起算）
 *   level: 'INFO' | 'WARN' | 'ERROR'
 *   cat:   異常分類：'alarm' | 'fail' | 'error' | 'timeout' | 'warn' | null
 *   tag:   CMD 名稱 / SxFy / 劇本名稱
 *   title: 一行摘要
 *   text:  原始內容（可能多行）
 *   ...其他欄位（lot、cassette、port、eqp、tid、dur、data…）
 * }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LogParsers = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TS = '(\\d{4})-(\\d\\d)-(\\d\\d) (\\d\\d):(\\d\\d):(\\d\\d)[,.](\\d{3})';
  const TS_START = new RegExp('^' + TS);

  function tsFrom(m, i) {
    i = i || 1;
    return new Date(+m[i], +m[i + 1] - 1, +m[i + 2], +m[i + 3], +m[i + 4], +m[i + 5], +m[i + 6]).getTime();
  }

  /* ---------- 編碼 ---------- */

  // 先試 UTF-8（嚴格模式），失敗就用 Big5。這批 log 的中文都是 Big5。
  function decode(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' };
    } catch (e) {
      return { text: new TextDecoder('big5').decode(bytes), encoding: 'Big5' };
    }
  }

  /* ---------- 類型判斷 ---------- */

  function detectType(name, text) {
    const base = String(name || '').split(/[\\/]/).pop();
    if (/^CMD/i.test(base)) return 'CMD';
    if (/^SML/i.test(base)) return 'SML';
    if (/^Trace/i.test(base)) return 'TRACE';
    const head = text.slice(0, 4000);
    if (/\] \[(PROCESS|REQUEST|REPLY)\s*\] \{/.test(head)) return 'CMD';
    if (/'S\d+F\d+' \/\*/.test(head)) return 'SML';
    if (new RegExp('^' + TS + ' \\[\\w+\\] \\[', 'm').test(head)) return 'TRACE';
    return null;
  }

  /* ---------- 共用小工具 ---------- */

  const EMPTY = new Set(['', 'NA', 'N/A', 'NULL', 'Null', 'null', 'None']);
  function val(v) {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    return EMPTY.has(s) ? null : s;
  }
  function pick(d, keys) {
    for (const k of keys) {
      const v = val(d[k]);
      if (v) return v;
    }
    return null;
  }
  function splitLines(text) {
    return text.split(/\r?\n/);
  }

  /* ---------- CMD ---------- */

  const CMD_RE = new RegExp('^(' + TS.replace(/\(/g, '(?:') + ') \\[(\\w+)\\s*\\] \\[(\\w+)\\s*\\] (.*)$');
  // 上面的 TS 被轉成非捕捉群組，再整段包成第 1 組

  function cmdTitle(cmd, d) {
    if (cmd === 'REPORT_MSG') {
      return [val(d.EVENT), val(d.MESSAGE)].filter(Boolean).join('  ');
    }
    if (cmd === 'ALARM_REPORT') {
      if (!d.ALID && !d.ALTX) return '（無警報內容）';
      return 'ALID ' + d.ALID + '  ' + (d.ALTX || '') + (isAlarmSet(d.ALCD) ? '' : '（解除）');
    }
    if (cmd === 'JOB_STATUS') return [val(d.JOB_STATUS), val(d.LOT_ID), val(d.RECIPE_NAME)].filter(Boolean).join('  ');
    // 一般指令：列出幾個有值的欄位
    const parts = [];
    for (const k in d) {
      if (k === 'CMD') continue;
      const v = val(d[k]);
      if (v) parts.push(k + '=' + v);
      if (parts.length >= 5) break;
    }
    return parts.length ? parts.join('  ') : '（無參數）';
  }

  function isAlarmSet(alcd) {
    if (alcd === undefined || alcd === null || alcd === '') return false;
    const n = parseInt(String(alcd).replace(/^0x/i, ''), 16);
    return !isNaN(n) && (n & 0x80) !== 0;
  }

  // 標準 JSON 解析失敗時，再試一次「key 沒加引號」的寫法，例如 { CMD: "DOWNLOAD_MAP" }
  function looseJSON(s) {
    try { return JSON.parse(s); } catch (e) { /* 再試寬鬆格式 */ }
    try { return JSON.parse(s.replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":')); } catch (e) { return null; }
  }

  function parseCMD(text, file) {
    const out = [];
    const lines = splitLines(text);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const m = line.match(CMD_RE);
      if (!m) {
        // 不符格式的行就接在上一筆後面
        if (out.length) out[out.length - 1].text += '\n' + line;
        continue;
      }
      const tm = m[1].match(TS_START);
      let d = looseJSON(m[4]);
      const cmd = (d && d.CMD) || '(無法解析)';
      const ev = {
        ts: tsFrom(tm), src: 'CMD', file, line: i + 1,
        level: (m[2] || 'INFO').toUpperCase(), dir: m[3],
        cat: null, tag: cmd, title: '', text: line, data: d,
      };
      if (d) {
        // 有些 EAP 用 "0" 代表空值（例如 FOUP_REMOVE 的 LOT_ID、CASSETTEID、PORTID 都是 "0"）
        const nz = v => v === '0' ? null : v;
        ev.lot = nz(pick(d, ['LOT_ID', 'LOTID']));
        ev.cassette = nz(pick(d, ['CASSETTEID']));
        ev.port = nz(pick(d, ['PORTID']));
        ev.eqp = pick(d, ['EQP_Name', 'EQP_NAME', 'MACH_NAME']);
        ev.recipe = pick(d, ['RECIPE_NAME', 'RECIPE']);
        ev.title = cmdTitle(cmd, d);
        if (cmd === 'ALARM_REPORT' && d.ALID !== undefined) {
          ev.alid = String(d.ALID);
          ev.altx = d.ALTX || '';
          ev.cat = isAlarmSet(d.ALCD) ? 'alarm' : null;
          ev.alarmClear = !isAlarmSet(d.ALCD);
        }
        if (/^false$/i.test(String(d.ACTION_RESULT).trim())) ev.cat = 'fail';
        // 另一種回報格式：Event／StatusDesc／Status（例如 EAP_EQP_AUTOSPC 量測資料檢查）
        if (/^false$/i.test(String(d.Status)) && (d.Event || d.StatusDesc)) ev.cat = 'fail';
        if (cmd === 'REPORT_MSG' && !d.EVENT && d.Event) ev.title = [val(d.Event), val(d.StatusDesc)].filter(Boolean).join('  ');
        // SPC 上傳：Out_Result false 代表 SPC 系統沒收下這筆量測資料
        if (cmd === 'UpLoad_SPC_DATA' && /^false$/i.test(String(d.Out_Result))) {
          ev.cat = 'fail';
          ev.title = 'SPC 上傳失敗  ' + [val(d.in_VALUE_NAME), val(d.in_DCOP), val(d.in_SCHEDULE)].filter(Boolean).join('  ');
        }
        const r = val(d.RESULT);
        if (r && !/^(OK|TRUE|PASS|SUCCESS)$/i.test(r)) ev.cat = 'fail';
        // RUN_FAIL：EAP 通知這批作業失敗（例如 Other_Mach_MVIN_Result_Fail），沒有 RESULT 欄位
        if (cmd === 'RUN_FAIL') ev.cat = 'fail';
        // 有些機台（例如 E0194467）沒有 JOB_STATUS，作業開始／結束記在 AFDC_UPLOAD 的 EVENT：當成同一種紀錄
        if (cmd === 'AFDC_UPLOAD' && /^JOB_(START|END)$/.test(d.EVENT || '')) {
          ev.tag = 'JOB_STATUS'; ev.afdc = true; d.JOB_STATUS = d.EVENT;
          ev.title = cmdTitle('JOB_STATUS', d) + '  （AFDC_UPLOAD）';
        }
      } else {
        ev.title = m[4].slice(0, 200);
      }
      if (ev.level === 'ERROR') ev.cat = ev.cat || 'error';
      if (ev.level === 'WARN') ev.cat = ev.cat || 'warn';
      out.push(ev);
    }
    return out;
  }

  /* ---------- SML（SECS-II） ---------- */

  const SML_HEAD = new RegExp('^' + TS + ' \\[(\\w+)\\] /\\*.*?(Rcvd|Sent)\\s*\\*/\\s*$');
  const SML_MSG = /^(\w*):\s*'(S\d+F\d+)'\s*\/\*\s*Name=(\S*)(.*?)\*\/\s*$/;
  const SML_LEAF = /^\s*<(A|B|BOOLEAN|Boolean|BOOL|U1|U2|U4|U8|I1|I2|I4|I8|F4|F8|J)\s*\[(\d+)\]\s*(.*?)>\s*(?:\/\*\s*Name=(\w*).*\*\/)?\s*$/;
  // 這些訊息把每個值留下來，給機台常數對照、連線狀態、製程數值收集分析用
  const SML_KEEP = new Set(['S1F3', 'S1F4', 'S2F13', 'S2F14', 'S2F15', 'S2F16', 'S2F23', 'S2F24', 'S6F11', 'S6F19', 'S6F20']);

  function smlLeaves(bodyLines) {
    const leaves = [];
    for (const l of bodyLines) {
      const m = l.match(SML_LEAF);
      if (!m) continue;
      let v = m[3].trim();
      if (m[1] === 'A') {
        const q = v.match(/^'(.*)'$/s);
        v = q ? q[1] : v;
      }
      leaves.push(m[4] ? { type: m[1], value: v, name: m[4] } : { type: m[1], value: v });
    }
    return leaves;
  }

  function parseSML(text, file) {
    const out = [];
    const lines = splitLines(text);
    let i = 0;
    while (i < lines.length) {
      const h = lines[i].match(SML_HEAD);
      if (!h) { i++; continue; }
      const startLine = i + 1;
      const ts = tsFrom(h);
      const level = h[8].toUpperCase();
      const way = h[9]; // Rcvd = EAP 收到（機台送出）；Sent = EAP 送出
      const block = [lines[i]];
      i++;
      let msg = null;
      const body = [];
      while (i < lines.length) {
        const l = lines[i];
        if (SML_HEAD.test(l)) break; // 少了結尾的 '.'，避免吃掉下一筆
        block.push(l);
        i++;
        if (l.trim() === '.') break;
        if (!msg) { msg = l.match(SML_MSG); if (msg) continue; }
        if (msg) body.push(l);
      }
      const ev = {
        ts, src: 'SML', file, line: startLine, level, cat: null,
        way, dir: way === 'Rcvd' ? '收' : '送',
        tag: msg ? msg[2] : '?', name: msg ? msg[3] : '',
        title: '', text: block.join('\n').replace(/\n+$/, ''),
      };
      if (msg) {
        const tid = msg[4].match(/TID=(\d+)/);
        if (tid) ev.tid = +tid[1];
        const leaves = smlLeaves(body);
        const sf = ev.tag;
        ev.title = sf + ' ' + ev.name;
        if (SML_KEEP.has(sf)) ev.leaves = leaves;
        // 製程數值（TraceDataSend）：TRID、機台自己標的時間、各數值
        if (sf === 'S6F1' && leaves.length >= 3) { ev.trid = String(leaves[0].value); ev.stime = String(leaves[2].value); ev.vals = leaves.slice(3).map(x => x.value); }
        // Function 0：對方中止這筆交易（例如機台離線時拒絕 EAP 的查詢），app.js 會補上被拒絕的是哪一筆
        if (/^S\d+F0$/.test(sf)) { ev.cat = 'fail'; ev.title = sf + ' 中止交易（沒有回覆）'; }
        if (sf === 'S5F1' && leaves.length >= 3) {
          ev.alid = String(leaves[1].value);
          ev.altx = leaves[2].value;
          const set = isAlarmSet(leaves[0].value);
          ev.cat = set ? 'alarm' : null;
          ev.alarmClear = !set;
          ev.title = 'S5F1 警報 ALID ' + ev.alid + '  ' + ev.altx + (set ? '' : '（解除）');
        } else if (sf === 'S6F11' && leaves.length >= 2) {
          ev.ceid = String(leaves[1].value);
          ev.title = 'S6F11 事件報告 CEID ' + ev.ceid;
          const strs = leaves.filter(x => x.type === 'A' && x.value).map(x => x.value);
          if (strs.length) ev.title += '  ' + strs.slice(0, 4).join(' / ');
        } else if (sf === 'S10F1' || sf === 'S10F3' || sf === 'S10F5') {
          const s = leaves.find(x => x.type === 'A');
          if (s) ev.title = sf + ' 終端訊息  ' + s.value;
        } else if (/^S9F\d+$/.test(sf)) {
          ev.cat = 'error';
          ev.title = sf + ' ' + ev.name + '（SECS 通訊錯誤）';
        } else if (sf === 'S6F12' || sf === 'S5F2' || sf === 'S2F42' || sf === 'S2F38' || sf === 'S2F34' || sf === 'S2F36') {
          // ACK 碼不為 0 代表拒絕
          const b = leaves.find(x => x.type === 'B' || x.type === 'U1');
          if (b && parseInt(String(b.value).replace(/^0x/i, ''), 16) !== 0) {
            ev.cat = 'fail';
            ev.title += '  ACK=' + b.value + '（被拒絕）';
          }
        }
        if (body.length && !leaves.length && /<L \[0\]/.test(body.join(''))) ev.title += '（空）';
      }
      if (level === 'ERROR') ev.cat = ev.cat || 'error';
      if (level === 'WARN') ev.cat = ev.cat || 'warn';
      out.push(ev);
    }
    return out;
  }

  /* ---------- Trace ---------- */

  const TRACE_RE = new RegExp('^' + TS + ' \\[(\\w+)\\s*\\] \\[([^\\]]*)\\] ?(.*)$');
  const DUR_RE = /執行劇本流程總共耗時:\s*(\d+):(\d+):(\d+)\.(\d+)/;

  function finishTrace(ev, extra) {
    if (extra.length) ev.text += '\n' + extra.join('\n');
    ev.text = ev.text.replace(/\s+$/, '');
    let first = ev.msg.trim();
    if (!first) {
      const l = extra.map(s => s.trim()).find(s => s && s !== '{' && s !== '}');
      first = l || '';
    }
    const comp = ev.text.match(/元件名稱:\s*"([^"]+)"/);
    if (comp) ev.component = comp[1];
    const tid = ev.text.match(/TID[=:](\d+)/);
    if (tid) ev.tid = +tid[1];
    const d = ev.msg.match(DUR_RE);
    if (d) ev.dur = ((+d[1]) * 3600 + (+d[2]) * 60 + (+d[3])) * 1000 + Math.round(+('0.' + d[4]) * 1000);
    // WARN 的第一行常只有元件名稱，把「判斷結果」那一行帶進摘要
    if (ev.level !== 'INFO' && /,\s*$/.test(first)) {
      const lines = extra.map(s => s.trim()).filter(Boolean);
      const result = lines.find(s => /判斷結果|=>\s*走|逾時|失敗|錯誤/.test(s) && !/^\d+\.\s*條件/.test(s));
      const next = result || lines[0];
      if (next) first = first.replace(/,\s*$/, '') + '：' + next;
    }
    ev.title = first.slice(0, 300);
    if (ev.level === 'ERROR') ev.cat = 'error';
    else if (ev.level === 'WARN') ev.cat = /逾時|timeout/i.test(ev.text) ? 'timeout' : 'warn';
    else if (/逾時|timeout/i.test(ev.msg) && !/Timeout設定/.test(ev.msg)) ev.cat = 'timeout';
    // SPC 開工前服務例外的堆疊包含 timeout 參數名稱，並不代表通訊逾時。
    const spcHttp = ev.tag === 'SPC_Data_Upload' && /AutoSPCService\.|GetDCOPbyLotCurrentStep/.test(ev.text) && ev.text.match(/HTTP\s*(?:狀態|status)?\s*[:：]?\s*([45]\d\d)\b/i);
    if (spcHttp) { ev.svcHttp='SPC DCOP 查詢 HTTP '+spcHttp[1]+(spcHttp[1]==='403'?' Forbidden':''); ev.cat='fail'; ev.title='SPC DCOP 查詢失敗：HTTP '+spcHttp[1]+(spcHttp[1]==='403'?' Forbidden':''); }
    // EAP 呼叫外部服務時必要參數是空的：對方回「[in_XXX] item is empty」、回傳 False，但 Trace 只記 INFO
    const emp = !ev.cat && /執行後回傳:\s*False/i.test(ev.text) && ev.text.match(/\[(\w+)\] item is empty/);
    if (emp) {
      const method = (ev.text.match(/呼叫的方法名稱:\s*(\S+)/) || [])[1] || '';
      ev.cat = 'fail'; ev.noLot = true; // 設定問題，和當時的批號無關
      ev.emptyArg = { method, arg: emp[1] };
      ev.title = 'EAP 呼叫 ' + method + ' 失敗：參數 ' + emp[1] + ' 是空的';
    }
    delete ev.msg;
  }

  function parseTrace(text, file) {
    const out = [];
    const lines = splitLines(text);
    let cur = null;
    let extra = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(TRACE_RE);
      if (m) {
        if (cur) finishTrace(cur, extra);
        const tagRaw = m[9];
        cur = {
          ts: tsFrom(m), src: 'TRACE', file, line: i + 1,
          level: m[8].toUpperCase(), cat: null,
          tagRaw, tag: tagRaw.replace(/#.*$/, '') || tagRaw,
          title: '', text: line, msg: m[10],
        };
        extra = [];
        out.push(cur);
      } else if (cur) {
        extra.push(line);
      }
    }
    if (cur) finishTrace(cur, extra);
    return out;
  }

  /* ---------- 入口 ---------- */

  function parseFile(name, buffer) {
    const { text, encoding } = decode(buffer);
    const type = detectType(name, text);
    let events = [];
    if (type === 'CMD') events = parseCMD(text, name);
    else if (type === 'SML') events = parseSML(text, name);
    else if (type === 'TRACE') events = parseTrace(text, name);
    let lineCount = 0;
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) lineCount++;
    const info = {
      name, type, encoding, size: buffer.byteLength, lines: lineCount + 1,
      events: events.length,
      start: events.length ? events[0].ts : null,
      end: events.length ? events[events.length - 1].ts : null,
      eqps: [...new Set(events.map(e => e.eqp).filter(Boolean))],
    };
    return { info, events };
  }

  return { decode, detectType, parseCMD, parseSML, parseTrace, parseFile, isAlarmSet, SML_LEAF };
});
