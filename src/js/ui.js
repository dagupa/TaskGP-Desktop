function applyTheme() {
  const dark = state.theme === "dark" || (state.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.body.classList.toggle("dark", dark);
}
function playDing() {
  if (!state.soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [[1046.5, 0, 0.14], [1318.5, 0.055, 0.22]].forEach(([freq, delay, dur]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.15, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + dur);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + dur);
    });
  } catch {}
}

function playClick() {
  if (!state.clickSoundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1050, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(520, ctx.currentTime + 0.045);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.045);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.048);
  } catch {}
}

function playFocusAlarm() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [[1046.5, 0, 0.22], [1318.5, 0.16, 0.22], [1567.98, 0.32, 0.36]].forEach(([freq, delay, dur]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + delay);
      gain.gain.linearRampToValueAtTime(0.10, ctx.currentTime + delay + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + dur);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + dur);
    });
  } catch {}
}

function showToast(msg, onUndo) {
  const el = document.getElementById("toast");
  const act = document.getElementById("toastAction");
  document.getElementById("toastText").textContent = msg;
  if (onUndo) {
    act.style.display = "inline";
    act.onclick = () => { el.style.display = "none"; onUndo(); };
  } else {
    act.style.display = "none";
  }
  el.style.display = "flex";
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.style.display = "none", 3500);
}
async function openCameraModal(taskId) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast("Tu navegador no permite acceso a la cámara");
    return;
  }
  cameraTaskId = taskId;
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: true });
    document.getElementById("cameraVideo").srcObject = cameraStream;
    openModal("cameraModal");
  } catch {
    showToast("No se pudo acceder a la cámara");
  }
}
function closeCameraModal() {
  if (cameraStream) { cameraStream.getTracks().forEach(t => t.stop()); cameraStream = null; }
  closeModal("cameraModal");
}
async function capturePhoto() {
  const video = document.getElementById("cameraVideo");
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  canvas.getContext("2d").drawImage(video, 0, 0);
  canvas.toBlob(async (blob) => {
    if (blob && cameraTaskId) {
      const id = uid();
      const hash = await computeSha256Hex(blob);
      await putAttachmentBlob(id, blob);
      state.attachments.push({
        id, taskId: cameraTaskId,
        fileName: `foto_${todayStr()}_${Date.now().toString().slice(-4)}.jpg`,
        mimeType: "image/jpeg", hash, updatedAt: nowMs(), hlc: hlcTick(), deleted: false
      });
      saveState(); renderAll();
    }
    closeCameraModal();
  }, "image/jpeg", 0.9);
}

