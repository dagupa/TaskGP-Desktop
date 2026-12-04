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
    const lines = trimmed.split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return [0, 0, 0];
    const headers = lines[0].split(",").map(h => h.trim().toLowerCase());
    const col = (...names) => headers.findIndex(h => names.some(n => h.includes(n)));
    const tIdx = col("title", "subject", "tarea", "nombre");
    if (tIdx < 0) return [0, 0, 0];
    const lIdx = col("list", "lista"), nIdx = col("note", "body", "nota"), iIdx = col("important", "importance"), dIdx = col("due", "fecha"), sIdx = col("status", "completed");
    const byList = {};
    lines.slice(1).forEach(line => {
      const cols = line.split(",");
      const title = (cols[tIdx] || "").replace(/^"|"$/g, "").trim();
      if (!title) return;
      const lName = (cols[lIdx] || "Importadas").replace(/^"|"$/g, "").trim() || "Importadas";
      byList[lName] = byList[lName] || [];
      byList[lName].push({
        title, note: (cols[nIdx] || "").trim(),
        important: ["high", "true", "1"].includes((cols[iIdx] || "").trim().toLowerCase()),
        completed: ["completed", "true", "1"].includes((cols[sIdx] || "").trim().toLowerCase()),
        dueDate: cols[dIdx] ? strToEpochDay(cols[dIdx].trim().slice(0, 10)) : null
      });
    });
    Object.entries(byList).forEach(([name, items], li) => {
      const lid = uid();
      state.lists.push({ id: lid, name, color: hexToAndroidInt("#265396"), icon: "list", groupId: null, position: t + li, updatedAt: t, hlc: hlcTick(), deleted: false });
      la++;
      items.forEach((it, ti) => {
        state.tasks.push({ id: uid(), listId: lid, title: it.title, note: it.note, dueDate: it.dueDate, reminderAt: null, important: it.important, priority: 0, myDay: null, repeatRule: null, repeatFromCompletion: false, repeatSourceId: null, completedAt: it.completed ? t : null, position: t + ti, updatedAt: t, hlc: hlcTick(), deleted: false });
        ta++;
      });
    });
    return [la, ta, 0];
  }
}
function importAnyFile(ev) {
  const f = ev.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const [la, ta, sa] = importMicrosoftTodo(r.result);
    saveState(); renderAll();
    showToast(`Importado: ${la} listas, ${ta} tareas, ${sa} pasos`);
  };
  r.readAsText(f);
}
