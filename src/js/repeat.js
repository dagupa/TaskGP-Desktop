const DAY_LABELS = [[1,"L"],[2,"M"],[3,"X"],[4,"J"],[5,"V"],[6,"S"],[7,"D"]];
function parseRepeatRule(rule) {
  if (!rule) return null;
  const parts = rule.split("|").map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const base = parts[0];
  const validFixed = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY", "LAST_DAY_OF_MONTH"].includes(base);
  const validDays = base.startsWith("DAYS:") && base.slice(5).split(",").map(Number).some(n => n >= 1 && n <= 7);
  let validEvery = false;
  if (base.startsWith("EVERY:")) {
    const segs = base.slice(6).split(":");
    validEvery = segs.length === 2 && parseInt(segs[0], 10) >= 1 && ["DAYS", "WEEKS", "MONTHS"].includes(segs[1]);
  }
  if (!validFixed && !validDays && !validEvery) return null;

  let until = null, max = null;
  for (const mod of parts.slice(1)) {
    if (mod.startsWith("UNTIL:")) until = mod.slice(6);
    else if (mod.startsWith("MAX:")) {
      const k = parseInt(mod.slice(4), 10);
      if (!isNaN(k) && k >= 0) max = k;
    }
  }
  return { base, until, max };
}
function encodeRepeatRule(base, until, max) {
  let out = base;
  if (until) out += "|UNTIL:" + until;
  if (max != null && max >= 1) out += "|MAX:" + max;
  return out;
}
function parseRepeatDays(rule) {
  const p = parseRepeatRule(rule);
  if (!p || !p.base.startsWith("DAYS:")) return [];
  return p.base.slice(5).split(",").map(Number).filter(n => n >= 1 && n <= 7);
}
function formatRepeatShort(rule) {
  const p = parseRepeatRule(rule);
  if (!p) return "";
  let baseLabel = "";
  if (p.base === "DAILY") baseLabel = "Diario";
  else if (p.base === "WEEKLY") baseLabel = "Semanal";
  else if (p.base === "MONTHLY") baseLabel = "Mensual";
  else if (p.base === "YEARLY") baseLabel = "Anual";
  else if (p.base === "LAST_DAY_OF_MONTH") baseLabel = "Último día mes";
  else if (p.base.startsWith("EVERY:")) {
    const [, nStr, u] = p.base.split(":");
    const n = parseInt(nStr, 10) || 1;
    const uLbl = u === "DAYS" ? (n === 1 ? "día" : "días") : u === "WEEKS" ? (n === 1 ? "semana" : "semanas") : (n === 1 ? "mes" : "meses");
    baseLabel = `Cada ${n} ${uLbl}`;
  } else if (p.base.startsWith("DAYS:")) {
    baseLabel = parseRepeatDays(rule).map(d => DAY_LABELS.find(x => x[0] === d)?.[1]).filter(Boolean).join(",");
  }
  const lim = [];
  if (p.until) lim.push("hasta " + p.until);
  if (p.max != null) lim.push("máx. " + p.max);
  return lim.length ? `${baseLabel} (${lim.join(", ")})` : baseLabel;
}
function addMonthsClampedUTC(d, months) {
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const maxDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, maxDay));
  return target;
}
function addMonthsClampedLocal(d, months) {
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  const maxDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, maxDay));
  return target;
}
function epochDayToIso(ep) {
  return new Date(ep * 86400000).toISOString().slice(0, 10);
}
function nextRepeatDate(ep, rule) {
  const p = parseRepeatRule(rule);
  if (!p || (p.max != null && p.max <= 0)) return null;
  let d = new Date((ep ?? dateToEpochDay(new Date())) * 86400000);
  if (p.base.startsWith("DAYS:")) {
    const days = parseRepeatDays(rule);
    if (days.length) {
      let found = null;
      for (let i = 1; i <= 7; i++) {
        const cand = new Date(d.getTime() + i * 86400000);
        const isoDay = cand.getUTCDay() === 0 ? 7 : cand.getUTCDay();
        if (days.includes(isoDay)) { found = cand; break; }
      }
      d = found || new Date(d.getTime() + 7 * 86400000);
    }
  } else if (p.base === "DAILY") {
    d.setUTCDate(d.getUTCDate() + 1);
  } else if (p.base === "WEEKLY") {
    d.setUTCDate(d.getUTCDate() + 7);
  } else if (p.base === "MONTHLY") {
    d = addMonthsClampedUTC(d, 1);
  } else if (p.base === "YEARLY") {
    d = addMonthsClampedUTC(d, 12);
  } else if (p.base === "LAST_DAY_OF_MONTH") {
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0));
  } else if (p.base.startsWith("EVERY:")) {
    const [, nStr, u] = p.base.split(":");
    const n = Math.max(1, parseInt(nStr, 10) || 1);
    if (u === "DAYS") d.setUTCDate(d.getUTCDate() + n);
    else if (u === "WEEKS") d.setUTCDate(d.getUTCDate() + n * 7);
    else if (u === "MONTHS") d = addMonthsClampedUTC(d, n);
  }
  const nextEp = Math.floor(d.getTime() / 86400000);
  if (p.until && epochDayToIso(nextEp) > p.until) return null;
  return nextEp;
}
function consumeRepeatOccurrence(rule) {
  const p = parseRepeatRule(rule);
  if (!p) return null;
  if (p.max == null) return rule;
  if (p.max <= 1) return null;
  return encodeRepeatRule(p.base, p.until, p.max - 1);
}
function nextRepeatDueDate(rule, dueDateEpochDay, repeatFromCompletion, todayEp = dateToEpochDay(new Date())) {
  const base = (repeatFromCompletion || dueDateEpochDay == null) ? todayEp : dueDateEpochDay;
  let candidate = nextRepeatDate(base, rule);
  if (candidate == null) return null;
  while (candidate < todayEp) {
    candidate = nextRepeatDate(candidate, rule);
    if (candidate == null) return null;
  }
  return candidate;
}
if (typeof module !== 'undefined') module.exports = { DAY_LABELS, parseRepeatRule, encodeRepeatRule, parseRepeatDays, formatRepeatShort, addMonthsClampedUTC, addMonthsClampedLocal, epochDayToIso, nextRepeatDate, nextRepeatDueDate, consumeRepeatOccurrence };