function openInGoogleCalendar(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  const fmtUtc = (d) => d.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  let datesParam = "";
  if (task.reminderAt) {
    const start = new Date(task.reminderAt);
    const end = new Date(task.reminderAt + 3600000);
    datesParam = `&dates=${fmtUtc(start)}/${fmtUtc(end)}`;
  } else if (task.dueDate != null) {
    const s = epochDayToStr(task.dueDate).replace(/-/g, "");
    const e = epochDayToStr(task.dueDate + 1).replace(/-/g, "");
    datesParam = `&dates=${s}/${e}`;
  }
  const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(task.title)}&details=${encodeURIComponent(task.note || "")}${datesParam}`;
  window.open(url, "_blank");
}

function onSortChange(sort) {
  setSortOrderForSource(currentSource, sort);
  renderTasks();
}

function openOverdueCalendarModal(task) {
  activeOverdueTaskId = task.id;
  const tEpoch = dateToEpochDay(new Date());
  const daysOverdue = tEpoch - task.dueDate;
  const daysLabel = daysOverdue === 1 ? "1 día" : `${daysOverdue} días`;
  const dateStr = formatDate(task.dueDate);
  document.getElementById("overdueCalendarMsg").textContent =
    `«${task.title}» venció hace ${daysLabel} (${dateStr}). ¿Quieres eliminarlo definitivamente o ponerle otra fecha de vencimiento?`;
  document.getElementById("overdueCalendarDateInput").value = todayStr();
  openModal("overdueCalendarModal");
}

function dismissOverdueCalendarPrompt() {
  if (activeOverdueTaskId) handledOverdueIds.add(activeOverdueTaskId);
  activeOverdueTaskId = null;
  closeModal("overdueCalendarModal");
  renderTasks();
}

function rescheduleOverdueCalendarTask() {
  const id = activeOverdueTaskId;
  if (!id) return;
  const dateVal = document.getElementById("overdueCalendarDateInput").value;
  const task = state.tasks.find(t => t.id === id && !t.deleted);
  if (task && dateVal) {
    task.dueDate = strToEpochDay(dateVal);
    touchEntity(task, nowMs());
    saveState();
  }
  handledOverdueIds.add(id);
  activeOverdueTaskId = null;
  closeModal("overdueCalendarModal");
  renderAll();
}

function deleteOverdueCalendarTask() {
  const id = activeOverdueTaskId;
  if (!id) return;
  const task = state.tasks.find(t => t.id === id && !t.deleted);
  if (task) {
    const t = nowMs();
    task.deleted = true;
    task.calendarEventId = null;
    touchEntity(task, t);
    state.steps.filter(s => s.taskId === id && !s.deleted).forEach(s => { s.deleted = true; touchEntity(s, t); });
    state.attachments.filter(a => a.taskId === id && !a.deleted).forEach(a => { a.deleted = true; touchEntity(a, t); });
    if (selectedTaskId === id) selectedTaskId = null;
    saveState();
  }
  handledOverdueIds.add(id);
  activeOverdueTaskId = null;
  closeModal("overdueCalendarModal");
  renderAll();
}

// Modals
function openModal(id) { document.getElementById(id).style.display = "flex"; }
function closeModal(id) { document.getElementById(id).style.display = "none"; }

function showUpdateBanner(msg, onAction) {
  const banner = document.getElementById("updateBanner");
  const textEl = document.getElementById("updateBannerText");
  const btn = document.getElementById("updateBannerBtn");
  if (!banner || !textEl || !btn) return;
  textEl.textContent = msg;
  btn.onclick = () => { banner.style.display = "none"; if (onAction) onAction(); };
  banner.style.display = "flex";
}

function openSettingsModal() {
  document.getElementById("themeSelect").value = state.theme;
  document.getElementById("soundToggle").checked = !!state.soundEnabled;
  document.getElementById("clickSoundToggle").checked = !!state.clickSoundEnabled;
  const cmpEl = document.getElementById("compactToggle");
  if (cmpEl) cmpEl.checked = !!state.compactMode;
  document.getElementById("digestToggle").checked = !!state.digestEnabled;
  document.getElementById("digestTime").value = state.digestTime || "09:00";
  document.getElementById("digestTimeWrap").style.display = state.digestEnabled ? "block" : "none";
  const persistEl = document.getElementById("storagePersistStatus");
  if (persistEl) {
    const p = getStoragePersisted();
    persistEl.textContent = p === true ? "Sí" : p === false ? "No" : "No soportado";
  }
  const autoSel = document.getElementById("syncAutoSelect");
  if (autoSel) autoSel.value = String(state.syncMeta?.autoIntervalMs || 0);
  const statusEl = document.getElementById("syncLastStatusText");
  if (statusEl) {
    const st = state.syncMeta?.lastStatus;
    if (!st) {
      statusEl.textContent = "Última sync: nunca";
      statusEl.style.color = "var(--muted)";
    } else if (st.error) {
      statusEl.textContent = `Última sync (${new Date(st.timestamp).toLocaleString()}): error — ${st.error}`;
      statusEl.style.color = "var(--error)";
    } else {
      let msg = `Última sync (${new Date(st.timestamp).toLocaleString()}): ${st.mergedLists} listas, ${st.mergedTasks} tareas, ${st.mergedSteps} pasos, ${st.mergedAttachments} adjuntos`;
      if (st.prunedStaleGhosts > 0) msg += ` · ${st.prunedStaleGhosts} antiguos descartados`;
      if (st.warning) msg += `\n${st.warning}`;
      statusEl.textContent = msg;
      statusEl.style.color = st.warning ? "var(--error)" : "var(--muted)";
    }
  }
  openModal("settingsModal");
}
function changeTheme(val) { state.theme = val; saveState(); applyTheme(); }
function toggleSound(val) { state.soundEnabled = val; saveState(); }
function toggleClickSound(val) { state.clickSoundEnabled = val; saveState(); if (val) playClick(); }
function toggleCompactMode(val) { state.compactMode = !!val; saveState(); renderAll(); }
function changeMainViewMode(mode) { mainViewMode = mode || "list"; renderTasks(); }
function shiftCalendarMonth(delta) {
  if (delta === 0) calendarCursor = new Date();
  else calendarCursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + delta, 1);
  renderTasks();
}
function toggleQuickFilter(key) {
  if (activeQuickFilters.has(key)) activeQuickFilters.delete(key);
  else activeQuickFilters.add(key);
  renderAll();
}
function clearQuickFilters() { activeQuickFilters.clear(); renderAll(); }
function toggleNotePreview() { notePreviewMode = !notePreviewMode; renderDetail(); }
async function toggleDigest(val) {
  if (val) await ensureNotificationPermission();
  state.digestEnabled = val;
  document.getElementById("digestTimeWrap").style.display = val ? "block" : "none";
  saveState();
}
function changeDigestTime(val) { state.digestTime = val || "09:00"; saveState(); }

function openStatsModal() {
  const stats = computeTaskStats(state.tasks);
  const max = Math.max(1, ...stats.weekly.map(w => w.count));
  document.getElementById("statsSummary").innerHTML =
    `<div><strong>${stats.total}</strong> tareas completadas en total</div>` +
    `<div>🔥 Racha actual: <strong>${stats.streak}</strong> ${stats.streak === 1 ? "día" : "días"}</div>`;
  document.getElementById("statsWeeks").innerHTML = stats.weekly.map(w => {
    const label = w.weekStart.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
    const pct = Math.round((w.count / max) * 100);
    return `<div style="display:flex;align-items:center;gap:8px;font-size:12px;margin:3px 0;">` +
      `<span style="width:56px;color:var(--muted);">${escapeHtml(label)}</span>` +
      `<div style="flex:1;background:var(--border);border-radius:4px;height:12px;overflow:hidden;">` +
      `<div style="width:${pct}%;height:100%;background:var(--primary);"></div></div>` +
      `<span style="width:24px;text-align:right;">${w.count}</span></div>`;
  }).join("");
  openModal("statsModal");
}

let pendingListTemplateId = null;
let selectedGroupId = null;

function openListModal(lst = null, templateId = null) {
  editingListId = lst ? lst.id : null;
  pendingListTemplateId = (!lst && templateId) ? templateId : null;
  const tpl = pendingListTemplateId ? (state.listTemplates || []).find(x => x.id === pendingListTemplateId && !x.deleted) : null;
  document.getElementById("listModalTitle").textContent = lst ? "Editar lista" : (tpl ? `Nueva lista (${tpl.name})` : "Nueva lista");
  document.getElementById("listNameInput").value = lst ? lst.name : "";
  document.getElementById("deleteListBtn").style.display = lst ? "inline-block" : "none";
  const tplListBtn = document.getElementById("saveListTplBtn");
  if (tplListBtn) tplListBtn.style.display = lst ? "inline-block" : "none";
  const useListTplBtn = document.getElementById("useListTplBtn");
  if (useListTplBtn) useListTplBtn.style.display = lst ? "none" : "inline-block";
  modalColor = lst ? androidIntToHex(lst.color) : (tpl && tpl.color != null ? androidIntToHex(tpl.color) : PRESET_COLORS[0]);
  modalIcon = lst ? (lst.icon || "list") : (tpl ? (tpl.icon || "list") : "list");
  const groups = activeListGroups();
  const groupWrap = document.getElementById("listGroupWrap");
  const groupSel = document.getElementById("listGroupSelect");
  if (groupWrap && groupSel) {
    groupWrap.style.display = groups.length > 0 ? "block" : "none";
    groupSel.innerHTML = `<option value="">Sin grupo</option>` + groups.map(g => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join("");
    const defaultGroupId = (!lst && selectedGroupId && groups.some(g => g.id === selectedGroupId)) ? selectedGroupId : "";
    groupSel.value = (lst && lst.groupId && groups.some(g => g.id === lst.groupId)) ? lst.groupId : defaultGroupId;
  }
  renderColorGrid();
  renderIconGrid();
  openModal("listModalBackdrop");
}
function renderColorGrid() {
  const grid = document.getElementById("colorGrid");
  grid.innerHTML = "";
  PRESET_COLORS.forEach(c => {
    const d = document.createElement("div");
    d.className = "color-dot" + (c.toUpperCase() === modalColor.toUpperCase() ? " selected" : "");
    d.style.background = c;
    d.onclick = () => { modalColor = c; renderColorGrid(); };
    grid.appendChild(d);
  });
  const custom = document.createElement("input");
  custom.type = "color"; custom.value = modalColor; custom.title = "Color personalizado";
  custom.onchange = (e) => { modalColor = e.target.value; renderColorGrid(); };
  grid.appendChild(custom);
}
function renderIconGrid() {
  const grid = document.getElementById("iconGrid");
  grid.innerHTML = "";
  LIST_ICONS.forEach(([key, ico]) => {
    const d = document.createElement("div");
    d.className = "icon-opt" + (key === modalIcon ? " selected" : "");
    d.textContent = ico;
    d.onclick = () => { modalIcon = key; renderIconGrid(); };
    grid.appendChild(d);
  });
}
function saveListModal() {
  const name = document.getElementById("listNameInput").value.trim();
  if (!name) return;
  const groupId = document.getElementById("listGroupSelect")?.value || null;
  const t = nowMs();
  if (editingListId) {
    const lst = state.lists.find(l => l.id === editingListId);
    if (lst) { lst.name = name; lst.color = hexToAndroidInt(modalColor); lst.icon = modalIcon; lst.groupId = groupId; touchEntity(lst, t); }
  } else if (pendingListTemplateId) {
    const tplId = pendingListTemplateId;
    pendingListTemplateId = null;
    closeModal("listModalBackdrop");
    instantiateListTemplate(tplId, name, hexToAndroidInt(modalColor), modalIcon, groupId);
    return;
  } else {
    const l = { id: uid(), name, color: hexToAndroidInt(modalColor), icon: modalIcon, groupId, position: t, updatedAt: t, hlc: hlcTick(), deleted: false };
    state.lists.push(l);
    currentSource = l.id;
  }
  saveState(); closeModal("listModalBackdrop"); renderAll();
}
function deleteEditingList() {
  if (!editingListId) return;
  const t = nowMs();
  const lst = state.lists.find(l => l.id === editingListId);
  if (lst) { lst.deleted = true; touchEntity(lst, t); }
  state.tasks.filter(tk => tk.listId === editingListId && !tk.deleted).forEach(tk => {
    tk.deleted = true; touchEntity(tk, t);
    state.steps.filter(s => s.taskId === tk.id && !s.deleted).forEach(s => { s.deleted = true; touchEntity(s, t); });
    state.attachments.filter(a => a.taskId === tk.id && !a.deleted).forEach(a => { a.deleted = true; touchEntity(a, t); });
    if (typeof firedReminders !== "undefined") firedReminders.delete(tk.id);
  });
  if (currentSource === editingListId) currentSource = "myday";
  selectedTaskId = null;
  saveState(); closeModal("listModalBackdrop"); renderAll();
}

function openTagModal(tag = null) {
  editingTagId = tag ? tag.id : null;
  document.getElementById("tagModalTitle").textContent = tag ? "Editar etiqueta" : "Nueva etiqueta";
  document.getElementById("tagNameInput").value = tag ? tag.name : "";
  document.getElementById("deleteTagBtn").style.display = tag ? "inline-block" : "none";
  tagModalColor = tag ? androidIntToHex(tag.color) : PRESET_COLORS[1];
  renderTagColorGrid();
  openModal("tagModalBackdrop");
}
function renderTagColorGrid() {
  const grid = document.getElementById("tagColorGrid");
  grid.innerHTML = "";
  PRESET_COLORS.forEach(c => {
    const d = document.createElement("div");
    d.className = "color-dot" + (c.toUpperCase() === tagModalColor.toUpperCase() ? " selected" : "");
    d.style.background = c;
    d.onclick = () => { tagModalColor = c; renderTagColorGrid(); };
    grid.appendChild(d);
  });
  const custom = document.createElement("input");
  custom.type = "color"; custom.value = tagModalColor; custom.title = "Color personalizado";
  custom.onchange = (e) => { tagModalColor = e.target.value; renderTagColorGrid(); };
  grid.appendChild(custom);
}

function openGroupModal(grp = null) {
  editingGroupId = grp ? grp.id : null;
  document.getElementById("groupModalTitle").textContent = grp ? "Editar grupo" : "Nuevo grupo";
  document.getElementById("groupNameInput").value = grp ? grp.name : "";
  document.getElementById("deleteGroupBtn").style.display = grp ? "inline-block" : "none";
  groupModalColor = grp ? androidIntToHex(grp.color ?? -14326577) : PRESET_COLORS[0];
  groupModalIcon = grp ? (grp.icon || "folder") : "folder";
  renderGroupColorGrid();
  renderGroupIconGrid();
  openModal("groupModalBackdrop");
}
function renderGroupColorGrid() {
  const grid = document.getElementById("groupColorGrid");
  grid.innerHTML = "";
  PRESET_COLORS.forEach(c => {
    const d = document.createElement("div");
    d.className = "color-dot" + (c.toUpperCase() === groupModalColor.toUpperCase() ? " selected" : "");
    d.style.background = c;
    d.onclick = () => { groupModalColor = c; renderGroupColorGrid(); };
    grid.appendChild(d);
  });
  const custom = document.createElement("input");
  custom.type = "color"; custom.value = groupModalColor; custom.title = "Color personalizado";
  custom.onchange = (e) => { groupModalColor = e.target.value; renderGroupColorGrid(); };
  grid.appendChild(custom);
}
function renderGroupIconGrid() {
  const grid = document.getElementById("groupIconGrid");
  grid.innerHTML = "";
  LIST_ICONS.forEach(([key, ico]) => {
    const d = document.createElement("div");
    d.className = "icon-opt" + (key === groupModalIcon ? " selected" : "");
    d.textContent = ico;
    d.onclick = () => { groupModalIcon = key; renderGroupIconGrid(); };
    grid.appendChild(d);
  });
}
function saveGroupModal() {
  const name = document.getElementById("groupNameInput").value.trim();
  if (!name) return;
  const t = nowMs();
  if (!Array.isArray(state.listGroups)) state.listGroups = [];
  if (editingGroupId) {
    const grp = state.listGroups.find(g => g.id === editingGroupId);
    if (grp) { grp.name = name; grp.color = hexToAndroidInt(groupModalColor); grp.icon = groupModalIcon; touchEntity(grp, t); }
  } else {
    state.listGroups.push({
      id: uid(), name, color: hexToAndroidInt(groupModalColor), icon: groupModalIcon,
      position: t, updatedAt: t, hlc: hlcTick(), deleted: false
    });
  }
  saveState(); closeModal("groupModalBackdrop"); renderAll();
}
function deleteEditingGroup() {
  if (!editingGroupId) return;
  const t = nowMs();
  const grp = (state.listGroups || []).find(g => g.id === editingGroupId);
  if (grp) { grp.deleted = true; touchEntity(grp, t); }
  state.lists.filter(l => l.groupId === editingGroupId && !l.deleted).forEach(l => {
    l.groupId = null; touchEntity(l, t);
  });
  saveState(); closeModal("groupModalBackdrop"); renderAll();
}

function openQuickTaskModal() {
  const inp = document.getElementById("quickTaskTitleInput");
  inp.value = "";
  openModal("quickTaskModalBackdrop");
  setTimeout(() => inp.focus(), 0);
}
function saveQuickTaskModal() {
  const inp = document.getElementById("quickTaskTitleInput");
  const title = inp.value.trim();
  if (!title) return;
  const activeLst = activeLists().find(l => l.id === currentSource);
  addTaskToNamedList(title, "Tareas", activeLst ? activeLst.id : null);
  closeModal("quickTaskModalBackdrop");
}

function openTagsPickerModal() {
  const wrap = document.getElementById("tagsPickerList");
  wrap.innerHTML = "";
  const tags = activeTags();
  if (tags.length === 0) {
    wrap.innerHTML = `<p style="font-size:13px;color:var(--muted);margin:4px 0;">No hay etiquetas creadas.</p>`;
  } else {
    tags.forEach(tg => {
      const key = `tag_${tg.id}`;
      const cnt = filterTasksForSource(key, "").filter(t => t.completedAt == null).length;
      const row = document.createElement("div");
      row.className = "picker-row";
      row.innerHTML = `<span style="color:${androidIntToHex(tg.color)};font-weight:700;">#</span>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(tg.name)}</span>
        <span class="count">${cnt > 0 ? cnt : ""}</span>
        <button class="btn" style="padding:2px 8px;font-size:12px;" title="Editar etiqueta">✎</button>`;
      row.querySelector("button").onclick = (e) => { e.stopPropagation(); closeModal("tagsPickerModalBackdrop"); openTagModal(tg); };
      row.onclick = () => {
        document.getElementById("searchInput").value = "";
        currentSource = key;
        closeModal("tagsPickerModalBackdrop");
        renderAll();
      };
      wrap.appendChild(row);
    });
  }
  openModal("tagsPickerModalBackdrop");
}

function openSavedViewsPickerModal() {
  const wrap = document.getElementById("savedViewsPickerList");
  wrap.innerHTML = "";
  const views = activeSavedViews();
  if (views.length === 0) {
    wrap.innerHTML = `<p style="font-size:13px;color:var(--muted);margin:4px 0;">No hay vistas guardadas.</p>`;
  } else {
    views.forEach(sv => {
      const key = `view_${sv.id}`;
      const cnt = filterTasksForSource(key, "").filter(t => t.completedAt == null).length;
      const row = document.createElement("div");
      row.className = "picker-row";
      row.innerHTML = `<span>🔍</span>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(sv.name)}</span>
        <span class="count">${cnt > 0 ? cnt : ""}</span>
        <button class="btn" style="padding:2px 8px;font-size:12px;" title="Eliminar vista">✕</button>`;
      row.querySelector("button").onclick = (e) => { e.stopPropagation(); deleteSavedView(sv.id); openSavedViewsPickerModal(); };
      row.onclick = () => {
        document.getElementById("searchInput").value = "";
        currentSource = key;
        closeModal("savedViewsPickerModalBackdrop");
        renderAll();
      };
      wrap.appendChild(row);
    });
  }
  openModal("savedViewsPickerModalBackdrop");
}
function saveTagModal() {
  const name = document.getElementById("tagNameInput").value.trim().replace(/^#+/, "");
  if (!name) return;
  const t = nowMs();
  if (editingTagId) {
    const tg = state.tags.find(x => x.id === editingTagId);
    if (tg) { tg.name = name; tg.color = hexToAndroidInt(tagModalColor); touchEntity(tg, t); }
  } else {
    state.tags.push({ id: uid(), name, color: hexToAndroidInt(tagModalColor), updatedAt: t, hlc: hlcTick(), deleted: false });
  }
  saveState(); closeModal("tagModalBackdrop"); renderAll();
}
function deleteEditingTag() {
  if (!editingTagId) return;
  const t = nowMs();
  const tg = state.tags.find(x => x.id === editingTagId);
  if (tg) { tg.deleted = true; touchEntity(tg, t); }
  state.taskTags.filter(tt => tt.tagId === editingTagId && !tt.deleted).forEach(tt => {
    tt.deleted = true; touchEntity(tt, t);
  });
  if (currentSource === `tag_${editingTagId}`) currentSource = "myday";
  saveState(); closeModal("tagModalBackdrop"); renderAll();
}
function toggleTaskTag(taskId, tagId) {
  const t = nowMs();
  const existing = state.taskTags.find(tt => tt.taskId === taskId && tt.tagId === tagId);
  if (existing) {
    existing.deleted = !existing.deleted;
    touchEntity(existing, t);
  } else {
    state.taskTags.push({ taskId, tagId, updatedAt: t, hlc: hlcTick(), deleted: false });
  }
  saveState(); renderAll();
}
function openSavedViewModal() {
  document.getElementById("savedViewNameInput").value = "";
  const listSel = document.getElementById("savedViewListSelect");
  listSel.innerHTML = `<option value="">Todas</option>` + activeLists().map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join("");
  const tagSel = document.getElementById("savedViewTagSelect");
  tagSel.innerHTML = `<option value="">Todas</option>` + activeTags().map(tg => `<option value="${tg.id}">#${escapeHtml(tg.name)}</option>`).join("");
  document.getElementById("savedViewPrioritySelect").value = "";
  document.getElementById("savedViewDueSelect").value = "ALL";
  openModal("savedViewModalBackdrop");
}
function saveSavedViewModal() {
  const name = document.getElementById("savedViewNameInput").value.trim();
  if (!name) return;
  const listId = document.getElementById("savedViewListSelect").value || null;
  const tagId = document.getElementById("savedViewTagSelect").value || null;
  const prioRaw = document.getElementById("savedViewPrioritySelect").value;
  const priority = prioRaw === "" ? null : parseInt(prioRaw, 10);
  const dueFilter = document.getElementById("savedViewDueSelect").value || "ALL";
  const sv = { id: uid(), name, icon: "filter", listId, tagId, priority, dueFilter, updatedAt: nowMs(), hlc: hlcTick(), deleted: false };
  state.savedViews.push(sv);
  currentSource = `view_${sv.id}`;
  saveState(); closeModal("savedViewModalBackdrop"); renderAll();
}
function deleteSavedView(id) {
  const sv = state.savedViews.find(v => v.id === id);
  if (!sv) return;
  sv.deleted = true;
  touchEntity(sv);
  if (currentSource === `view_${id}`) currentSource = "myday";
  saveState(); renderAll();
}
let activeRecognition = null;
function startSpeechRecognition(onText, targetEl = null) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    if (targetEl) targetEl.focus();
    showToast("Dictado del navegador no disponible (usa Win + H en Windows)");
    return;
  }
  if (activeRecognition) {
    try { activeRecognition.stop(); } catch {}
    activeRecognition = null;
    return;
  }
  const rec = new SR();
  activeRecognition = rec;
  rec.lang = "es-ES";
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onstart = () => {
    showToast("🎙 Escuchando… habla ahora");
  };
  rec.onresult = (e) => {
    const text = e.results?.[0]?.[0]?.transcript?.trim();
    if (text) onText(text);
  };
  rec.onnomatch = () => {
    showToast("No se entendió lo que dijiste");
  };
  rec.onerror = (e) => {
    activeRecognition = null;
    const err = e?.error || "";
    if (targetEl) targetEl.focus();
    if (err === "no-speech") {
      showToast("No se detectó voz");
    } else if (err === "audio-capture") {
      showToast("No se detectó ningún micrófono");
    } else if (err === "network") {
      showToast("El dictado del navegador requiere conexión/HTTPS (usa Win + H en Windows)");
    } else if (err === "not-allowed" || err === "service-not-allowed") {
      const hint = window.location.protocol === "file:"
        ? "Chrome/Edge bloquea el dictado en archivos locales (usa Win + H en Windows)"
        : "Permiso de micrófono denegado (o usa Win + H en Windows)";
      showToast(hint);
    } else {
      showToast(`No se pudo activar el dictado (${err || "error"})`);
    }
  };
  rec.onend = () => {
    if (activeRecognition === rec) activeRecognition = null;
  };
  try {
    rec.start();
  } catch {
    activeRecognition = null;
    if (targetEl) targetEl.focus();
    showToast("No se pudo iniciar el dictado (usa Win + H en Windows)");
  }
}
function startVoiceInput(inputId) {
  const inp = document.getElementById(inputId);
  startSpeechRecognition((text) => {
    if (!inp) return;
    inp.value = inp.value.trim() ? `${inp.value.trim()} ${text}` : text;
    if (typeof renderSuggestions === "function") renderSuggestions();
  }, inp);
}
function startVoiceNote(taskId) {
  const noteEl = document.getElementById("detNote");
  startSpeechRecognition((text) => {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task || !noteEl) return;
    const next = noteEl.value.trim() ? `${noteEl.value.trimEnd()}\n${text}` : text;
    noteEl.value = next;
    task.note = next;
    touchEntity(task);
    saveState();
  }, noteEl);
}

