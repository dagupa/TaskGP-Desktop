function importMicrosoftTodo(raw) {
  const trimmed = raw.trim().replace(/^\uFEFF/, "");
  const t = nowMs();
  let la = 0, ta = 0;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    if (parsed.lists && parsed.tasks && parsed.version) return mergeSnapshotText(trimmed);
    const arr = Array.isArray(parsed) ? parsed : (parsed.lists || parsed.value || (parsed.tasks ? [parsed] : []));
    arr.forEach((ol, li) => {
      const lid = uid();
      state.lists.push({ id: lid, name: ol.displayName || ol.name || "Importada", color: hexToAndroidInt("#265396"), icon: "list", groupId: null, position: t + li, updatedAt: t, hlc: hlcTick(), deleted: false });
      la++;
      (ol.tasks || ol.value || []).forEach((ot, ti) => {
        const title = (ot.title || ot.subject || "").trim();
        if (!title) return;
        const tid = uid();
        const dueStr = ot.dueDateTime?.dateTime || ot.dueDate;
        state.tasks.push({
          id: tid, listId: lid, title,
          note: ot.body?.content || ot.note || "",
          dueDate: dueStr ? strToEpochDay(dueStr.slice(0, 10)) : null,
          reminderAt: null,
          important: String(ot.importance || "").toLowerCase() === "high" || !!ot.important,
          priority: 0,
          estimatedMinutes: null, timeSpentMinutes: 0,
          myDay: null, repeatRule: null, repeatFromCompletion: false, repeatSourceId: null,
          completedAt: String(ot.status || "").toLowerCase() === "completed" || ot.completed ? t : null,
          position: t + ti, updatedAt: t, hlc: hlcTick(), deleted: false
        });
        ta++;
        (ot.checklistItems || ot.steps || []).forEach((os, si) => {
          const st = (os.displayName || os.title || "").trim();
          if (st) state.steps.push({ id: uid(), taskId: tid, title: st, done: !!(os.isChecked || os.done), position: t + si, updatedAt: t, hlc: hlcTick(), deleted: false });
        });
      });
    });
    return [la, ta, 0];
  } else {
    const rows = parseCsvRows(trimmed).filter(r => r.some(c => c.trim() !== ""));
    if (rows.length < 2) return [0, 0, 0];
    const headers = rows[0].map(h => h.trim().toLowerCase());
    const col = (...names) => headers.findIndex(h => names.some(n => h.includes(n)));
    const tIdx = col("title", "subject", "tarea", "nombre");
    if (tIdx < 0) return [0, 0, 0];
    const lIdx = col("list", "lista"), nIdx = col("note", "body", "nota"), iIdx = col("important", "importance"), dIdx = col("due", "fecha"), sIdx = col("status", "completed");
    const byList = {};
    rows.slice(1).forEach(cols => {
      const cell = (i) => (i >= 0 ? (cols[i] || "").trim() : "");
      const title = cell(tIdx);
      if (!title) return;
      const lName = cell(lIdx) || "Importadas";
      byList[lName] = byList[lName] || [];
      const dueRaw = cell(dIdx);
      byList[lName].push({
        title, note: cell(nIdx),
        important: ["high", "true", "1"].includes(cell(iIdx).toLowerCase()),
        completed: ["completed", "true", "1"].includes(cell(sIdx).toLowerCase()),
        dueDate: /^\d{4}-\d{2}-\d{2}/.test(dueRaw) ? strToEpochDay(dueRaw.slice(0, 10)) : null
      });
    });
    Object.entries(byList).forEach(([name, items], li) => {
      const lid = uid();
      state.lists.push({ id: lid, name, color: hexToAndroidInt("#265396"), icon: "list", groupId: null, position: t + li, updatedAt: t, hlc: hlcTick(), deleted: false });
      la++;
      items.forEach((it, ti) => {
        state.tasks.push({ id: uid(), listId: lid, title: it.title, note: it.note, dueDate: it.dueDate, reminderAt: null, important: it.important, priority: 0, estimatedMinutes: null, timeSpentMinutes: 0, myDay: null, repeatRule: null, repeatFromCompletion: false, repeatSourceId: null, completedAt: it.completed ? t : null, position: t + ti, updatedAt: t, hlc: hlcTick(), deleted: false });
        ta++;
      });
    });
    return [la, ta, 0];
  }
}
function parseCsvRows(text) {
  const rows = [];
  let row = [], cur = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      rows.push(row); row = [];
    } else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
