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
if (typeof module !== 'undefined') module.exports = { uid, nowMs, todayStr, dateToEpochDay, epochDayToStr, strToEpochDay, toLocalDatetimeValue, hexToAndroidInt, androidIntToHex, escapeHtml, escapeAttr, computeSha256Hex };