// ---- Paleta de comandos (Ctrl+K) ----
let _cmdPaletteItems = [];
function openCommandPalette() {
  const inp = document.getElementById("cmdPaletteInput");
  if (inp) inp.value = "";
  renderCommandPalette();
  openModal("commandPaletteBackdrop");
  setTimeout(() => inp?.focus(), 0);
}
function renderCommandPalette() {
  const wrap = document.getElementById("cmdPaletteResults");
  if (!wrap) return;
  const q = (document.getElementById("cmdPaletteInput")?.value || "").trim().toLowerCase();
  const items = [
    { icon: "☀", label: "Ir a Mi día", run: () => { currentSource = "myday"; renderAll(); } },
    { icon: "☆", label: "Ir a Importante", run: () => { currentSource = "important"; renderAll(); } },
    { icon: "📅", label: "Ir a Planeado", run: () => { currentSource = "planned"; renderAll(); } },
    { icon: "🏠", label: "Ir a Todas", run: () => { currentSource = "all"; renderAll(); } },
    { icon: "🔄", label: "Sincronizar con Syncthing", run: () => syncSyncthing() },
    { icon: "📊", label: "Ver estadísticas", run: () => openStatsModal() },
    { icon: "📋", label: "Abrir plantillas", run: () => openTemplatesModal() },
    { icon: "🗓", label: "Revisión semanal guiada", run: () => openWeeklyReview() },
    { icon: "⚙", label: "Abrir configuración", run: () => openSettingsModal() },
    { icon: "🌓", label: "Alternar modo claro / oscuro", run: () => changeTheme(document.body.classList.contains("dark") ? "light" : "dark") },
  ];
  activeLists().forEach(l => items.push({ icon: ICON_MAP[l.icon] || "☰", label: `Lista: ${l.name}`, run: () => { currentSource = l.id; renderAll(); } }));
  activeTags().forEach(tg => items.push({ icon: "#", label: `Etiqueta: #${tg.name}`, run: () => { currentSource = `tag_${tg.id}`; renderAll(); } }));
  activeSavedViews().forEach(sv => items.push({ icon: "🔍", label: `Vista: ${sv.name}`, run: () => { currentSource = `view_${sv.id}`; renderAll(); } }));
  activeTasks().filter(t => t.completedAt == null).slice(0, 80).forEach(t => {
    items.push({ icon: "○", label: `Tarea: ${t.title}`, run: () => { selectedTaskId = t.id; currentSource = t.listId; renderAll(); } });
  });
  _cmdPaletteItems = (q ? items.filter(it => it.label.toLowerCase().includes(q)) : items).slice(0, 20);
  wrap.innerHTML = _cmdPaletteItems.length
    ? ""
    : `<p style="font-size:13px;color:var(--muted);margin:4px 0;">Sin resultados.</p>`;
  _cmdPaletteItems.forEach((it) => {
    const row = document.createElement("div");
    row.className = "picker-row";
    row.innerHTML = `<span>${escapeHtml(it.icon)}</span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(it.label)}</span>`;
    row.onclick = () => { closeModal("commandPaletteBackdrop"); it.run(); };
    wrap.appendChild(row);
  });
}
function handleCommandPaletteKey(e) {
  if (e.key === "Enter" && _cmdPaletteItems.length) {
    e.preventDefault();
    closeModal("commandPaletteBackdrop");
    _cmdPaletteItems[0].run();
  }
}