function importAnyFile(ev) {
  const f = ev.target.files[0];
  if (!f) return;
  if (/\.zip$/i.test(f.name)) {
    importBackupZip(f).finally(() => { ev.target.value = ""; });
    return;
  }
  const r = new FileReader();
  r.onload = () => {
    try {
      const [la, ta, sa] = importMicrosoftTodo(r.result);
      saveState(); renderAll();
      showToast(`Importado: ${la} listas, ${ta} tareas, ${sa} pasos`);
    } catch (err) {
      showToast(`No se pudo importar el archivo: ${err?.message || err}`);
    }
    ev.target.value = "";
  };
  r.onerror = () => { showToast("No se pudo leer el archivo"); ev.target.value = ""; };
  r.readAsText(f);
}

// ---- Copia de seguridad ZIP (compatible con Android BackupManager: snapshot.json + attachments/<hash>) ----
const _crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = _crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function buildZip(entries) {
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = (((now.getFullYear() - 1980) & 0x7F) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, e.data.length, true); lh.setUint32(22, e.data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, name, e.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, e.data.length, true); ch.setUint32(24, e.data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(ch.buffer, name);
    offset += 30 + name.length + e.data.length;
  }
  const cdSize = central.reduce((s, p) => s + (p.byteLength ?? p.length), 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
}
async function _inflateRaw(bytes) {
  if (typeof DecompressionStream === "undefined") throw new Error("Tu navegador no soporta descomprimir ZIP");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function readZip(buffer) {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("El archivo no es un ZIP válido");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("ZIP corrupto");
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    const dataStart = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const raw = bytes.subarray(dataStart, dataStart + csize);
    out.set(name, method === 0 ? raw : method === 8 ? await _inflateRaw(raw) : null);
  }
  return out;
}
async function exportBackupZip() {
  try {
    const enc = new TextEncoder();
    const entries = [{ name: "snapshot.json", data: enc.encode(buildSnapshotJson()) }];
    const seen = new Set();
    for (const att of state.attachments) {
      if (att.deleted || !att.hash || seen.has(att.hash)) continue;
      const blob = await getAttachmentBlob(att.id);
      if (!blob) continue;
      seen.add(att.hash);
      entries.push({ name: `attachments/${att.hash}`, data: new Uint8Array(await blob.arrayBuffer()) });
    }
    const zip = buildZip(entries);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(zip);
    a.download = `taskgp-backup-${todayStr()}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    showToast(`Copia creada: ${state.lists.filter(l => !l.deleted).length} listas, ${state.tasks.filter(t => !t.deleted).length} tareas, ${seen.size} adjuntos`);
  } catch (err) {
    showToast(`No se pudo crear la copia: ${err?.message || err}`);
  }
}
async function importBackupZip(file) {
  try {
    const entries = await readZip(await file.arrayBuffer());
    const snapEntry = [...entries.keys()].find(k => k === "snapshot.json" || k.endsWith("/snapshot.json"));
    if (!snapEntry || !entries.get(snapEntry)) throw new Error("El .zip no contiene snapshot.json");
    const json = new TextDecoder().decode(entries.get(snapEntry));
    const res = mergeSnapshotIntoState(state, json, {
      nowProvider: nowMs,
      lastFullExportAt: state.syncMeta?.lastFullExportAt || 0,
      hlcObserveFn: hlcObserve,
      hlcTickFn: hlcTick,
      forceRestore: true,
    });
    for (const att of state.attachments) {
      if (att.deleted || !att.hash) continue;
      const data = entries.get(`attachments/${att.hash}`) || [...entries.entries()].find(([k]) => k.endsWith(`/attachments/${att.hash}`))?.[1];
      if (!data) continue;
      if (!(await getAttachmentBlob(att.id))) await putAttachmentBlob(att.id, new Blob([data], { type: att.mimeType || "application/octet-stream" }));
    }
    saveState(); renderAll();
    showToast(`Copia restaurada: ${res.mergedLists} listas, ${res.mergedTasks} tareas, ${res.mergedSteps} pasos`);
  } catch (err) {
    showToast(`No se pudo restaurar la copia: ${err?.message || err}`);
  }
}
