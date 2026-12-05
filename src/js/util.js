function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : "id-" + Math.random().toString(36).slice(2) + Date.now();
}
function nowMs() { return Date.now(); }
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function dateToEpochDay(d) {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}
function epochDayToStr(ep) {
  return ep == null ? "" : new Date(ep * 86400000).toISOString().slice(0, 10);
}
function strToEpochDay(s) {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}
function toLocalDatetimeValue(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function hexToAndroidInt(hex) {
  let v = parseInt("FF" + hex.replace("#", ""), 16);
  return v >= 0x80000000 ? v - 0x100000000 : v;
}
function androidIntToHex(n) {
  return "#" + ((n >>> 0) & 0xFFFFFF).toString(16).padStart(6, "0").toUpperCase();
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
function escapeAttr(s) { return escapeHtml(s); }
async function computeSha256Hex(blobOrBuffer) {
  if (typeof crypto === "undefined" || !crypto.subtle) return "";
  const buf = blobOrBuffer instanceof ArrayBuffer ? blobOrBuffer : await blobOrBuffer.arrayBuffer();
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, "0")).join("");
}
/**
 * Parser en español de entrada de tareas en lenguaje natural (paridad con Android NaturalLanguageTaskParser).
 * Detecta "hoy", "mañana", "pasado mañana", "el lunes".."el domingo", "a las HH[:MM]",
 * "cada día/semana/mes/año" e "importante".
 */
function parseNaturalLanguageTask(raw, today = new Date()) {
  const original = (raw || "").trim();
  const empty = { title: "", dueDate: null, reminderAt: null, repeatRule: null, important: false, hasMetadata: false };
  if (!original) return empty;

  let working = original;
  let date = null;
  let time = null;
  let repeatRule = null;
  let important = false;
  const cut = (m) => { working = working.slice(0, m.index) + working.slice(m.index + m[0].length); };
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const plusDays = (n) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + n);

  let m = /\bcada\s+(d[ií]a|semana|mes|a[nñ]o)\b/i.exec(working);
  if (m) {
    const unit = m[1].toLowerCase();
    repeatRule = unit.startsWith("d") ? "DAILY" : unit === "semana" ? "WEEKLY" : unit === "mes" ? "MONTHLY" : "YEARLY";
    cut(m);
  }

  if ((m = /\bpasado\s+ma[nñ]ana\b/i.exec(working))) { date = plusDays(2); cut(m); }
  else if ((m = /\bma[nñ]ana\b/i.exec(working))) { date = plusDays(1); cut(m); }
  else if ((m = /\bhoy\b/i.exec(working))) { date = plusDays(0); cut(m); }

  if (!date) {
    m = /\bel\s+(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/i.exec(working);
    if (m) {
      const map = { lunes: 1, martes: 2, miercoles: 3, "miércoles": 3, jueves: 4, viernes: 5, sabado: 6, "sábado": 6, domingo: 0 };
      const target = map[m[1].toLowerCase()];
      if (target != null) {
        let cand = plusDays(1);
        while (cand.getDay() !== target) cand = new Date(cand.getFullYear(), cand.getMonth(), cand.getDate() + 1);
        date = cand;
        cut(m);
      }
    }
  }

  m = /\ba\s+las\s+(\d{1,2})(?::(\d{2}))?\b/i.exec(working);
  if (m) {
    const hour = parseInt(m[1], 10);
    const minute = m[2] ? parseInt(m[2], 10) : 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      time = { hour, minute };
      cut(m);
    }
  }

  if ((m = /\bimportante\b/i.exec(working))) { important = true; cut(m); }

  const cleaned = working.replace(/\s{2,}/g, " ").replace(/^[\s,;-]+|[\s,;-]+$/g, "");
  const title = cleaned || original;
  const effectiveDate = date || (time ? base : null);
  const reminderAt = time
    ? new Date((effectiveDate || base).getFullYear(), (effectiveDate || base).getMonth(), (effectiveDate || base).getDate(), time.hour, time.minute, 0, 0).getTime()
    : null;
  const dueDate = effectiveDate ? dateToEpochDay(effectiveDate) : null;
  return {
    title, dueDate, reminderAt, repeatRule, important,
    hasMetadata: dueDate != null || reminderAt != null || repeatRule != null || important,
  };
}
/** Estadísticas de completadas (paridad con Android StatsCalculator): racha, total y últimas N semanas (lunes). */
function computeTaskStats(tasks, today = new Date(), weeks = 8) {
  const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const mondayOf = (d) => {
    const dow = (d.getDay() + 6) % 7; // lunes = 0
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
  };
  const completed = tasks.filter(t => !t.deleted && t.completedAt != null).map(t => new Date(t.completedAt));
  const daySet = new Set(completed.map(dayKey));
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let streak = 0;
  let cursor = daySet.has(dayKey(base)) ? base : new Date(base.getFullYear(), base.getMonth(), base.getDate() - 1);
  while (daySet.has(dayKey(cursor))) {
    streak++;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
  }
  const counts = new Map();
  completed.forEach(d => { const k = dayKey(mondayOf(d)); counts.set(k, (counts.get(k) || 0) + 1); });
  const currentMonday = mondayOf(base);
  const weekly = [];
  for (let i = 0; i < weeks; i++) {
    const ws = new Date(currentMonday.getFullYear(), currentMonday.getMonth(), currentMonday.getDate() - 7 * (weeks - 1 - i));
    weekly.push({ weekStart: ws, count: counts.get(dayKey(ws)) || 0 });
  }
  return { weekly, streak, total: completed.length };
}
/** Renderiza Markdown ligero seguro (escapeHtml previo): enlaces, **negrita**, `código` y listas `- `. */
function renderNoteMarkdown(raw) {
  if (!raw) return `<span style="color:var(--muted);font-size:12px;">Sin notas</span>`;
  const lines = escapeHtml(raw).split(/\r?\n/);
  const fmt = (s) => s
    .replace(/`([^`]+)`/g, `<code style="background:var(--hover);padding:1px 4px;border-radius:4px;font-size:12px;">$1</code>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(https?:\/\/[^\s<]+)/g, `<a href="$1" target="_blank" rel="noopener noreferrer" style="color:var(--primary);text-decoration:underline;">$1</a>`);
  return lines.map(line => {
    if (/^- \[x\] /i.test(line)) return `<div>☑ ${fmt(line.slice(6))}</div>`;
    if (/^- \[ \] /.test(line)) return `<div>☐ ${fmt(line.slice(6))}</div>`;
    if (/^- /.test(line)) return `<div>• ${fmt(line.slice(2))}</div>`;
    return line ? `<div>${fmt(line)}</div>` : `<div style="height:6px;"></div>`;
  }).join("");
}
if (typeof module !== 'undefined') module.exports = { uid, nowMs, todayStr, dateToEpochDay, epochDayToStr, strToEpochDay, toLocalDatetimeValue, hexToAndroidInt, androidIntToHex, escapeHtml, escapeAttr, computeSha256Hex, parseNaturalLanguageTask, computeTaskStats, renderNoteMarkdown };