// ---- Sugerencias inteligentes para Mi día ----
function openMyDaySuggestionsModal() {
  renderMyDaySuggestionsModal();
  openModal("myDaySuggestBackdrop");
}
function renderMyDaySuggestionsModal() {
  const wrap = document.getElementById("myDaySuggestList");
  if (!wrap) return;
  const { overdue, dueToday, highPrio } = getMyDaySuggestions();
  wrap.innerHTML = "";
  const addSection = (title, list) => {
    if (!list.length) return;
    const hdr = document.createElement("div");
    hdr.className = "section-hdr";
    hdr.textContent = title;
    wrap.appendChild(hdr);
    list.forEach(tk => {
      const row = document.createElement("div");
      row.className = "picker-row";
      row.innerHTML = `<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(tk.title)}</span>
        <button class="btn primary" style="padding:3px 8px;font-size:12px;">+ Mi día</button>`;
      row.querySelector("button").onclick = (e) => { e.stopPropagation(); addSuggestionToMyDay(tk.id); };
      wrap.appendChild(row);
    });
  };
  addSection("Vencidas", overdue);
  addSection("Vencen hoy", dueToday);
  addSection("Prioridad alta", highPrio);
  if (!overdue.length && !dueToday.length && !highPrio.length) {
    wrap.innerHTML = `<p style="font-size:13px;color:var(--muted);margin:6px 0;">¡Todo al día! No hay tareas sugeridas pendientes.</p>`;
  }
}
function addSuggestionToMyDay(taskId) {
  const tk = state.tasks.find(t => t.id === taskId && !t.deleted);
  if (!tk) return;
  tk.myDay = todayStr();
  touchEntity(tk);
  saveState();
  renderAll();
  renderMyDaySuggestionsModal();
}

