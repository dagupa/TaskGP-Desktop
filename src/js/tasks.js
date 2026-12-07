function addTask() {
  const inp = document.getElementById("newTaskInput");
  const title = inp.value.trim();
  if (!title) return;
  const pool = tasksForSource(currentSource);
  const existing = pool.find(t => t.title.trim().toLowerCase() === title.toLowerCase());
  if (existing) {
    playClick();
    if (existing.completedAt == null) {
      selectedTaskId = existing.id;
      renderAll();
      showToast(`Ya existe «${existing.title}» como pendiente`);
    } else if (confirm(`«${existing.title}» ya existe como completada. ¿Quieres desmarcarla para que aparezca como pendiente?`)) {
      existing.completedAt = null;
      touchEntity(existing);
      inp.value = "";
      renderSuggestions();
      saveState();
      renderAll();
    }
    return;
  }
  inp.value = "";
  renderSuggestions();
  const t = nowMs();
  const parsed = (typeof parseNaturalLanguageTask === "function") ? parseNaturalLanguageTask(title) : null;
  const meta = parsed && parsed.hasMetadata ? parsed : null;
  const listId = ["myday", "important", "planned", "all"].includes(currentSource) || currentSource.startsWith("tag_") || currentSource.startsWith("view_")
    ? ensureDefaultList()
    : currentSource;
  const task = {
    id: uid(), listId, title: meta ? meta.title : title, note: "",
    dueDate: meta && meta.dueDate != null ? meta.dueDate : (currentSource === "planned" ? dateToEpochDay(new Date()) : null),
    reminderAt: meta ? meta.reminderAt : null,
    important: (meta ? meta.important : false) || currentSource === "important",
    priority: 0,
    myDay: currentSource === "myday" ? todayStr() : null,
    repeatRule: meta ? meta.repeatRule : null,
    repeatFromCompletion: false,
    repeatSourceId: null,
    estimatedMinutes: null,
    timeSpentMinutes: 0,
    completedAt: null, position: t, updatedAt: t, hlc: hlcTick(), deleted: false
  };
  state.tasks.push(task);
  if (currentSource.startsWith("tag_")) {
    const tagId = currentSource.slice(4);
    if (!Array.isArray(state.taskTags)) state.taskTags = [];
    state.taskTags.push({ taskId: task.id, tagId, updatedAt: t, hlc: hlcTick(), deleted: false });
  }
  if (task.reminderAt && typeof ensureNotificationPermission === "function") ensureNotificationPermission();
  selectedTaskId = task.id;
  saveState();
  renderAll();
}
function addTaskToNamedList(title, listName = "Tareas", targetListId = null) {
  const trimmed = (title || "").trim();
  if (!trimmed) return;
  const listId = targetListId || ensureNamedList(listName);
  const t = nowMs();
  const task = {
    id: uid(), listId, title: trimmed, note: "",
    dueDate: null, reminderAt: null,
    important: false, priority: 0, myDay: null,
    repeatRule: null, repeatFromCompletion: false, repeatSourceId: null,
    estimatedMinutes: null, timeSpentMinutes: 0,
    completedAt: null, position: t, updatedAt: t, hlc: hlcTick(), deleted: false
  };
  state.tasks.push(task);
  selectedTaskId = task.id;
  saveState();
  renderAll();
}
function toggleTaskDone(id, todayEpOverride) {
  const task = state.tasks.find(t => t.id === id && !t.deleted);
  if (!task) return;
  const t = nowMs();
  if (task.completedAt == null) {
    if (typeof playDing === "function") playDing();
    task.completedAt = t;
    touchEntity(task, t);
    if (task.repeatRule) {
      const todayEp = todayEpOverride ?? dateToEpochDay(new Date());
      const nextDue = nextRepeatDueDate(task.repeatRule, task.dueDate, !!task.repeatFromCompletion, todayEp);
      if (nextDue != null) {
        let nextRem = null;
        if (task.reminderAt) {
          const oldRd = new Date(task.reminderAt);
          const nextDateObj = new Date(nextDue * 86400000);
          nextRem = new Date(
            nextDateObj.getUTCFullYear(),
            nextDateObj.getUTCMonth(),
            nextDateObj.getUTCDate(),
            oldRd.getHours(),
            oldRd.getMinutes(),
            0,
            0
          ).getTime();
        }
        const nextTask = {
          ...task,
          id: uid(),
          dueDate: nextDue,
          reminderAt: nextRem,
          priority: task.priority ?? 0,
          repeatRule: consumeRepeatOccurrence(task.repeatRule),
          repeatFromCompletion: !!task.repeatFromCompletion,
          repeatSourceId: task.id,
          estimatedMinutes: task.estimatedMinutes ?? null,
          timeSpentMinutes: 0,
          myDay: null,
          completedAt: null,
          updatedAt: t,
          hlc: hlcTick(),
        };
        delete nextTask.calendarEventId;
        state.tasks.push(nextTask);
        state.steps.filter(s => !s.deleted && s.taskId === task.id).forEach(s => {
          state.steps.push({ ...s, id: uid(), taskId: nextTask.id, done: false, updatedAt: t, hlc: hlcTick() });
        });
        state.attachments.filter(a => !a.deleted && a.taskId === task.id).forEach(a => {
          const clonedAtt = { ...a, id: uid(), taskId: nextTask.id, updatedAt: t, hlc: hlcTick() };
          state.attachments.push(clonedAtt);
          if (typeof getAttachmentBlob === "function" && typeof putAttachmentBlob === "function" && typeof indexedDB !== "undefined") {
            getAttachmentBlob(a.id).then(blob => { if (blob) return putAttachmentBlob(clonedAtt.id, blob); }).catch(() => {});
          }
        });
        (state.taskTags || []).filter(tt => !tt.deleted && tt.taskId === task.id).forEach(tt => {
          state.taskTags.push({ taskId: nextTask.id, tagId: tt.tagId, updatedAt: t, hlc: hlcTick(), deleted: false });
        });
      }
    }
    if (typeof showToast === "function") {
      showToast("Tarea completada", () => { toggleTaskDone(id, todayEpOverride); });
    }
  } else {
    // Sucesoras previas a repeatSourceId no se enlazan con heurísticas.
    const linkedSuccessor = task.repeatRule
      ? state.tasks
          .filter(x => !x.deleted && x.repeatSourceId === task.id)
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null
      : null;
    const untouched = (linkedSuccessor && linkedSuccessor.completedAt == null && linkedSuccessor.updatedAt === task.completedAt)
      ? linkedSuccessor
      : null;
    if (untouched) {
      untouched.deleted = true;
      touchEntity(untouched, t);
      state.steps.filter(s => !s.deleted && s.taskId === untouched.id).forEach(s => { s.deleted = true; touchEntity(s, t); });
      state.attachments.filter(a => !a.deleted && a.taskId === untouched.id).forEach(a => { a.deleted = true; touchEntity(a, t); });
      (state.taskTags || []).filter(tt => !tt.deleted && tt.taskId === untouched.id).forEach(tt => { tt.deleted = true; touchEntity(tt, t); });
    } else if (linkedSuccessor) {
      task.repeatRule = null;
    }
    task.completedAt = null;
    touchEntity(task, t);
  }
  saveState();
  if (typeof renderAll === "function") renderAll();
}

