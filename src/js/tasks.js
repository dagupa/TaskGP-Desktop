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
  const listId = ["myday", "important", "planned", "all"].includes(currentSource) || currentSource.startsWith("tag_") || currentSource.startsWith("view_")
    ? ensureDefaultList()
    : currentSource;
  const task = {
    id: uid(), listId, title, note: "",
    dueDate: currentSource === "planned" ? dateToEpochDay(new Date()) : null,
    reminderAt: null,
    important: currentSource === "important",
    priority: 0,
    myDay: currentSource === "myday" ? todayStr() : null,
    repeatRule: null,
    repeatFromCompletion: false,
    repeatSourceId: null,
    completedAt: null, position: t, updatedAt: t, hlc: hlcTick(), deleted: false
  };
  state.tasks.push(task);
  selectedTaskId = task.id;
  saveState();
  renderAll();
}
function addTaskToNamedList(title, listName = "Tareas") {
  const trimmed = (title || "").trim();
  if (!trimmed) return;
  const listId = ensureNamedList(listName);
  const t = nowMs();
  const task = {
    id: uid(), listId, title: trimmed, note: "",
    dueDate: null, reminderAt: null,
    important: false, priority: 0, myDay: null,
    repeatRule: null, repeatFromCompletion: false, repeatSourceId: null,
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
          myDay: null,
          completedAt: null,
          updatedAt: t,
          hlc: hlcTick(),
        };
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
  if (selectedTaskId === id) selectedTaskId = null;
  saveState();
  renderAll();
  showToast("Tarea eliminada", () => {
    const newT = nowMs();
    task.deleted = false;
    touchEntity(task, newT);
    state.steps.filter(s => s.taskId === id && s.updatedAt === t).forEach(s => { s.deleted = false; touchEntity(s, newT); });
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