// ---- Temporizador Pomodoro / Enfoque ----
function startPomodoroForTask(taskId) {
  if (pomodoroState.timerId) { clearInterval(pomodoroState.timerId); pomodoroState.timerId = null; }
  const secs = 25 * 60;
  pomodoroState = { taskId, mode: "work", secondsLeft: secs, running: true, timerId: null, phaseEndMs: Date.now() + secs * 1000 };
  pomodoroState.timerId = setInterval(_tickPomodoro, 500);
  renderPomodoroBar();
}
function _tickPomodoro() {
  if (!pomodoroState.running) return;
  const left = pomodoroState.phaseEndMs
    ? Math.max(0, Math.ceil((pomodoroState.phaseEndMs - Date.now()) / 1000))
    : Math.max(0, pomodoroState.secondsLeft - 1);
  if (left > 0) {
    if (left !== pomodoroState.secondsLeft) {
      pomodoroState.secondsLeft = left;
      renderPomodoroBar();
    }
    return;
  }
  pomodoroState.secondsLeft = 0;
  playFocusAlarm();
  if (pomodoroState.mode === "work") {
    const tStr = todayStr();
    const prev = state.pomodoroStats?.date === tStr ? (state.pomodoroStats.count || 0) : 0;
    state.pomodoroStats = { date: tStr, count: prev + 1 };
    const tk = state.tasks.find(x => x.id === pomodoroState.taskId && !x.deleted);
    if (tk) {
      tk.timeSpentMinutes = (tk.timeSpentMinutes || 0) + 25;
      touchEntity(tk);
    }
    saveState();
    renderAll();
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("TaskGP — Enfoque completado", { body: "¡Hora de un descanso de 5 minutos!" });
    } else {
      showToast("🍅 Sesión completada — descanso de 5 min");
    }
    pomodoroState.mode = "break";
    pomodoroState.secondsLeft = 5 * 60;
    pomodoroState.phaseEndMs = Date.now() + 5 * 60 * 1000;
  } else {
    showToast("⏱ Fin del descanso — listo para otro bloque");
    if (pomodoroState.timerId) { clearInterval(pomodoroState.timerId); pomodoroState.timerId = null; }
    pomodoroState.mode = "work";
    pomodoroState.secondsLeft = 25 * 60;
    pomodoroState.running = false;
    pomodoroState.phaseEndMs = 0;
  }
  renderPomodoroBar();
}
function togglePomodoroRunning() {
  pomodoroState.running = !pomodoroState.running;
  if (pomodoroState.running) {
    pomodoroState.phaseEndMs = Date.now() + pomodoroState.secondsLeft * 1000;
    if (!pomodoroState.timerId) pomodoroState.timerId = setInterval(_tickPomodoro, 500);
  } else {
    if (pomodoroState.phaseEndMs) {
      pomodoroState.secondsLeft = Math.max(0, Math.ceil((pomodoroState.phaseEndMs - Date.now()) / 1000));
    }
    if (pomodoroState.timerId) { clearInterval(pomodoroState.timerId); pomodoroState.timerId = null; }
  }
  renderPomodoroBar();
}
function switchPomodoroPhase() {
  pomodoroState.mode = pomodoroState.mode === "work" ? "break" : "work";
  pomodoroState.secondsLeft = (pomodoroState.mode === "work" ? 25 : 5) * 60;
  pomodoroState.phaseEndMs = pomodoroState.running ? Date.now() + pomodoroState.secondsLeft * 1000 : 0;
  renderPomodoroBar();
}
function stopPomodoro() {
  if (pomodoroState.timerId) clearInterval(pomodoroState.timerId);
  pomodoroState = { taskId: null, mode: "work", secondsLeft: 25 * 60, running: false, timerId: null, phaseEndMs: 0 };
  renderPomodoroBar();
}
function renderPomodoroBar() {
  const bar = document.getElementById("pomodoroBar");
  if (!bar) return;
  if (!pomodoroState.taskId) { bar.style.display = "none"; return; }
  bar.style.display = "flex";
  const tk = state.tasks.find(t => t.id === pomodoroState.taskId && !t.deleted);
  const mm = String(Math.floor(pomodoroState.secondsLeft / 60)).padStart(2, "0");
  const ss = String(pomodoroState.secondsLeft % 60).padStart(2, "0");
  const todayCnt = state.pomodoroStats?.date === todayStr() ? (state.pomodoroStats.count || 0) : 0;
  const phase = pomodoroState.mode === "work" ? "🍅 Enfoque" : "☕ Descanso";
  document.getElementById("pomodoroLabel").textContent = `${phase}${tk ? ": " + tk.title : ""} (hoy: ${todayCnt})`;
  document.getElementById("pomodoroTime").textContent = `${mm}:${ss}`;
  document.getElementById("pomodoroToggleBtn").textContent = pomodoroState.running ? "⏸" : "▶";
}