function deleteTaskWithUndo(id) {
  const task = state.tasks.find(t => t.id === id && !t.deleted);
  if (!task) return;
  const t = nowMs();
  task.deleted = true;
  touchEntity(task, t);
  state.steps.filter(s => s.taskId === id && !s.deleted).forEach(s => { s.deleted = true; touchEntity(s, t); });
  state.attachments.filter(a => a.taskId === id && !a.deleted).forEach(a => { a.deleted = true; touchEntity(a, t); });
  if (selectedTaskId === id) selectedTaskId = null;
  saveState();
  renderAll();
  showToast("Tarea eliminada", () => {
    const newT = nowMs();
    task.deleted = false;
    touchEntity(task, newT);
    state.steps.filter(s => s.taskId === id && s.deleted && s.updatedAt === t).forEach(s => { s.deleted = false; touchEntity(s, newT); });
    state.attachments.filter(a => a.taskId === id && a.deleted && a.updatedAt === t).forEach(a => { a.deleted = false; touchEntity(a, newT); });
    saveState();
    renderAll();
  });
}
function addStep(taskId) {
  const inp = document.getElementById("newStepInp");
  const title = inp.value.trim();
  if (!title) return;
  const t = nowMs();
  state.steps.push({ id: uid(), taskId, title, done: false, position: t, updatedAt: t, hlc: hlcTick(), deleted: false });
  saveState(); renderAll();
}

if (typeof module !== "undefined") {
  module.exports = { addTask, toggleTaskDone, deleteTaskWithUndo, addStep, setDueOffset, handleAttachFiles };
}

function setDueOffset(taskId, days) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  if (days == null) task.dueDate = null;
  else {
    const d = new Date(); d.setDate(d.getDate() + days);
    task.dueDate = dateToEpochDay(d);
  }
  touchEntity(task); saveState(); renderAll();
}
async function handleAttachFiles(taskId, ev) {
  for (const f of ev.target.files) {
    const id = uid();
    const hash = await computeSha256Hex(f);
    await putAttachmentBlob(id, f);
    state.attachments.push({ id, taskId, fileName: f.name, mimeType: f.type || "*/*", hash, updatedAt: nowMs(), hlc: hlcTick(), deleted: false });
  }
  saveState(); renderAll();
}

if (typeof module !== "undefined") {
  module.exports = { addTask, toggleTaskDone, deleteTaskWithUndo, addStep, setDueOffset, handleAttachFiles };
}

