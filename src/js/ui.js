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

function openListModal(lst = null) {
  editingListId = lst ? lst.id : null;
  document.getElementById("listModalTitle").textContent = lst ? "Editar lista" : "Nueva lista";
  document.getElementById("listNameInput").value = lst ? lst.name : "";
  document.getElementById("deleteListBtn").style.display = lst ? "inline-block" : "none";
  modalColor = lst ? androidIntToHex(lst.color) : PRESET_COLORS[0];
  modalIcon = lst ? (lst.icon || "list") : "list";
  const groups = activeListGroups();
  const groupWrap = document.getElementById("listGroupWrap");
  const groupSel = document.getElementById("listGroupSelect");
  if (groupWrap && groupSel) {
    groupWrap.style.display = groups.length > 0 ? "block" : "none";
    groupSel.innerHTML = `<option value="">Sin grupo</option>` + groups.map(g => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join("");
    groupSel.value = (lst && lst.groupId && groups.some(g => g.id === lst.groupId)) ? lst.groupId : "";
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
  addTaskToNamedList(title, "Tareas");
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