// ---- Plantillas reutilizables ----
function saveTaskAsTemplate(taskId) {
  const tk = state.tasks.find(t => t.id === taskId && !t.deleted);
  if (!tk) return;
  const custom = prompt("Nombre de la plantilla:", tk.title);
  if (custom == null) return;
  const tplTitle = custom.trim() || tk.title;
  const t = nowMs();
  if (!Array.isArray(state.templates)) state.templates = [];
  const steps = state.steps.filter(s => !s.deleted && s.taskId === tk.id).sort((a, b) => a.position - b.position).map(s => s.title);
  state.templates.push({
    id: uid(),
    title: tplTitle,
    note: tk.note || "",
    important: !!tk.important,
    priority: tk.priority ?? 0,
    repeatRule: tk.repeatRule ?? null,
    repeatFromCompletion: !!tk.repeatFromCompletion,
    steps,
    updatedAt: t,
    hlc: hlcTick(),
    deleted: false,
  });
  saveState();
  showToast(`Plantilla «${tplTitle}» guardada`);
}
function renameTemplate(templateId) {
  const tp = (state.templates || []).find(x => x.id === templateId && !x.deleted);
  if (!tp) return;
  const next = prompt("Nuevo nombre de la plantilla:", tp.title);
  if (next == null || !next.trim()) return;
  tp.title = next.trim();
  touchEntity(tp);
  saveState();
  openTemplatesModal();
}
let _tplTargetTaskId = null;
let _tplTargetListId = null;
function openTemplatesForTask(taskId) {
  _tplTargetTaskId = taskId;
  _tplTargetListId = null;
  openTemplatesModal();
}
function openTemplatesForCurrentList() {
  const lst = activeLists().find(l => l.id === currentSource);
  if (!lst) return;
  _tplTargetListId = lst.id;
  _tplTargetTaskId = null;
  openTemplatesModal();
}
function openTemplatesModal(resetTargets = false) {
  if (resetTargets) { _tplTargetTaskId = null; _tplTargetListId = null; }
  const ltWrap = document.getElementById("listTemplatesList");
  if (ltWrap) {
    ltWrap.innerHTML = "";
    const ltList = activeListTemplates();
    if (!ltList.length) {
      ltWrap.innerHTML = `<p style="font-size:13px;color:var(--muted);margin:4px 0;">No hay plantillas de listas. Edita una lista (✎) y pulsa «📋 Plantilla».</p>`;
    } else {
      ltList.forEach(lt => {
        const row = document.createElement("div");
        row.className = "picker-row";
        const cntTxt = lt.tasks?.length ? ` (${lt.tasks.length} tareas)` : "";
        const actionLabel = _tplTargetListId ? "Cargar" : "Crear";
        row.innerHTML = `<span style="color:${androidIntToHex(lt.color ?? -14326577)};">${ICON_MAP[lt.icon] || "☰"}</span>
          <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(lt.name)}${escapeHtml(cntTxt)}</span>
          <button class="btn primary" style="padding:3px 8px;font-size:12px;">${actionLabel}</button>
          <button class="btn" style="padding:3px 8px;font-size:12px;" title="Renombrar plantilla">✎</button>
          <button class="btn" style="padding:3px 8px;font-size:12px;" title="Eliminar plantilla">✕</button>`;
        const [useBtn, renBtn, delBtn] = row.querySelectorAll("button");
        useBtn.onclick = () => {
          if (_tplTargetListId) {
            applyListTemplateToList(_tplTargetListId, lt.id);
            _tplTargetListId = null;
            closeModal("templatesModalBackdrop");
          } else {
            _tplTargetListId = null;
            closeModal("templatesModalBackdrop");
            openListModal(null, lt.id);
          }
        };
        renBtn.onclick = () => renameListTemplate(lt.id);
        delBtn.onclick = () => { deleteListTemplate(lt.id); openTemplatesModal(); };
        ltWrap.appendChild(row);
      });
    }
  }
  const wrap = document.getElementById("templatesList");
  if (!wrap) return;
  wrap.innerHTML = "";
  const list = activeTemplates();
  if (!list.length) {
    wrap.innerHTML = `<p style="font-size:13px;color:var(--muted);margin:4px 0;">No hay plantillas. Abre una tarea y pulsa «📋 Plantilla» para guardarla.</p>`;
  } else {
    list.forEach(tp => {
      const row = document.createElement("div");
      row.className = "picker-row";
      const stepsTxt = tp.steps?.length ? ` (${tp.steps.length} pasos)` : "";
      const actionLabel = _tplTargetTaskId ? "Cargar" : "Usar";
      row.innerHTML = `<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(tp.title)}${escapeHtml(stepsTxt)}</span>
        <button class="btn primary" style="padding:3px 8px;font-size:12px;">${actionLabel}</button>
        <button class="btn" style="padding:3px 8px;font-size:12px;" title="Renombrar plantilla">✎</button>
        <button class="btn" style="padding:3px 8px;font-size:12px;" title="Eliminar plantilla">✕</button>`;
      const [useBtn, renBtn, delBtn] = row.querySelectorAll("button");
      useBtn.onclick = () => {
        if (_tplTargetTaskId) applyTaskTemplateToTask(_tplTargetTaskId, tp.id);
        else instantiateTemplate(tp.id);
        _tplTargetTaskId = null;
        closeModal("templatesModalBackdrop");
      };
      renBtn.onclick = () => renameTemplate(tp.id);
      delBtn.onclick = () => { deleteTemplate(tp.id); openTemplatesModal(); };
      wrap.appendChild(row);
    });
  }
  openModal("templatesModalBackdrop");
}
function instantiateTemplate(templateId) {
  const tp = (state.templates || []).find(x => x.id === templateId && !x.deleted);
  if (!tp) return;
  const t = nowMs();
  const listId = ["myday", "important", "planned", "all"].includes(currentSource) || currentSource.startsWith("tag_") || currentSource.startsWith("view_")
    ? ensureDefaultList()
    : currentSource;
  const taskId = uid();
  state.tasks.push({
    id: taskId,
    listId,
    title: tp.title,
    note: tp.note || "",
    dueDate: currentSource === "planned" ? dateToEpochDay(new Date()) : null,
    reminderAt: null,
    important: !!tp.important || currentSource === "important",
    priority: tp.priority ?? 0,
    estimatedMinutes: tp.estimatedMinutes ?? null,
    timeSpentMinutes: 0,
    myDay: currentSource === "myday" ? todayStr() : null,
    repeatRule: tp.repeatRule ?? null,
    repeatFromCompletion: !!tp.repeatFromCompletion,
    repeatSourceId: null,
    completedAt: null,
    position: t,
    updatedAt: t,
    hlc: hlcTick(),
    deleted: false,
  });
  (tp.steps || []).forEach((stTitle, idx) => {
    state.steps.push({ id: uid(), taskId, title: stTitle, done: false, position: t + idx, updatedAt: t, hlc: hlcTick(), deleted: false });
  });
  selectedTaskId = taskId;
  saveState();
  renderAll();
  showToast(`Tarea creada desde plantilla «${tp.title}»`);
}
function deleteTemplate(templateId) {
  const tp = (state.templates || []).find(x => x.id === templateId && !x.deleted);
  if (!tp) return;
  tp.deleted = true;
  touchEntity(tp);
  saveState();
}