// ---- Selección múltiple y acciones en lote (paridad con Android batch*) ----
function toggleSelectionMode() {
  selectionMode = !selectionMode;
  selectedTaskIds.clear();
  renderTasks();
}
function toggleTaskSelection(id) {
  if (selectedTaskIds.has(id)) selectedTaskIds.delete(id); else selectedTaskIds.add(id);
  renderTasks();
}
function selectAllVisibleTasks() {
  const ids = visibleTaskIds.filter(id => state.tasks.some(t => t.id === id && !t.deleted && t.completedAt == null));
  const allSelected = ids.length > 0 && ids.every(id => selectedTaskIds.has(id));
  if (allSelected) selectedTaskIds.clear(); else ids.forEach(id => selectedTaskIds.add(id));
  renderTasks();
}
function _selectedTaskIdList() {
  return [...selectedTaskIds].filter(id => state.tasks.some(t => t.id === id && !t.deleted));
}
function renderBatchBar() {
  const bar = document.getElementById("batchBar");
  if (!bar) return;
  const addBar = document.getElementById("addBar");
  const sugg = document.getElementById("suggestBox");
  const btn = document.getElementById("selectModeBtn");
  if (btn) btn.textContent = selectionMode ? "✕ Cancelar selección" : "☐ Seleccionar";
  bar.style.display = selectionMode ? "flex" : "none";
  if (addBar) addBar.style.display = selectionMode ? "none" : "";
  if (sugg && selectionMode) sugg.style.display = "none";
  if (!selectionMode) return;
  document.getElementById("batchCount").textContent = `${selectedTaskIds.size} seleccionada${selectedTaskIds.size === 1 ? "" : "s"}`;
  const sel = document.getElementById("batchListSelect");
  sel.innerHTML = `<option value="">Mover a lista…</option>` + activeLists().map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join("");
}
function batchCompleteSelected() {
  const ids = _selectedTaskIdList().filter(id => state.tasks.find(t => t.id === id).completedAt == null);
  if (!ids.length) return;
  ids.forEach(id => toggleTaskDone(id));
  showToast(`${ids.length} tarea${ids.length === 1 ? "" : "s"} completada${ids.length === 1 ? "" : "s"}`);
  selectedTaskIds.clear();
  renderTasks();
}
function batchAddToMyDay() {
  const ids = _selectedTaskIdList();
  if (!ids.length) return;
  const t = nowMs();
  const day = todayStr();
  ids.forEach(id => { const task = state.tasks.find(x => x.id === id); task.myDay = day; touchEntity(task, t); });
  saveState();
  showToast(`${ids.length} tarea${ids.length === 1 ? "" : "s"} añadida${ids.length === 1 ? "" : "s"} a Mi día`);
  renderAll();
}
function batchSetPriority(val) {
  const sel = document.getElementById("batchPrioritySelect");
  if (sel) sel.value = "";
  if (val === "" || val == null) return;
  const ids = _selectedTaskIdList();
  if (!ids.length) return;
  const prio = parseInt(val, 10) || 0;
  const t = nowMs();
  ids.forEach(id => { const task = state.tasks.find(x => x.id === id); task.priority = prio; touchEntity(task, t); });
  saveState();
  renderAll();
}
function batchMoveToList(listId) {
  if (!listId) return;
  const ids = _selectedTaskIdList();
  if (!ids.length || !state.lists.some(l => l.id === listId && !l.deleted)) return;
  const t = nowMs();
  ids.forEach(id => { const task = state.tasks.find(x => x.id === id); task.listId = listId; touchEntity(task, t); });
  saveState();
  showToast(`${ids.length} tarea${ids.length === 1 ? "" : "s"} movida${ids.length === 1 ? "" : "s"}`);
  renderAll();
}
function batchDeleteSelected() {
  const ids = _selectedTaskIdList();
  if (!ids.length) return;
  const t = nowMs();
  ids.forEach(id => {
    const task = state.tasks.find(x => x.id === id);
    task.deleted = true; touchEntity(task, t);
    state.steps.filter(s => s.taskId === id && !s.deleted).forEach(s => { s.deleted = true; touchEntity(s, t); });
    state.attachments.filter(a => a.taskId === id && !a.deleted).forEach(a => { a.deleted = true; touchEntity(a, t); });
    if (selectedTaskId === id) selectedTaskId = null;
  });
  selectedTaskIds.clear();
  saveState();
  renderAll();
  showToast(`${ids.length} tarea${ids.length === 1 ? "" : "s"} eliminada${ids.length === 1 ? "" : "s"}`, () => {
    const newT = nowMs();
    ids.forEach(id => {
      const task = state.tasks.find(x => x.id === id);
      if (task && task.deleted && task.updatedAt === t) { task.deleted = false; touchEntity(task, newT); }
      state.steps.filter(s => s.taskId === id && s.deleted && s.updatedAt === t).forEach(s => { s.deleted = false; touchEntity(s, newT); });
      state.attachments.filter(a => a.taskId === id && a.deleted && a.updatedAt === t).forEach(a => { a.deleted = false; touchEntity(a, newT); });
    });
    saveState();
    renderAll();
  });
}

function setTaskEstimate(taskId, mins) {
  const task = state.tasks.find(t => t.id === taskId && !t.deleted);
  if (!task) return;
  task.estimatedMinutes = mins;
  touchEntity(task);
  saveState();
  renderAll();
}
