/**
 * ui.ts — web interface served at GET /
 * Self-contained: inline CSS + JS, zero external dependencies.
 * Calls POST /execute and streams activity via GET /logs/stream (SSE).
 */

import { Router, type Request, type Response } from "express";

export const uiRouter = Router();

const HTML = /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Polyglot Sandbox</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --bg:#0d1117; --surface:#161b22; --surface2:#1c2330; --border:#30363d;
      --text:#e6edf3; --muted:#8b949e; --green:#3fb950; --cyan:#39d0d8;
      --red:#f85149; --yellow:#d29922; --purple:#bc8cff; --r:8px;
      --mono:"Cascadia Code","Fira Code","JetBrains Mono",ui-monospace,
             "SF Mono",Menlo,Consolas,"Liberation Mono",monospace;
      --ui:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
    }
    html,body { height:100%; background:var(--bg); color:var(--text);
      font-family:var(--ui); font-size:14px; line-height:1.5; }

    .app { min-height:100vh; display:flex; flex-direction:column; }

    header { background:var(--surface); border-bottom:1px solid var(--border);
      padding:12px 24px; display:flex; align-items:center; gap:12px; }
    .logo-icon { width:30px; height:30px; border-radius:6px; display:flex;
      align-items:center; justify-content:center; font-size:15px; flex-shrink:0;
      background:linear-gradient(135deg,var(--cyan) 0%,var(--purple) 100%); }
    .logo-text { font-size:15px; font-weight:600; letter-spacing:-.02em; }
    .logo-badge { margin-left:8px; padding:2px 8px; border-radius:20px;
      font-size:11px; font-weight:500; letter-spacing:.04em;
      background:rgba(57,208,216,.12); color:var(--cyan);
      border:1px solid rgba(57,208,216,.3); }

    main { flex:1; display:grid; grid-template-columns:1fr 1fr;
      max-width:1400px; width:100%; margin:0 auto; padding:20px; gap:16px; }
    @media(max-width:860px){ main{ grid-template-columns:1fr; } }

    /* Panel */
    .panel { background:var(--surface); border:1px solid var(--border);
      border-radius:var(--r); display:flex; flex-direction:column;
      overflow:hidden; min-height:480px; }
    .panel-header { display:flex; align-items:center; justify-content:space-between;
      padding:9px 14px; border-bottom:1px solid var(--border);
      background:var(--surface2); flex-shrink:0; }
    .panel-title { font-size:11px; font-weight:600; text-transform:uppercase;
      letter-spacing:.08em; color:var(--muted); }

    /* Language tabs */
    .lang-tabs { display:flex; gap:4px; }
    .lang-tab { padding:4px 12px; background:transparent;
      border:1px solid transparent; border-radius:5px; color:var(--muted);
      font-size:12px; font-weight:500; cursor:pointer;
      transition:all .15s; font-family:var(--ui); }
    .lang-tab:hover { color:var(--text); background:rgba(255,255,255,.05); }
    .lang-tab.active[data-lang="python"] {
      background:rgba(63,185,80,.12); border-color:rgba(63,185,80,.3); color:var(--green); }
    .lang-tab.active[data-lang="nodejs"] {
      background:rgba(188,140,255,.12); border-color:rgba(188,140,255,.3); color:var(--purple); }

    /* Editor with line numbers */
    .editor-wrap { flex:1; display:flex; flex-direction:column; min-height:0; }
    .editor-inner { flex:1; display:flex; overflow:hidden; }
    .line-gutter { width:44px; padding:14px 8px 14px 4px; text-align:right;
      font-family:var(--mono); font-size:12.5px; line-height:1.65;
      color:var(--muted); opacity:.45; user-select:none; overflow:hidden;
      border-right:1px solid var(--border); flex-shrink:0;
      background:var(--surface2); }
    .line-gutter div { height:calc(12.5px * 1.65); }
    #code { flex:1; background:transparent; border:none; outline:none;
      resize:none; color:var(--text); font-family:var(--mono); font-size:12.5px;
      line-height:1.65; padding:14px 14px; tab-size:4;
      caret-color:var(--cyan); overflow-y:auto; }
    #code::placeholder { color:var(--muted); opacity:.5; }
    #code::selection { background:rgba(57,208,216,.2); }

    /* Toolbar */
    .toolbar { display:flex; align-items:center; gap:10px; padding:9px 14px;
      border-top:1px solid var(--border); background:var(--surface2); flex-shrink:0; }
    .run-btn { display:flex; align-items:center; gap:6px; padding:7px 16px;
      background:linear-gradient(135deg,#1a7f37,#238636);
      border:1px solid #3fb950; border-radius:6px; color:#fff;
      font-size:13px; font-weight:600; cursor:pointer;
      transition:all .15s; font-family:var(--ui); }
    .run-btn:hover:not(:disabled) { background:linear-gradient(135deg,#238636,#2ea043);
      box-shadow:0 0 12px rgba(63,185,80,.25); }
    .run-btn:disabled { opacity:.5; cursor:not-allowed; }
    .spinner { display:none; width:12px; height:12px;
      border:2px solid rgba(255,255,255,.3); border-top-color:#fff;
      border-radius:50%; animation:spin .7s linear infinite; }
    .run-btn.loading .spinner { display:block; }
    .run-btn.loading .btn-icon { display:none; }
    @keyframes spin { to { transform:rotate(360deg); } }
    .hint { font-size:11px; color:var(--muted); }
    kbd { padding:1px 5px; background:var(--surface); border:1px solid var(--border);
      border-radius:3px; font-size:10px; font-family:var(--mono); }

    /* Output panel tabs */
    .out-tabs { display:flex; border-bottom:1px solid var(--border); flex-shrink:0; }
    .out-tab { padding:8px 16px; font-size:12px; font-weight:500;
      color:var(--muted); cursor:pointer; border-bottom:2px solid transparent;
      transition:all .15s; background:transparent; border-top:none;
      border-left:none; border-right:none; font-family:var(--ui); }
    .out-tab:hover { color:var(--text); }
    .out-tab.active { color:var(--cyan); border-bottom-color:var(--cyan); }
    .out-tab .dot { display:inline-block; width:6px; height:6px;
      border-radius:50%; background:var(--green); margin-left:6px;
      vertical-align:middle; animation:pulse 2s infinite; opacity:0; }
    .out-tab .dot.live { opacity:1; }
    @keyframes pulse { 0%,100%{opacity:.4} 50%{opacity:1} }

    /* Tab panes */
    .pane { flex:1; display:none; flex-direction:column; min-height:0; overflow:hidden; }
    .pane.active { display:flex; }

    /* Output result pane */
    .meta-bar { display:flex; align-items:center; gap:8px; padding:8px 14px;
      border-bottom:1px solid var(--border); background:var(--surface2);
      flex-shrink:0; min-height:36px; }
    .badge { display:inline-flex; align-items:center; gap:4px; padding:2px 8px;
      border-radius:20px; font-size:11px; font-weight:600; font-family:var(--mono); }
    .b-ok  { background:rgba(63,185,80,.15); color:var(--green); border:1px solid rgba(63,185,80,.3); }
    .b-err { background:rgba(248,81,73,.15); color:var(--red);   border:1px solid rgba(248,81,73,.3); }
    .b-to  { background:rgba(210,153,34,.15);color:var(--yellow);border:1px solid rgba(210,153,34,.3);}
    .b-cache{ background:rgba(57,208,216,.12);color:var(--cyan); border:1px solid rgba(57,208,216,.3);}
    .dur { font-size:11px; color:var(--muted); font-family:var(--mono); margin-left:auto; }
    .out-sections { flex:1; overflow-y:auto; }
    .out-section { border-top:1px solid var(--border); }
    .out-section:first-child { border-top:none; }
    .out-label { padding:5px 14px 3px; font-size:10px; font-weight:600;
      text-transform:uppercase; letter-spacing:.1em; background:var(--surface2); }
    .out-label.so { color:var(--green); }
    .out-label.se { color:var(--red); }
    .out-content { padding:10px 14px; font-family:var(--mono); font-size:12.5px;
      line-height:1.7; white-space:pre-wrap; word-break:break-all; }
    .out-content.empty { color:var(--muted); font-style:italic; opacity:.5; }

    .idle { flex:1; display:flex; align-items:center; justify-content:center;
      flex-direction:column; gap:8px; color:var(--muted); padding:40px; }
    .idle-icon { font-size:30px; opacity:.25; }
    .idle-text { font-size:13px; opacity:.55; }
    .err-state { flex:1; display:flex; align-items:center; justify-content:center;
      flex-direction:column; gap:8px; color:var(--red); padding:24px; }
    .err-msg { font-family:var(--mono); font-size:12px; text-align:center;
      opacity:.85; max-width:400px; }

    /* Activity log pane */
    .log-toolbar { display:flex; align-items:center; justify-content:space-between;
      padding:6px 14px; border-bottom:1px solid var(--border);
      background:var(--surface2); flex-shrink:0; }
    .log-status { font-size:11px; color:var(--muted); font-family:var(--mono); }
    .log-clear { padding:3px 10px; background:transparent;
      border:1px solid var(--border); border-radius:4px; color:var(--muted);
      font-size:11px; cursor:pointer; font-family:var(--ui); }
    .log-clear:hover { color:var(--text); border-color:var(--muted); }
    .log-list { flex:1; overflow-y:auto; padding:6px 0; }
    .log-entry { display:flex; align-items:flex-start; gap:10px;
      padding:5px 14px; font-family:var(--mono); font-size:12px;
      line-height:1.5; border-bottom:1px solid rgba(48,54,61,.5); }
    .log-entry:last-child { border-bottom:none; }
    .log-entry:hover { background:rgba(255,255,255,.02); }
    .log-time { color:var(--muted); flex-shrink:0; font-size:11px; margin-top:1px; }
    .log-icon { flex-shrink:0; font-size:13px; margin-top:1px; }
    .log-body { flex:1; min-width:0; }
    .log-label { display:inline-flex; align-items:center; gap:4px;
      padding:1px 6px; border-radius:3px; font-size:10px; font-weight:600;
      text-transform:uppercase; letter-spacing:.06em; margin-right:6px; }
    .ll-exec   { background:rgba(63,185,80,.15);  color:var(--green); }
    .ll-cache  { background:rgba(57,208,216,.12); color:var(--cyan); }
    .ll-verr   { background:rgba(248,81,73,.15);  color:var(--red); }
    .ll-eerr   { background:rgba(248,81,73,.15);  color:var(--red); }
    .ll-conn   { background:rgba(139,148,158,.1); color:var(--muted); }
    .log-detail { color:var(--muted); font-size:11px; margin-top:1px; }
    .log-empty { padding:32px; text-align:center; color:var(--muted);
      font-size:12px; opacity:.5; }

    footer { text-align:center; padding:10px; font-size:11px;
      color:var(--muted); border-top:1px solid var(--border); opacity:.5; }
  </style>
</head>
<body>
<div class="app">
  <header>
    <div class="logo-icon">⬡</div>
    <span class="logo-text">Polyglot Sandbox</span>
    <span class="logo-badge">AUTOMATOR</span>
  </header>

  <main>
    <!-- ── Editor panel ───────────────────────────────────────────────────── -->
    <div class="panel">
      <div class="panel-header">
        <span class="panel-title">Editor</span>
        <div class="lang-tabs">
          <button class="lang-tab active" data-lang="python">🐍 Python</button>
          <button class="lang-tab" data-lang="nodejs">⬡ Node.js</button>
        </div>
      </div>
      <div class="editor-wrap">
        <div class="editor-inner">
          <div class="line-gutter" id="gutter"></div>
          <textarea id="code" spellcheck="false" autocorrect="off"
            autocapitalize="off" placeholder="# Write your code here…"></textarea>
        </div>
      </div>
      <div class="toolbar">
        <button class="run-btn" id="run-btn">
          <span class="btn-icon">▶</span>
          <span class="spinner"></span>
          Run
        </button>
        <span class="hint"><kbd>Ctrl</kbd>+<kbd>Enter</kbd></span>
      </div>
    </div>

    <!-- ── Output panel ───────────────────────────────────────────────────── -->
    <div class="panel">
      <div class="out-tabs">
        <button class="out-tab active" data-pane="result">Output</button>
        <button class="out-tab" data-pane="activity">
          Activity
          <span class="dot" id="live-dot"></span>
        </button>
      </div>

      <!-- Result pane -->
      <div class="pane active" id="pane-result">
        <div class="meta-bar" id="meta-bar"></div>
        <div class="out-sections" id="out-sections">
          <div class="idle">
            <div class="idle-icon">◎</div>
            <div class="idle-text">Run your code to see output</div>
          </div>
        </div>
      </div>

      <!-- Activity log pane -->
      <div class="pane" id="pane-activity">
        <div class="log-toolbar">
          <span class="log-status" id="log-status">Connecting…</span>
          <button class="log-clear" id="log-clear">Clear</button>
        </div>
        <div class="log-list" id="log-list">
          <div class="log-empty">No activity yet — run some code.</div>
        </div>
      </div>
    </div>
  </main>

  <footer>Polyglot Sandbox Automator &mdash; Docker-isolated &middot; Redis-cached &middot; stdin execution</footer>
</div>

<script>
const SAMPLES = {
  python: \`# Python 3.12 · sandboxed · no network
import sys, math

def greet(name):
    return f"Hello, {name}! pi={math.pi:.5f}"

print(greet("World"))
print("Python", sys.version.split()[0], file=sys.stderr)
\`,
  nodejs: \`// Node.js 22 · sandboxed · no network
const { platform } = require('os');

function greet(name) {
  return \\\`Hello, \\\${name}! platform=\\\${platform()}\\\`;
}

console.log(greet('World'));
console.error('Node.js', process.version);
\`,
};

let currentLang = 'python';

const codeEl   = document.getElementById('code');
const runBtn   = document.getElementById('run-btn');
const gutter   = document.getElementById('gutter');
const metaBar  = document.getElementById('meta-bar');
const outSec   = document.getElementById('out-sections');
const logList  = document.getElementById('log-list');
const logStatus= document.getElementById('log-status');
const liveDot  = document.getElementById('live-dot');

// ── Line number gutter ───────────────────────────────────────────────────────
function updateGutter() {
  const lines = codeEl.value.split('\\n').length;
  gutter.innerHTML = Array.from({length: lines}, (_, i) =>
    \`<div>\${i + 1}</div>\`).join('');
}
codeEl.addEventListener('input', updateGutter);
codeEl.addEventListener('scroll', () => { gutter.scrollTop = codeEl.scrollTop; });

// ── Language tab switching ───────────────────────────────────────────────────
document.querySelectorAll('.lang-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    const lang = tab.dataset.lang;
    if (lang === currentLang) return;
    currentLang = lang;
    document.querySelectorAll('.lang-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    // Always replace with the language's sample code
    codeEl.value = SAMPLES[lang];
    updateGutter();
    resetResult();
  });
});

// ── Init ─────────────────────────────────────────────────────────────────────
codeEl.value = SAMPLES.python;
updateGutter();

// ── Keyboard shortcuts ───────────────────────────────────────────────────────
codeEl.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runCode(); }
  if (e.key === 'Tab') {
    e.preventDefault();
    const s = codeEl.selectionStart, end = codeEl.selectionEnd;
    codeEl.value = codeEl.value.slice(0, s) + '    ' + codeEl.value.slice(end);
    codeEl.selectionStart = codeEl.selectionEnd = s + 4;
    updateGutter();
  }
});

runBtn.addEventListener('click', runCode);

// ── Tab switching ────────────────────────────────────────────────────────────
document.querySelectorAll('.out-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.out-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.pane').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('pane-' + tab.dataset.pane).classList.add('active');
  });
});

// ── Execute ──────────────────────────────────────────────────────────────────
async function runCode() {
  const code = codeEl.value;
  if (!code.trim()) return;
  setLoading(true);
  try {
    const res = await fetch('/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: currentLang, code }),
    });
    const data = await res.json();
    if (!res.ok) {
      const msg = data.details
        ? data.details.map(d => d.message).join(', ')
        : (data.message ?? 'Unknown error');
      showError(msg);
      return;
    }
    showResult(data);
  } catch (err) {
    showError('Network error — is the server running?');
  } finally {
    setLoading(false);
  }
}

// ── Result rendering ─────────────────────────────────────────────────────────
function showResult(data) {
  metaBar.innerHTML = '';

  const badge = el('span', 'badge ' + badgeClass(data.exitCode, data.timedOut));
  badge.textContent = data.timedOut ? '⏱ TIMEOUT'
    : (data.exitCode === 0 ? '✓ exit 0' : \`✗ exit \${data.exitCode}\`);
  metaBar.appendChild(badge);

  if (data.cached) {
    const c = el('span', 'badge b-cache');
    c.textContent = '⚡ cached';
    metaBar.appendChild(c);
  }

  const dur = el('span', 'dur');
  dur.textContent = data.durationMs + 'ms';
  metaBar.appendChild(dur);

  outSec.innerHTML = '';
  const hasOut = data.stdout && data.stdout.trim();
  const hasErr = data.stderr && data.stderr.trim();
  outSec.appendChild(makeSection('so', 'STDOUT', data.stdout, !hasOut ? '(empty)' : null));
  if (hasErr || data.exitCode !== 0) {
    outSec.appendChild(makeSection('se', 'STDERR', data.stderr, !hasErr ? '(empty)' : null));
  }
}

function makeSection(cls, label, text, emptyMsg) {
  const wrap = el('div', 'out-section');
  const lbl  = el('div', 'out-label ' + cls); lbl.textContent = label;
  const cnt  = el('div', 'out-content' + (emptyMsg ? ' empty' : ''));
  cnt.textContent = emptyMsg ?? text;
  wrap.appendChild(lbl); wrap.appendChild(cnt);
  return wrap;
}

function badgeClass(code, timedOut) {
  if (timedOut) return 'b-to';
  return code === 0 ? 'b-ok' : 'b-err';
}

function showError(msg) {
  metaBar.innerHTML = '<span class="badge b-err">✗ error</span>';
  outSec.innerHTML = \`<div class="err-state">
    <div style="font-size:26px;opacity:.35">⚠</div>
    <div class="err-msg">\${esc(msg)}</div>
  </div>\`;
}

function resetResult() {
  metaBar.innerHTML = '';
  outSec.innerHTML = '<div class="idle"><div class="idle-icon">◎</div><div class="idle-text">Run your code to see output</div></div>';
}

// ── Activity log (SSE) ───────────────────────────────────────────────────────
let eventCount = 0;

function startSSE() {
  const es = new EventSource('/logs/stream');

  es.onmessage = e => {
    let ev;
    try { ev = JSON.parse(e.data); } catch { return; }

    if (ev.type === 'connected') {
      logStatus.textContent = 'Live';
      liveDot.classList.add('live');
      return;
    }

    appendLogEntry(ev);
  };

  es.onerror = () => {
    logStatus.textContent = 'Disconnected — retrying…';
    liveDot.classList.remove('live');
  };

  es.onopen = () => {
    logStatus.textContent = 'Connecting…';
  };
}

function appendLogEntry(ev) {
  // Remove empty placeholder
  const empty = logList.querySelector('.log-empty');
  if (empty) empty.remove();

  eventCount++;

  const entry = el('div', 'log-entry');

  const time = el('span', 'log-time');
  time.textContent = fmtTime(ev.timestamp);

  const icon = el('span', 'log-icon');
  icon.textContent = logIcon(ev.type);

  const body = el('div', 'log-body');

  const lbl = el('span', 'log-label ' + logLabelClass(ev.type));
  lbl.textContent = logLabelText(ev.type);
  body.appendChild(lbl);

  const detail = el('div', 'log-detail');
  detail.textContent = logDetail(ev);
  body.appendChild(detail);

  entry.appendChild(time);
  entry.appendChild(icon);
  entry.appendChild(body);

  logList.appendChild(entry);
  logList.scrollTop = logList.scrollHeight;
}

function logIcon(type) {
  return { execute:'▶', cache_hit:'⚡', validate_error:'✗', exec_error:'✗', connected:'◎' }[type] ?? '·';
}

function logLabelClass(type) {
  return { execute:'ll-exec', cache_hit:'ll-cache', validate_error:'ll-verr',
           exec_error:'ll-eerr', connected:'ll-conn' }[type] ?? 'll-conn';
}

function logLabelText(type) {
  return { execute:'RUN', cache_hit:'CACHED', validate_error:'INVALID',
           exec_error:'ERROR', connected:'CONNECTED' }[type] ?? type;
}

function logDetail(ev) {
  if (ev.type === 'connected') return 'SSE stream established — activity will appear here';
  if (ev.type === 'validate_error') return ev.message ?? 'validation failed';
  if (ev.type === 'exec_error') return ev.message ?? 'execution failed';
  const parts = [];
  if (ev.language) parts.push(ev.language);
  if (ev.exitCode !== undefined) parts.push('exit ' + ev.exitCode);
  if (ev.timedOut) parts.push('TIMEOUT');
  if (ev.durationMs !== undefined) parts.push(ev.durationMs + 'ms');
  return parts.join(' · ');
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

document.getElementById('log-clear').addEventListener('click', () => {
  logList.innerHTML = '<div class="log-empty">Log cleared.</div>';
  eventCount = 0;
});

// ── Helpers ──────────────────────────────────────────────────────────────────
function el(tag, cls) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}
function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function setLoading(on) {
  runBtn.disabled = on;
  runBtn.classList.toggle('loading', on);
}

startSSE();
</script>
</body>
</html>`;

uiRouter.get("/", (_req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(HTML);
});