// ---- Plantillas de listas ----
function saveEditingListAsTemplate() {
  if (!editingListId) return;
  const lst = state.lists.find(l => l.id === editingListId && !l.deleted);
  if (!lst) return;
  const custom = prompt("Nombre de la plantilla de lista:", lst.name);
  if (custom == null) return;
  const tplName = custom.trim() || lst.name;
  const t = nowMs();
  if (!Array.isArray(state.listTemplates)) state.listTemplates = [];
  const openTasks = state.tasks.filter(tk => !tk.deleted && tk.listId === lst.id && tk.completedAt == null)
    .sort((a, b) => (a.position || 0) - (b.position || 0));
  const tasks = openTasks.map(tk => ({
    title: tk.title,
    note: tk.note || "",
    important: !!tk.important,
    priority: tk.priority ?? 0,
    repeatRule: tk.repeatRule ?? null,
    repeatFromCompletion: !!tk.repeatFromCompletion,
    steps: state.steps.filter(s => !s.deleted && s.taskId === tk.id).sort((a, b) => (a.position || 0) - (b.position || 0)).map(s => s.title),
  }));
  state.listTemplates.push({
    id: uid(),
    name: tplName,
    color: lst.color ?? hexToAndroidInt("#265396"),
    icon: lst.icon || "list",
    tasks,
    updatedAt: t,
    hlc: hlcTick(),
    deleted: false,
  });
  saveState();
  closeModal("listModalBackdrop");
  showToast(`Plantilla de lista «${tplName}» guardada (${tasks.length} tareas)`);
}
function renameListTemplate(templateId) {
  const lt = (state.listTemplates || []).find(x => x.id === templateId && !x.deleted);
  if (!lt) return;
  const next = prompt("Nuevo nombre de la plantilla:", lt.name);
  if (next == null || !next.trim()) return;
  lt.name = next.trim();
  touchEntity(lt);
  saveState();
  openTemplatesModal();
}
function instantiateListTemplate(templateId, customName = null, customColor = null, customIcon = null, customGroupId = null) {
  const lt = (state.listTemplates || []).find(x => x.id === templateId && !x.deleted);
  if (!lt) return;
  const t = nowMs();
  const listId = uid();
  const listName = (customName && customName.trim()) ? customName.trim() : lt.name;
  state.lists.push({
    id: listId,
    name: listName,
    color: customColor ?? lt.color ?? hexToAndroidInt("#265396"),
    icon: customIcon || lt.icon || "list",
    groupId: customGroupId || null,
    position: t,
    updatedAt: t,
    hlc: hlcTick(),
    deleted: false,
  });
  (lt.tasks || []).forEach((tk, idx) => {
    const taskId = uid();
    state.tasks.push({
      id: taskId,
      listId,
      title: tk.title,
      note: tk.note || "",
      dueDate: null,
      reminderAt: null,
      important: !!tk.important,
      priority: tk.priority ?? 0,
      estimatedMinutes: tk.estimatedMinutes ?? null,
      timeSpentMinutes: 0,
      myDay: null,
      repeatRule: tk.repeatRule ?? null,
      repeatFromCompletion: !!tk.repeatFromCompletion,
      repeatSourceId: null,
      completedAt: null,
      position: t + idx,
      updatedAt: t,
      hlc: hlcTick(),
      deleted: false,
    });
    (tk.steps || []).forEach((stTitle, sIdx) => {
      state.steps.push({ id: uid(), taskId, title: stTitle, done: false, position: t + sIdx, updatedAt: t, hlc: hlcTick(), deleted: false });
    });
  });
  currentSource = listId;
  saveState();
  renderAll();
  showToast(`Lista «${listName}» creada desde plantilla`);
}
function applyTaskTemplateToTask(taskId, templateId) {
  const tp = (state.templates || []).find(x => x.id === templateId && !x.deleted);
  const tk = state.tasks.find(t => t.id === taskId && !t.deleted);
  if (!tp || !tk) return;
  const t = nowMs();
  tk.note = tp.note || "";
  tk.important = !!tp.important;
  tk.priority = tp.priority ?? 0;
  tk.repeatRule = tp.repeatRule ?? null;
  tk.repeatFromCompletion = !!tp.repeatFromCompletion;
  touchEntity(tk, t);
  state.steps.filter(s => !s.deleted && s.taskId === tk.id).forEach(s => { s.deleted = true; touchEntity(s, t); });
  (tp.steps || []).forEach((stTitle, idx) => {
    state.steps.push({ id: uid(), taskId: tk.id, title: stTitle, done: false, position: t + idx, updatedAt: t, hlc: hlcTick(), deleted: false });
  });
  saveState();
  renderAll();
}
function applyListTemplateToList(listId, templateId) {
  const lt = (state.listTemplates || []).find(x => x.id === templateId && !x.deleted);
  const lst = state.lists.find(l => l.id === listId && !l.deleted);
  if (!lt || !lst) return;
  const t = nowMs();
  lst.color = lt.color ?? hexToAndroidInt("#265396");
  lst.icon = lt.icon || "list";
  touchEntity(lst, t);
  state.tasks.filter(tk => !tk.deleted && tk.listId === lst.id).forEach(tk => {
    tk.deleted = true; touchEntity(tk, t);
    state.steps.filter(s => !s.deleted && s.taskId === tk.id).forEach(s => { s.deleted = true; touchEntity(s, t); });
    state.attachments.filter(a => !a.deleted && a.taskId === tk.id).forEach(a => { a.deleted = true; touchEntity(a, t); });
  });
  (lt.tasks || []).forEach((tk, idx) => {
    const taskId = uid();
    state.tasks.push({
      id: taskId,
      listId: lst.id,
      title: tk.title,
      note: tk.note || "",
      dueDate: null,
      reminderAt: null,
      important: !!tk.important,
      priority: tk.priority ?? 0,
      estimatedMinutes: tk.estimatedMinutes ?? null,
      timeSpentMinutes: 0,
      myDay: null,
      repeatRule: tk.repeatRule ?? null,
      repeatFromCompletion: !!tk.repeatFromCompletion,
      repeatSourceId: null,
      completedAt: null,
      position: t + idx,
      updatedAt: t,
      hlc: hlcTick(),
      deleted: false,
    });
    (tk.steps || []).forEach((stTitle, sIdx) => {
      state.steps.push({ id: uid(), taskId, title: stTitle, done: false, position: t + sIdx, updatedAt: t, hlc: hlcTick(), deleted: false });
    });
  });
  saveState();
  renderAll();
}
function deleteListTemplate(templateId) {
  const lt = (state.listTemplates || []).find(x => x.id === templateId && !x.deleted);
  if (!lt) return;
  lt.deleted = true;
  touchEntity(lt);
  saveState();
}

function openWeeklyReview() {
  let step = 0;
  const LAST_KEY = "taskgp_last_weekly_review";
  const bodyEl = document.getElementById("weeklyReviewBody");
  const progEl = document.getElementById("weeklyReviewProgress");
  const headerEl = document.getElementById("weeklyReviewStepHeader");
  const footerEl = document.getElementById("weeklyReviewFooter");
  const badgeEl = document.getElementById("weeklyReviewLastBadge");
  if (!bodyEl || !progEl || !headerEl || !footerEl) return;

  const stepTitles = [
    "1. Vaciar bandeja de entrada y revisar vencidas",
    "2. Próxima semana (+7 días) y listas sin acción",
    "3. Revisar «Algún día» y tareas sin fecha",
    "4. Resumen de la semana y cierre",
  ];

  const makeChip = (label, onClick, isPrimary = false) => {
    const b = document.createElement("button");
    b.className = isPrimary ? "btn primary" : "chip";
    b.textContent = label;
    b.onclick = onClick;
    return b;
  };

  const renderTaskReviewRow = (task, lists, opts = {}) => {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg);";
    const top = document.createElement("div");
    top.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";
    const lst = lists.find(l => l.id === task.listId);
    const dueTxt = task.dueDate != null ? ` · 📅 ${epochDayToStr(task.dueDate)}` : "";
    const titleSpan = document.createElement("span");
    titleSpan.style.cssText = "font-size:13px;font-weight:500;flex:1;";
    titleSpan.textContent = task.title;
    const metaSpan = document.createElement("span");
    metaSpan.style.cssText = "font-size:11px;color:var(--muted);";
    metaSpan.textContent = `${lst ? lst.name : "Lista"}${dueTxt}`;
    top.appendChild(titleSpan);
    top.appendChild(metaSpan);
    row.appendChild(top);

    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
    actions.appendChild(makeChip("✓ Completar", () => {
      toggleTaskDone(task.id);
      renderStep();
    }));
    if (task.myDay !== todayStr()) {
      actions.appendChild(makeChip("☀ Mi día", () => {
        task.myDay = todayStr();
        touchEntity(task); saveState(); renderAll(); renderStep();
      }));
    }
    actions.appendChild(makeChip("Hoy", () => {
      setDueOffset(task.id, 0);
      renderStep();
    }));
    actions.appendChild(makeChip("+7d", () => {
      setDueOffset(task.id, 7);
      renderStep();
    }));
    if (opts.showMove !== false) {
      const sel = document.createElement("select");
      sel.style.cssText = "padding:3px 6px;font-size:11px;border-radius:6px;border:1px solid var(--border);background:var(--card);color:var(--text);";
      lists.forEach(l => {
        const opt = document.createElement("option");
        opt.value = l.id;
        opt.textContent = `📁 ${l.name}`;
        if (l.id === task.listId) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.onchange = () => {
        if (sel.value !== task.listId) {
          task.listId = sel.value;
          touchEntity(task); saveState(); renderAll(); renderStep();
        }
      };
      actions.appendChild(sel);
    }
    actions.appendChild(makeChip("Abrir", () => {
      selectedTaskId = task.id;
      currentSource = task.listId;
      closeModal("weeklyReviewModal");
      renderAll();
    }));
    actions.appendChild(makeChip("✕", () => {
      deleteTaskWithUndo(task.id);
      renderStep();
    }));
    row.appendChild(actions);
    return row;
  };

  const renderStep = () => {
    const lists = activeLists();
    const tasks = activeTasks();
    const openTasks = tasks.filter(t => t.completedAt == null);
    const tStr = todayStr();
    const todayEpoch = strToEpochDay(tStr);
    const lastRev = state.lastWeeklyReview || localStorage.getItem(LAST_KEY);
    if (lastRev && !state.lastWeeklyReview) state.lastWeeklyReview = lastRev;
    if (badgeEl) badgeEl.textContent = lastRev ? `Última: ${lastRev}` : "Primera revisión";

    progEl.innerHTML = stepTitles.map((_, i) =>
      `<div style="flex:1;height:4px;border-radius:2px;background:${i <= step ? "var(--primary)" : "var(--border)"};"></div>`
    ).join("");
    headerEl.textContent = stepTitles[step];
    bodyEl.innerHTML = "";

    if (step === 0) {
      const inboxList = lists.find(l => l.name.trim().toLowerCase() === "tareas") || lists.find(l => l.id === "default_list");
      const inboxTasks = inboxList ? openTasks.filter(t => t.listId === inboxList.id) : [];
      const overdueTasks = openTasks.filter(t => t.dueDate != null && t.dueDate < todayEpoch && (!inboxList || t.listId !== inboxList.id));
      const combined = [...overdueTasks, ...inboxTasks];

      const desc = document.createElement("p");
      desc.style.cssText = "font-size:12px;color:var(--muted);margin:0;";
      desc.textContent = `Tienes ${overdueTasks.length} vencida(s) y ${inboxTasks.length} en la bandeja de entrada (${inboxList ? inboxList.name : "Tareas"}). Procesa, mueve o reprograma lo pendiente.`;
      bodyEl.appendChild(desc);

      if (!combined.length) {
        const ok = document.createElement("div");
        ok.style.cssText = "padding:16px;text-align:center;color:var(--muted);font-size:13px;";
        ok.textContent = "✨ Bandeja vacía y sin tareas vencidas.";
        bodyEl.appendChild(ok);
      } else {
        combined.forEach(t => bodyEl.appendChild(renderTaskReviewRow(t, lists)));
      }
    } else if (step === 1) {
      const nextWeek = openTasks
        .filter(t => t.dueDate != null && t.dueDate >= todayEpoch && t.dueDate <= todayEpoch + 7)
        .sort((a, b) => a.dueDate - b.dueDate);
      const emptyLists = lists.filter(l => {
        const n = l.name.trim().toLowerCase();
        if (n === "referencia" || n === "checklist") return false;
        return openTasks.every(t => t.listId !== l.id);
      });

      const sub1 = document.createElement("span");
      sub1.className = "field-label";
      sub1.textContent = `Próximos 7 días (${nextWeek.length})`;
      bodyEl.appendChild(sub1);
      if (!nextWeek.length) {
        const p = document.createElement("p");
        p.style.cssText = "font-size:12px;color:var(--muted);margin:0 0 6px;";
        p.textContent = "Sin tareas programadas para los próximos 7 días.";
        bodyEl.appendChild(p);
      } else {
        nextWeek.forEach(t => bodyEl.appendChild(renderTaskReviewRow(t, lists)));
      }

      const sub2 = document.createElement("span");
      sub2.className = "field-label";
      sub2.style.marginTop = "8px";
      sub2.textContent = `Listas sin tareas pendientes (${emptyLists.length})`;
      bodyEl.appendChild(sub2);
      if (!emptyLists.length) {
        const p = document.createElement("p");
        p.style.cssText = "font-size:12px;color:var(--muted);margin:0;";
        p.textContent = "Todas tus listas activas tienen al menos una tarea pendiente.";
        bodyEl.appendChild(p);
      } else {
        emptyLists.forEach(l => {
          const row = document.createElement("div");
          row.style.cssText = "display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border:1px solid var(--border);border-radius:8px;";
          row.innerHTML = `<span style="font-size:13px;">${ICON_MAP[l.icon] || "☰"} ${escapeHtml(l.name)}</span>`;
          row.appendChild(makeChip("Ir a lista", () => {
            currentSource = l.id;
            closeModal("weeklyReviewModal");
            renderAll();
          }));
          bodyEl.appendChild(row);
        });
      }
    } else if (step === 2) {
      const somedayLists = lists.filter(l => {
        const n = l.name.trim().toLowerCase();
        return n.includes("algún día") || n.includes("algun dia") || n.includes("someday");
      });
      const somedayIds = new Set(somedayLists.map(l => l.id));
      const candidates = somedayIds.size
        ? openTasks.filter(t => somedayIds.has(t.listId))
        : openTasks.filter(t => t.dueDate == null && t.myDay !== tStr).slice(0, 30);

      const desc = document.createElement("p");
      desc.style.cssText = "font-size:12px;color:var(--muted);margin:0;";
      desc.textContent = somedayIds.size
        ? `Tareas en «${somedayLists.map(l => l.name).join(", ")}» (${candidates.length}). Activa las que quieras abordar esta semana o descarta las que ya no apliquen.`
        : `Tareas sin fecha ni asignadas a Mi día (${candidates.length}).`;
      bodyEl.appendChild(desc);

      if (!candidates.length) {
        const ok = document.createElement("div");
        ok.style.cssText = "padding:16px;text-align:center;color:var(--muted);font-size:13px;";
        ok.textContent = "No hay tareas pendientes en esta sección.";
        bodyEl.appendChild(ok);
      } else {
        candidates.forEach(t => bodyEl.appendChild(renderTaskReviewRow(t, lists)));
      }
    } else {
      const weekAgoMs = Date.now() - 7 * 86400000;
      const doneWeek = tasks.filter(t => t.completedAt != null && t.completedAt >= weekAgoMs);
      const minsWeek = tasks
        .filter(t => (t.completedAt != null && t.completedAt >= weekAgoMs) || (t.completedAt == null && t.updatedAt >= weekAgoMs))
        .reduce((acc, t) => acc + (t.timeSpentMinutes || 0), 0);
      const overdueLeft = openTasks.filter(t => t.dueDate != null && t.dueDate < todayEpoch).length;

      bodyEl.innerHTML = `
        <div class="stat-grid">
          <div class="stat-card"><div class="stat-num">${doneWeek.length}</div><div class="stat-lbl">Completadas (7 días)</div></div>
          <div class="stat-card"><div class="stat-num">${minsWeek}m</div><div class="stat-lbl">Tiempo dedicado (7 días)</div></div>
          <div class="stat-card"><div class="stat-num">${openTasks.length}</div><div class="stat-lbl">Pendientes totales</div></div>
          <div class="stat-card"><div class="stat-num">${overdueLeft}</div><div class="stat-lbl">Vencidas restantes</div></div>
        </div>
        <p style="font-size:13px;color:var(--muted);margin:8px 0 0;">
          Pulsa <b>Finalizar revisión</b> para registrar que has completado la revisión semanal de hoy.
        </p>
      `;
    }

    footerEl.innerHTML = "";
    const closeBtn = makeChip("Cerrar", () => closeModal("weeklyReviewModal"));
    footerEl.appendChild(closeBtn);
    if (step > 0) {
      footerEl.appendChild(makeChip("← Anterior", () => { step--; renderStep(); }));
    }
    if (step < stepTitles.length - 1) {
      footerEl.appendChild(makeChip("Siguiente →", () => { step++; renderStep(); }, true));
    } else {
      footerEl.appendChild(makeChip("✓ Finalizar revisión", () => {
        const doneDate = todayStr();
        state.lastWeeklyReview = doneDate;
        localStorage.setItem(LAST_KEY, doneDate);
        saveState();
        closeModal("weeklyReviewModal");
        showToast("¡Revisión semanal completada!");
      }, true));
    }
  };

  renderStep();
  openModal("weeklyReviewModal");
}
