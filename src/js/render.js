function renderAll() {
  applyTheme();
  document.body.classList.toggle("compact", !!state.compactMode);
  document.getElementById("todayLabel").textContent = new Date().toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" });
  const sugBtn = document.getElementById("myDaySuggestBtn");
  if (sugBtn) sugBtn.style.display = (currentSource === "myday" && !document.getElementById("searchInput").value.trim()) ? "inline-block" : "none";
  const loadListTplBtn = document.getElementById("loadListTplBtn");
  if (loadListTplBtn) {
    const isList = activeLists().some(l => l.id === currentSource) && !document.getElementById("searchInput").value.trim();
    loadListTplBtn.style.display = isList ? "inline-block" : "none";
  }
  renderSidebar();
  renderQuickFilterBar();
  renderTasks();
  renderDetail();
  if (typeof renderSyncStatusBadge === "function") renderSyncStatusBadge();
}

function renderSidebar() {
  const search = document.getElementById("searchInput").value;
  const al = activeLists();
  const inboxList = al.find(l => (l.name || "").trim().toLowerCase() === "tareas") || null;
  const smartDefs = [
    ["myday", "☀", "Mi día"],
    ["important", "☆", "Importante"],
    ["planned", "📅", "Planeado"],
    ["all", "🏠", "Todas"]
  ];
  const smartNav = document.getElementById("smartNav");
  smartNav.innerHTML = "";
  smartDefs.forEach(([key, ico, name]) => {
    if (key === "all") {
      const inboxCnt = inboxList
        ? activeTasks().filter(t => t.listId === inboxList.id && t.completedAt == null).length
        : 0;
      const inboxDiv = document.createElement("div");
      inboxDiv.className = "nav-item" + (inboxList && currentSource === inboxList.id && !search ? " active" : "");
      inboxDiv.innerHTML = `<span>📥</span><span>${escapeHtml(inboxList ? inboxList.name : "Tareas")}</span><span class="count">${inboxCnt}</span>`;
      inboxDiv.onclick = () => {
        const lid = inboxList ? inboxList.id : ensureNamedList("Tareas");
        document.getElementById("searchInput").value = "";
        currentSource = lid;
        renderAll();
      };
      smartNav.appendChild(inboxDiv);
    }
    const cnt = filterTasksForSource(key, "").filter(t => t.completedAt == null).length;
    const div = document.createElement("div");
    div.className = "nav-item" + (currentSource === key && !search ? " active" : "");
    div.innerHTML = `<span>${ico}</span><span>${name}</span><span class="count">${cnt}</span>`;
    div.onclick = () => { document.getElementById("searchInput").value = ""; currentSource = key; renderAll(); };
    if (key === "myday" || key === "important") {
      div.ondragover = (e) => { if (dragTaskId) { e.preventDefault(); div.classList.add("drop-target"); } };
      div.ondragleave = () => div.classList.remove("drop-target");
      div.ondrop = (e) => {
        div.classList.remove("drop-target");
        if (!dragTaskId) return;
        e.preventDefault();
        const tk = state.tasks.find(t => t.id === dragTaskId && !t.deleted);
        dragTaskId = null;
        if (!tk) return;
        if (key === "myday") tk.myDay = todayStr(); else tk.important = true;
        touchEntity(tk); saveState(); renderAll();
        showToast(key === "myday" ? "Añadida a Mi día" : "Marcada como importante");
      };
    }
    smartNav.appendChild(div);
  });

  const listsNav = document.getElementById("listsNav");
  listsNav.innerHTML = "";
  const visibleLists = inboxList ? al.filter(l => l.id !== inboxList.id) : al;
  const groups = activeListGroups();
  const activeGroupIds = new Set(groups.map(g => g.id));

  const appendListRow = (lst, grouped) => {
    const cnt = activeTasks().filter(t => t.listId === lst.id && t.completedAt == null).length;
    const div = document.createElement("div");
    div.className = "nav-item" + (grouped ? " grouped-list" : "") + (currentSource === lst.id && !search ? " active" : "");
    if (!grouped) {
      div.draggable = true;
      div.ondragstart = () => { dragListId = lst.id; dragGroupId = null; dragTaskId = null; };
    }
    div.ondragover = (e) => {
      if (dragTaskId || (!grouped && dragListId)) {
        e.preventDefault();
        if (dragTaskId) div.classList.add("drop-target");
      }
    };
    div.ondragleave = () => div.classList.remove("drop-target");
    div.ondrop = (e) => {
      div.classList.remove("drop-target");
      if (dragTaskId) {
        e.preventDefault();
        const tk = state.tasks.find(t => t.id === dragTaskId && !t.deleted);
        dragTaskId = null;
        if (!tk || tk.listId === lst.id) return;
        tk.listId = lst.id;
        touchEntity(tk); saveState(); renderAll();
        showToast(`Movida a «${lst.name}»`);
        return;
      }
      if (grouped || !dragListId || dragListId === lst.id) return;
      e.preventDefault();
      const fromIdx = al.findIndex(x => x.id === dragListId);
      const toIdx = al.findIndex(x => x.id === lst.id);
      if (fromIdx < 0 || toIdx < 0) return;
      const moved = al.splice(fromIdx, 1)[0];
      al.splice(toIdx, 0, moved);
      moved.position = al.length <= 1 ? moved.position
        : toIdx === 0 ? al[1].position - 1000
        : toIdx === al.length - 1 ? al[toIdx - 1].position + 1000
        : (al[toIdx - 1].position + al[toIdx + 1].position) / 2;
      touchEntity(moved);
      saveState();
      renderSidebar();
    };
    const ico = ICON_MAP[lst.icon] || "☰";
    div.innerHTML = `<span style="color:${androidIntToHex(lst.color)};font-size:15px;">${ico}</span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(lst.name)}</span>
      <span class="count">${cnt > 0 ? cnt : ""}</span>
      <button class="edit-btn" title="Editar lista">✎</button>`;
    div.querySelector(".edit-btn").onclick = (e) => { e.stopPropagation(); openListModal(lst); };
    div.onclick = () => {
      document.getElementById("searchInput").value = "";
      currentSource = lst.id;
      selectedGroupId = (lst.groupId && activeGroupIds.has(lst.groupId)) ? lst.groupId : null;
      renderAll();
    };
    listsNav.appendChild(div);
  };

  groups.forEach(grp => {
    const expanded = expandedGroupIds.has(grp.id);
    const groupLists = visibleLists.filter(l => l.groupId === grp.id);
    const gDiv = document.createElement("div");
    gDiv.className = "nav-item group-row";
    gDiv.draggable = true;
    gDiv.ondragstart = () => { dragGroupId = grp.id; dragListId = null; };
    gDiv.ondragover = (e) => e.preventDefault();
    gDiv.ondrop = (e) => {
      e.preventDefault();
      if (!dragGroupId || dragGroupId === grp.id) return;
      const fromIdx = groups.findIndex(x => x.id === dragGroupId);
      const toIdx = groups.findIndex(x => x.id === grp.id);
      if (fromIdx < 0 || toIdx < 0) return;
      const moved = groups.splice(fromIdx, 1)[0];
      groups.splice(toIdx, 0, moved);
      moved.position = groups.length <= 1 ? moved.position
        : toIdx === 0 ? groups[1].position - 1000
        : toIdx === groups.length - 1 ? groups[toIdx - 1].position + 1000
        : (groups[toIdx - 1].position + groups[toIdx + 1].position) / 2;
      touchEntity(moved);
      dragGroupId = null;
      saveState();
      renderSidebar();
    };
    const gIco = (!grp.icon || grp.icon === "folder") ? (expanded ? "📂" : "📁") : (ICON_MAP[grp.icon] || "📁");
    gDiv.innerHTML = `<span style="color:${androidIntToHex(grp.color ?? -14326577)};font-size:15px;">${gIco}</span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(grp.name)}</span>
      <span class="count">${groupLists.length > 0 ? groupLists.length : ""}</span>
      <span style="font-size:11px;color:var(--muted);">${expanded ? "▾" : "▸"}</span>
      <button class="edit-btn" title="Editar grupo">✎</button>`;
    gDiv.querySelector(".edit-btn").onclick = (e) => { e.stopPropagation(); openGroupModal(grp); };
    gDiv.onclick = () => {
      if (expandedGroupIds.has(grp.id)) {
        expandedGroupIds.delete(grp.id);
        if (selectedGroupId === grp.id) selectedGroupId = null;
      } else {
        expandedGroupIds.add(grp.id);
        selectedGroupId = grp.id;
      }
      saveExpandedGroupIds();
      renderSidebar();
    };
    listsNav.appendChild(gDiv);
    if (expanded) groupLists.forEach(lst => appendListRow(lst, true));
  });

  visibleLists.filter(l => !l.groupId || !activeGroupIds.has(l.groupId)).forEach(lst => appendListRow(lst, false));
}

function renderTasks() {
  const search = document.getElementById("searchInput").value.trim();
  const listsMap = Object.fromEntries(activeLists().map(l => [l.id, l]));
  const tagsMap = Object.fromEntries(activeTags().map(tg => [tg.id, tg]));
  const viewsMap = Object.fromEntries(activeSavedViews().map(sv => [sv.id, sv]));
  const titles = { myday: "Mi día", important: "Importante", planned: "Planeado", all: "Todas" };
  const h = document.getElementById("mainTitle");
  if (search) {
    h.textContent = `Buscar: ${search}`;
    h.style.color = "var(--primary)";
  } else if (titles[currentSource]) {
    h.textContent = titles[currentSource];
    h.style.color = "var(--primary)";
  } else if (currentSource.startsWith("tag_") && tagsMap[currentSource.slice(4)]) {
    const tg = tagsMap[currentSource.slice(4)];
    h.textContent = `#${tg.name}`;
    h.style.color = androidIntToHex(tg.color);
  } else if (currentSource.startsWith("view_") && viewsMap[currentSource.slice(5)]) {
    const sv = viewsMap[currentSource.slice(5)];
    h.textContent = sv.name;
    h.style.color = "var(--primary)";
  } else if (listsMap[currentSource]) {
    const lst = listsMap[currentSource];
    h.innerHTML = `<span>${ICON_MAP[lst.icon] || "☰"}</span><span>${escapeHtml(lst.name)}</span>`;
    h.style.color = androidIntToHex(lst.color);
  }

  let items = applyQuickFilters(filterTasksForSource(currentSource, search));
  visibleTaskIds = items.map(t => t.id);
  for (const id of [...selectedTaskIds]) if (!visibleTaskIds.includes(id)) selectedTaskIds.delete(id);
  let pending = items.filter(t => t.completedAt == null);
  let completed = items.filter(t => t.completedAt != null);

  const sortSelectEl = document.getElementById("sortSelect");
  const savedSort = getSortOrderForSource(currentSource);
  if (sortSelectEl.value !== savedSort) sortSelectEl.value = savedSort;
  const sort = sortSelectEl.value;
  if (sort === "manual") pending.sort((a, b) => a.position - b.position);
  else if (sort === "due") pending.sort((a, b) => (a.dueDate ?? 9e9) - (b.dueDate ?? 9e9) || a.position - b.position);
  else if (sort === "priority") pending.sort((a, b) => (b.priority || 0) - (a.priority || 0) || a.position - b.position);
  else if (sort === "important") pending.sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || a.position - b.position);
  else if (sort === "alpha") pending.sort((a, b) => a.title.localeCompare(b.title));

  const container = document.getElementById("taskList");
  container.innerHTML = "";
  const tEpoch = dateToEpochDay(new Date());
  const tStr = todayStr();

  if (currentSource !== overduePromptSource) {
    overduePromptSource = currentSource;
    handledOverdueIds = new Set();
  }
  const activeLstForOverdue = !search ? listsMap[currentSource] : null;
  if (activeLstForOverdue && activeLstForOverdue.name === "Google Calendar" && activeOverdueTaskId == null) {
    const overdueItem = pending
      .filter(t => t.dueDate != null && t.dueDate < tEpoch && !handledOverdueIds.has(t.id))
      .sort((a, b) => a.dueDate - b.dueDate)[0];
    if (overdueItem && typeof openOverdueCalendarModal === "function") {
      openOverdueCalendarModal(overdueItem);
    }
  }

  const makeCard = (task) => {
    const done = task.completedAt != null;
    const card = document.createElement("div");
    card.className = "task-card" + (done ? " done" : "") + (task.id === selectedTaskId && !selectionMode ? " selected" : "") + (selectionMode && selectedTaskIds.has(task.id) ? " selected" : "");
    if (!selectionMode && !done) {
      card.draggable = true;
      card.ondragstart = () => { dragTaskId = task.id; dragListId = null; dragGroupId = null; };
      card.ondragover = (e) => { if (sort === "manual" && currentSource !== "planned" && mainViewMode === "list") e.preventDefault(); };
      card.ondrop = (e) => {
        if (sort !== "manual" || currentSource === "planned" || mainViewMode !== "list") return;
        e.preventDefault();
        if (!dragTaskId || dragTaskId === task.id) return;
        const fromIdx = pending.findIndex(x => x.id === dragTaskId);
        const toIdx = pending.findIndex(x => x.id === task.id);
        if (fromIdx < 0 || toIdx < 0) return;
        const moved = pending.splice(fromIdx, 1)[0];
        pending.splice(toIdx, 0, moved);
        moved.position = pending.length <= 1 ? moved.position
          : toIdx === 0 ? pending[1].position - 1000
          : toIdx === pending.length - 1 ? pending[toIdx - 1].position + 1000
          : (pending[toIdx - 1].position + pending[toIdx + 1].position) / 2;
        touchEntity(moved);
        saveState();
        renderTasks();
      };
    }

    const steps = state.steps.filter(s => !s.deleted && s.taskId === task.id);
    const atts = state.attachments.filter(a => !a.deleted && a.taskId === task.id);
    const tTags = getTagIdsForTask(task.id).map(tid => tagsMap[tid]).filter(Boolean);
    const metaParts = [];
    if (["myday", "important", "planned", "all"].includes(currentSource) || currentSource.startsWith("tag_") || currentSource.startsWith("view_") || search) {
      if (listsMap[task.listId]) metaParts.push(`<span>${escapeHtml(listsMap[task.listId].name)}</span>`);
    }
    const prio = task.priority || 0;
    if (prio > 0) metaParts.push(`<span style="color:${PRIORITY_COLORS[prio]};font-weight:700;">${"!".repeat(prio)} ${PRIORITY_LABELS[prio]}</span>`);
    tTags.forEach(tg => {
      metaParts.push(`<span style="color:${androidIntToHex(tg.color)};font-weight:600;">#${escapeHtml(tg.name)}</span>`);
    });
    if (task.myDay === tStr || task.dueDate === tEpoch) metaParts.push("<span>☀</span>");
    if (steps.length > 0) metaParts.push(`<span>${steps.filter(s => s.done).length}/${steps.length} pasos</span>`);
    if (task.dueDate != null) {
      const ov = task.dueDate < tEpoch && !done ? "overdue" : "";
      metaParts.push(`<span class="${ov}">${epochDayToStr(task.dueDate)}</span>`);
    }
    if (task.reminderAt && !done) metaParts.push("<span>🔔</span>");
    if (task.repeatRule) {
      const rl = formatRepeatShort(task.repeatRule);
      metaParts.push(`<span>🔁${rl ? " " + rl : ""}</span>`);
    }
    if (task.note) metaParts.push("<span>📝</span>");
    if (atts.length > 0) metaParts.push(`<span>📎${atts.length}</span>`);
    if (task.estimatedMinutes || task.timeSpentMinutes) {
      const est = task.estimatedMinutes;
      const spent = task.timeSpentMinutes || 0;
      const txt = est && spent ? `${spent}/${est}m` : est ? `${est}m` : `${spent}m`;
      metaParts.push(`<span>⏱ ${txt}</span>`);
    }

    card.innerHTML = `
      <div class="chk">${selectionMode ? (selectedTaskIds.has(task.id) ? "☑" : "☐") : (done ? "✓" : "")}</div>
      <div class="info">
        <div class="title">${escapeHtml(task.title)}</div>
        ${metaParts.length ? `<div class="meta">${metaParts.join("")}</div>` : ""}
      </div>
      <button class="icon-btn ${task.important ? "starred" : ""}" title="Importante">${task.important ? "★" : "☆"}</button>
      <button class="icon-btn" title="Eliminar">🗑</button>
    `;
    card.querySelector(".chk").onclick = (e) => { e.stopPropagation(); if (selectionMode) toggleTaskSelection(task.id); else toggleTaskDone(task.id); };
    const btns = card.querySelectorAll(".icon-btn");
    btns[0].onclick = (e) => { e.stopPropagation(); task.important = !task.important; touchEntity(task); saveState(); renderAll(); };
    btns[1].onclick = (e) => { e.stopPropagation(); deleteTaskWithUndo(task.id); };
    card.onclick = () => { if (selectionMode) { toggleTaskSelection(task.id); return; } selectedTaskId = task.id; renderAll(); };
    return card;
  };

  if (mainViewMode === "calendar") {
    renderCalendarView(container, items);
    renderBatchBar();
    return;
  }
  if (mainViewMode === "kanban") {
    renderKanbanView(container, pending, makeCard);
    if (completed.length > 0) {
      const hdr = document.createElement("div");
      hdr.className = "completed-toggle";
      hdr.textContent = `${showCompleted ? "▼" : "▶"} Completadas (${completed.length})`;
      hdr.onclick = () => { showCompleted = !showCompleted; renderTasks(); };
      container.appendChild(hdr);
      if (showCompleted) completed.forEach(t => container.appendChild(makeCard(t)));
    }
    renderBatchBar();
    return;
  }

  if (currentSource === "planned" && !search) {
    const nowD = new Date();
    const dayOfWeek = (nowD.getDay() + 6) % 7; // Lunes = 0 .. Domingo = 6
    const endOfWeekEpoch = tEpoch + (6 - dayOfWeek);
    const groups = [
      ["Vencidas", pending.filter(t => t.dueDate < tEpoch)],
      ["Hoy", pending.filter(t => t.dueDate === tEpoch)],
      ["Mañana", pending.filter(t => t.dueDate === tEpoch + 1)],
      ["Esta semana", pending.filter(t => t.dueDate > tEpoch + 1 && t.dueDate <= endOfWeekEpoch)],
      ["Más adelante", pending.filter(t => t.dueDate > Math.max(tEpoch + 1, endOfWeekEpoch))]
    ];
    groups.forEach(([label, list]) => {
      if (!list.length) return;
      const sh = document.createElement("div");
      sh.className = "section-hdr";
      sh.textContent = label;
      container.appendChild(sh);
      list.forEach(t => container.appendChild(makeCard(t)));
    });
  } else if (currentSource === "myday" && !search) {
    const totalEst = pending.reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);
    if (totalEst > 0) {
      const hrs = Math.floor(totalEst / 60);
      const mins = totalEst % 60;
      const loadTxt = hrs > 0 ? (mins > 0 ? `${hrs} h ${mins} min` : `${hrs} h`) : `${mins} min`;
      const loadBanner = document.createElement("div");
      loadBanner.className = "section-hdr";
      loadBanner.style.color = "var(--muted)";
      loadBanner.textContent = `⏱ Carga estimada hoy: ${loadTxt}`;
      container.appendChild(loadBanner);
    }
    const mainMyDay = pending.filter(t => t.dueDate == null || t.dueDate >= tEpoch);
    const overdueMyDay = pending.filter(t => t.dueDate != null && t.dueDate < tEpoch);
    mainMyDay.forEach(t => container.appendChild(makeCard(t)));
    if (overdueMyDay.length > 0) {
      const sh = document.createElement("div");
      sh.className = "section-hdr";
      sh.style.color = "var(--danger)";
      sh.textContent = "Tareas vencidas";
      container.appendChild(sh);
      overdueMyDay.forEach(t => container.appendChild(makeCard(t)));
    }
  } else {
    pending.forEach(t => container.appendChild(makeCard(t)));
  }

  if (completed.length > 0) {
    const hdr = document.createElement("div");
    hdr.className = "completed-toggle";
    hdr.textContent = `${showCompleted ? "▼" : "▶"} Completadas (${completed.length})`;
    hdr.onclick = () => { showCompleted = !showCompleted; renderTasks(); };
    container.appendChild(hdr);
    if (showCompleted) completed.forEach(t => container.appendChild(makeCard(t)));
  }
  renderBatchBar();
}

function renderSuggestions() {
  const box = document.getElementById("suggestBox");
  const q = document.getElementById("newTaskInput").value.trim().toLowerCase();
  if (!q) { box.style.display = "none"; box.innerHTML = ""; return; }
  const pool = tasksForSource(currentSource);
  const matches = pool
    .filter(t => t.title.toLowerCase().includes(q))
    .sort((a, b) => (b.title.toLowerCase().startsWith(q) ? 1 : 0) - (a.title.toLowerCase().startsWith(q) ? 1 : 0) || (a.completedAt ? 1 : 0) - (b.completedAt ? 1 : 0))
    .slice(0, 5);
  if (!matches.length) { box.style.display = "none"; box.innerHTML = ""; return; }
  box.style.display = "block";
  box.innerHTML = "";
  matches.forEach(t => {
    const isDone = t.completedAt != null;
    const row = document.createElement("div");
    row.style.cssText = "display:flex;justify-content:space-between;align-items:center;padding:6px 16px;cursor:pointer;border-bottom:1px solid var(--border);font-size:13px;gap:10px;";
    const lbl = document.createElement("span");
    lbl.textContent = t.title;
    lbl.style.flex = "1";
    if (isDone) lbl.style.textDecoration = "line-through";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = isDone;
    cb.style.cssText = "width:18px;height:18px;cursor:pointer;";
    cb.onclick = (e) => {
      e.stopPropagation();
      document.getElementById("newTaskInput").value = "";
      renderSuggestions();
      if (isDone) playClick();
      toggleTaskDone(t.id);
      if (isDone) showToast(`«${t.title}» marcada como pendiente`);
    };
    row.onclick = () => {
      playClick();
      document.getElementById("newTaskInput").value = "";
      renderSuggestions();
      selectedTaskId = t.id;
      renderAll();
    };
    row.appendChild(lbl);
    row.appendChild(cb);
    box.appendChild(row);
  });
}
const detailOpenSections = new Set();
let customEstimateOpen = false;
let advanceReminderOpen = false;
let lastDetailTaskId = null;
let detailRenderSeq = 0;
let detailBlobUrls = [];

async function renderDetail() {
  const reqId = ++detailRenderSeq;
  detailBlobUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch {} });
  detailBlobUrls = [];
  const formatEstLabel = (mins) => (mins ? (mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`) : "");
  const panel = document.getElementById("detailPanel");
  const task = state.tasks.find(t => t.id === selectedTaskId && !t.deleted);
  if (!task) {
    lastDetailTaskId = null;
    customEstimateOpen = false;
    advanceReminderOpen = false;
    panel.innerHTML = `<div class="empty-detail">Selecciona una tarea<br/>para ver o editar su detalle</div>`;
    return;
  }
  if (lastDetailTaskId !== task.id) {
    lastDetailTaskId = task.id;
    customEstimateOpen = false;
    advanceReminderOpen = false;
  }
  const al = activeLists();
  const steps = state.steps.filter(s => !s.deleted && s.taskId === task.id).sort((a, b) => a.position - b.position);
  const atts = state.attachments.filter(a => !a.deleted && a.taskId === task.id);
  const tStr = todayStr();
  const allTgs = activeTags();
  const selTagIds = new Set(getTagIdsForTask(task.id));
  const selTags = allTgs.filter(tg => selTagIds.has(tg.id));

  const estPresets = [5, 10, 15, 30, 60, 120];
  const isCustomEst = task.estimatedMinutes != null && !estPresets.includes(task.estimatedMinutes);

  const planParts = [];
  if (task.dueDate != null) {
    const dStr = epochDayToStr(task.dueDate);
    planParts.push(dStr === tStr ? "Hoy" : dStr);
  }
  if (task.reminderAt) {
    const rDate = new Date(task.reminderAt);
    planParts.push("🔔 " + rDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  }
  if (task.repeatRule) planParts.push("🔁");
  const planSummary = planParts.length ? planParts.join(" · ") : "Sin fecha";

  const timeParts = [];
  if (task.estimatedMinutes) timeParts.push(formatEstLabel(task.estimatedMinutes));
  if (task.timeSpentMinutes > 0) timeParts.push(`dedicado ${task.timeSpentMinutes}m`);
  const timeSummary = timeParts.length ? timeParts.join(" · ") : "Sin estimar";

  const tagsSummary = selTags.length ? selTags.map(tg => `#${escapeHtml(tg.name)}`).join(" ") : "Ninguna";
  const attsSummary = atts.length ? `${atts.length} archivo${atts.length > 1 ? "s" : ""}` : "Ninguno";
  const noteTrimmed = (task.note || "").trim();
  const noteSummary = noteTrimmed ? escapeHtml(noteTrimmed.slice(0, 28) + (noteTrimmed.length > 28 ? "…" : "")) : "Vacía";

  panel.innerHTML = `
    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
        <span class="field-label" style="margin:0;">Título</span>
        <button class="chip" onclick="openTemplatesForTask('${task.id}')" title="Cargar plantilla en esta tarea">📋</button>
      </div>
      <input id="detTitle" type="text" value="${escapeAttr(task.title)}" />
    </div>

    <div class="detail-quick-pills">
      <button class="detail-pill ${task.myDay === tStr ? "active" : ""}" id="detMyDayBtn">☀ Mi día</button>
      <button class="detail-pill ${task.important ? "active" : ""}" id="detImpBtn">★ Importante</button>
      <button class="detail-pill" onclick="startPomodoroForTask('${task.id}')">⏱ Enfoque</button>
    </div>

    <div class="detail-grid-2">
      <div>
        <span class="field-label">Lista</span>
        <select id="detList">
          ${al.map(l => `<option value="${l.id}" ${l.id === task.listId ? "selected" : ""}>${escapeHtml(l.name)}</option>`).join("")}
        </select>
      </div>
      <div>
        <span class="field-label">Prioridad</span>
        <select id="detPriority">
          <option value="0" ${(task.priority || 0) === 0 ? "selected" : ""}>Ninguna</option>
          <option value="1" ${(task.priority || 0) === 1 ? "selected" : ""}>Baja</option>
          <option value="2" ${(task.priority || 0) === 2 ? "selected" : ""}>Media</option>
          <option value="3" ${(task.priority || 0) === 3 ? "selected" : ""}>Alta</option>
        </select>
      </div>
    </div>

    <div>
      <span class="field-label">Pasos${steps.length ? ` (${steps.filter(s => s.done).length}/${steps.length})` : ""}</span>
      <div id="detSteps"></div>
      <div class="btn-row" style="margin-top:4px;">
        <input id="newStepInp" type="text" placeholder="Añadir paso..." />
        <button class="btn primary" style="flex:0 0 auto;" onclick="addStep('${task.id}')">+</button>
      </div>
    </div>

    <details class="detail-section" data-sec="plan" ${detailOpenSections.has("plan") ? "open" : ""}>
      <summary class="detail-section-summary">
        <span>📅 Planificación</span>
        <span class="detail-section-meta">${planSummary}</span>
        <span class="detail-section-chevron">▶</span>
      </summary>
      <div class="detail-section-body">
        <div>
          <span class="field-label">Fecha de vencimiento</span>
          <input id="detDue" type="date" style="cursor:pointer" value="${epochDayToStr(task.dueDate)}" />
          <div class="chip-row">
            <button class="chip" onclick="setDueOffset('${task.id}', 0)">Hoy</button>
            <button class="chip" onclick="setDueOffset('${task.id}', 1)">Mañana</button>
            <button class="chip" onclick="setDueOffset('${task.id}', 7)">+7 días</button>
            <button class="chip" onclick="setDueOffset('${task.id}', null)">Quitar</button>
          </div>
        </div>
        <div>
          <span class="field-label">Recordatorio</span>
          <input id="detRem" type="datetime-local" style="cursor:pointer" value="${toLocalDatetimeValue(task.reminderAt)}" />
          <div class="chip-row">
            <button class="chip" onclick="setReminderPreset('${task.id}', '1h')">En 1 hora</button>
            <button class="chip" onclick="setReminderPreset('${task.id}', '9am')">Mañana 9:00</button>
            ${task.dueDate != null ? `<button class="chip" id="detAdvToggle">Con antelación…</button>` : ""}
            <button class="chip" onclick="setReminderPreset('${task.id}', null)">Quitar</button>
          </div>
          ${task.dueDate != null ? `
          <div id="detAdvRow" style="display:${advanceReminderOpen ? "flex" : "none"};flex-direction:column;gap:6px;margin-top:8px;padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--bg)">
            <span style="font-size:11px;color:var(--muted)">Calcular recordatorio respecto al vencimiento:</span>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <span style="font-size:12px">A las</span>
              <input id="detAdvTime" type="time" value="09:00" style="width:92px" />
              <select id="detAdvLead" style="flex:1;min-width:110px">
                <option value="5">5 min antes</option>
                <option value="10">10 min antes</option>
                <option value="15">15 min antes</option>
                <option value="30">30 min antes</option>
                <option value="60" selected>1 hora antes</option>
                <option value="120">2 horas antes</option>
                <option value="1440">1 día antes</option>
                <option value="2880">2 días antes</option>
              </select>
              <button class="btn primary" id="detAdvApply" style="flex:0 0 auto">Aplicar</button>
            </div>
          </div>` : ""}
        </div>
        <div>
          <span class="field-label">Repetición</span>
          ${(() => {
            const rp = parseRepeatRule(task.repeatRule);
            const base = rp ? rp.base : "";
            const isDays = base.startsWith("DAYS:");
            const isEvery = base.startsWith("EVERY:");
            const everyParts = isEvery ? base.split(":") : [null, "2", "DAYS"];
            return `
          <select id="detRepeat">
            <option value="">No repetir</option>
            <option value="DAILY" ${base === "DAILY" ? "selected" : ""}>Diariamente</option>
            <option value="WEEKLY" ${base === "WEEKLY" ? "selected" : ""}>Semanalmente</option>
            <option value="MONTHLY" ${base === "MONTHLY" ? "selected" : ""}>Mensualmente</option>
            <option value="YEARLY" ${base === "YEARLY" ? "selected" : ""}>Anualmente</option>
            <option value="LAST_DAY_OF_MONTH" ${base === "LAST_DAY_OF_MONTH" ? "selected" : ""}>Último día del mes</option>
            <option value="EVERY" ${isEvery ? "selected" : ""}>Cada N días/semanas/meses...</option>
            <option value="CUSTOM" ${isDays ? "selected" : ""}>Días concretos (L–D)...</option>
          </select>
          <div class="chip-row" id="detRepeatDays" style="display:${isDays ? "flex" : "none"}"></div>
          <div id="detRepeatEvery" style="display:${isEvery ? "flex" : "none"};gap:6px;margin-top:6px;align-items:center">
            <span>Cada</span>
            <input id="detRepeatEveryN" type="number" min="1" value="${everyParts[1]}" style="width:64px" />
            <select id="detRepeatEveryUnit">
              <option value="DAYS" ${everyParts[2] === "DAYS" ? "selected" : ""}>días</option>
              <option value="WEEKS" ${everyParts[2] === "WEEKS" ? "selected" : ""}>semanas</option>
              <option value="MONTHS" ${everyParts[2] === "MONTHS" ? "selected" : ""}>meses</option>
            </select>
          </div>
          <div id="detRepeatLimits" style="display:${rp ? "flex" : "none"};flex-direction:column;gap:6px;margin-top:6px">
            <label style="font-size:12px">Hasta: <input id="detRepeatUntil" type="date" value="${rp?.until || ""}" /></label>
            <label style="font-size:12px">Máx. repeticiones: <input id="detRepeatMax" type="number" min="1" placeholder="Sin límite" value="${rp?.max ?? ""}" style="width:90px" /></label>
            <label style="font-size:12px"><input id="detRepeatFromComp" type="checkbox" ${task.repeatFromCompletion ? "checked" : ""} /> Repetir desde fecha de completado</label>
          </div>`;
          })()}
        </div>
      </div>
    </details>

    <details class="detail-section" data-sec="time" ${detailOpenSections.has("time") ? "open" : ""}>
      <summary class="detail-section-summary">
        <span>⏱ Tiempo estimado</span>
        <span class="detail-section-meta">${timeSummary}</span>
        <span class="detail-section-chevron">▶</span>
      </summary>
      <div class="detail-section-body">
        ${task.timeSpentMinutes ? `<div style="font-size:12px;color:var(--muted);">Tiempo dedicado: <strong>${task.timeSpentMinutes} min</strong></div>` : ""}
        <div class="chip-row" style="margin-top:2px;">
          ${estPresets.map(m => `<button class="chip" style="${task.estimatedMinutes === m ? "background:var(--primary);color:#fff;border-color:transparent;" : ""}" onclick="setTaskEstimate('${task.id}', ${m})">${formatEstLabel(m)}</button>`).join("")}
          <button class="chip" id="detCustomEstToggle" style="${isCustomEst ? "background:var(--primary);color:#fff;border-color:transparent;" : ""}">${isCustomEst ? `${task.estimatedMinutes}m ✎` : "Personalizar"}</button>
          <button class="chip" onclick="setTaskEstimate('${task.id}', null)">Quitar</button>
        </div>
        <div id="detCustomEstRow" style="display:${customEstimateOpen ? "flex" : "none"};gap:6px;align-items:center;">
          <input id="detCustomEstInp" type="number" min="1" max="1440" placeholder="Minutos..." value="${task.estimatedMinutes || ""}" style="width:100px;" />
          <button class="btn primary" id="detCustomEstApply" style="flex:0 0 auto;">Aplicar</button>
        </div>
      </div>
    </details>

    <details class="detail-section" data-sec="tags" ${detailOpenSections.has("tags") ? "open" : ""}>
      <summary class="detail-section-summary">
        <span>🏷 Etiquetas</span>
        <span class="detail-section-meta">${tagsSummary}</span>
        <span class="detail-section-chevron">▶</span>
      </summary>
      <div class="detail-section-body">
        <div style="display:flex;justify-content:flex-end;">
          <button class="chip" onclick="openTagModal()">+ Nueva etiqueta</button>
        </div>
        <div class="chip-row" id="detTags" style="margin-top:0;">
          ${allTgs.length
            ? allTgs.map(tg => `<button class="chip" style="${selTagIds.has(tg.id) ? `background:${androidIntToHex(tg.color)};color:#fff;border-color:transparent;` : ""}" onclick="toggleTaskTag('${task.id}','${tg.id}')">#${escapeHtml(tg.name)}</button>`).join("")
            : `<span style="font-size:12px;color:var(--muted);">Sin etiquetas</span>`}
        </div>
      </div>
    </details>

    <details class="detail-section" data-sec="atts" ${detailOpenSections.has("atts") ? "open" : ""}>
      <summary class="detail-section-summary">
        <span>📎 Adjuntos</span>
        <span class="detail-section-meta">${attsSummary}</span>
        <span class="detail-section-chevron">▶</span>
      </summary>
      <div class="detail-section-body">
        <div class="btn-row">
          <button class="btn" onclick="document.getElementById('attFileInp').click()">📎 Archivo / Imagen</button>
          <button class="btn" onclick="openCameraModal('${task.id}')">📷 Hacer foto</button>
          <input id="attFileInp" type="file" multiple style="display:none" onchange="handleAttachFiles('${task.id}', event)" />
        </div>
        <div id="detAtts"></div>
      </div>
    </details>

    <details class="detail-section" data-sec="note" ${detailOpenSections.has("note") ? "open" : ""}>
      <summary class="detail-section-summary">
        <span>📝 Nota</span>
        <span class="detail-section-meta">${noteSummary}</span>
        <span class="detail-section-chevron">▶</span>
      </summary>
      <div class="detail-section-body">
        <div style="display:flex;justify-content:flex-end;gap:4px;">
          <button class="chip" onclick="toggleNotePreview()" title="Alternar vista previa Markdown">${notePreviewMode ? "✎ Editar" : "👁 Vista previa"}</button>
          <button class="btn" onclick="startVoiceNote('${task.id}')" title="Dictar nota por voz" style="padding:2px 8px">🎤</button>
        </div>
        <textarea id="detNote" style="display:${notePreviewMode ? "none" : "block"}">${escapeHtml(task.note || "")}</textarea>
        <div id="detNotePreview" class="note-preview" style="display:${notePreviewMode ? "block" : "none"}">${renderNoteMarkdown(task.note || "")}</div>
      </div>
    </details>

    <div class="btn-row">
      <button class="btn" onclick="saveTaskAsTemplate('${task.id}')">📋 Plantilla</button>
      <button class="btn" onclick="openInGoogleCalendar('${task.id}')">📅 Google Calendar</button>
    </div>
    <button class="btn danger" onclick="deleteTaskWithUndo('${task.id}')">Eliminar tarea</button>
  `;

  panel.querySelectorAll("details.detail-section").forEach(det => {
    det.addEventListener("toggle", () => {
      const sec = det.dataset.sec;
      if (det.open) detailOpenSections.add(sec);
      else detailOpenSections.delete(sec);
    });
  });

  const detAdvToggle = document.getElementById("detAdvToggle");
  if (detAdvToggle) {
    detAdvToggle.onclick = () => {
      advanceReminderOpen = !advanceReminderOpen;
      document.getElementById("detAdvRow").style.display = advanceReminderOpen ? "flex" : "none";
    };
  }
  const detAdvApply = document.getElementById("detAdvApply");
  if (detAdvApply) {
    detAdvApply.onclick = () => {
      advanceReminderOpen = false;
      applyAdvanceReminder(task.id);
    };
  }

  document.getElementById("detCustomEstToggle").onclick = () => {
    customEstimateOpen = !customEstimateOpen;
    const row = document.getElementById("detCustomEstRow");
    row.style.display = customEstimateOpen ? "flex" : "none";
    if (customEstimateOpen) document.getElementById("detCustomEstInp").focus();
  };
  const applyCustomEst = () => {
    const val = parseInt(document.getElementById("detCustomEstInp").value, 10);
    if (!isNaN(val) && val > 0) {
      customEstimateOpen = false;
      setTaskEstimate(task.id, Math.min(val, 1440));
    } else {
      showToast("Introduce un número de minutos válido (> 0)");
    }
  };
  document.getElementById("detCustomEstApply").onclick = applyCustomEst;
  document.getElementById("detCustomEstInp").onkeydown = (e) => {
    if (e.key === "Enter") applyCustomEst();
  };

  const stepsDiv = document.getElementById("detSteps");
  steps.forEach(s => {
    const row = document.createElement("div");
    row.className = "step-item" + (s.done ? " done" : "");
    row.innerHTML = `<input type="checkbox" ${s.done ? "checked" : ""} /><span>${escapeHtml(s.title)}</span><button class="icon-btn">✕</button>`;
    row.querySelector("input").onchange = () => { s.done = !s.done; touchEntity(s); saveState(); renderAll(); };
    row.querySelector("button").onclick = () => { s.deleted = true; touchEntity(s); saveState(); renderAll(); };
    stepsDiv.appendChild(row);
  });

  document.getElementById("detTitle").onchange = (e) => {
    const v = e.target.value.trim();
    if (v) { task.title = v; touchEntity(task); saveState(); renderTasks(); }
  };
  document.getElementById("detList").onchange = (e) => { task.listId = e.target.value; touchEntity(task); saveState(); renderAll(); };
  document.getElementById("newStepInp").onkeydown = (e) => { if (e.key === "Enter") addStep(task.id); };
  document.getElementById("detMyDayBtn").onclick = () => { task.myDay = task.myDay === todayStr() ? null : todayStr(); touchEntity(task); saveState(); renderAll(); };
  document.getElementById("detImpBtn").onclick = () => { task.important = !task.important; touchEntity(task); saveState(); renderAll(); };
  document.getElementById("detPriority").onchange = (e) => { task.priority = parseInt(e.target.value, 10) || 0; touchEntity(task); saveState(); renderAll(); };
  const detDueEl = document.getElementById("detDue");
  detDueEl.onclick = () => { try { detDueEl.showPicker?.(); } catch {} };
  detDueEl.onchange = (e) => { task.dueDate = strToEpochDay(e.target.value); touchEntity(task); saveState(); renderAll(); };
  const detRemEl = document.getElementById("detRem");
  detRemEl.onclick = () => { try { detRemEl.showPicker?.(); } catch {} };
  detRemEl.onchange = async (e) => {
    await ensureNotificationPermission();
    task.reminderAt = e.target.value ? new Date(e.target.value).getTime() : null;
    touchEntity(task); saveState(); renderAll();
  };
  document.getElementById("detRepeat").onchange = (e) => {
    const v = e.target.value;
    const prev = parseRepeatRule(task.repeatRule);
    const until = prev?.until || null;
    const max = prev?.max ?? null;
    if (v === "CUSTOM") {
      const base = (prev && prev.base.startsWith("DAYS:")) ? prev.base : "DAYS:1,3,5";
      task.repeatRule = encodeRepeatRule(base, until, max);
    } else if (v === "EVERY") {
      const base = (prev && prev.base.startsWith("EVERY:")) ? prev.base : "EVERY:2:DAYS";
      task.repeatRule = encodeRepeatRule(base, until, max);
    } else {
      task.repeatRule = v ? encodeRepeatRule(v, until, max) : null;
    }
    touchEntity(task); saveState(); renderAll();
  };
  const updateRepeatEvery = () => {
    const prev = parseRepeatRule(task.repeatRule);
    const n = Math.max(1, parseInt(document.getElementById("detRepeatEveryN").value, 10) || 1);
    const u = document.getElementById("detRepeatEveryUnit").value;
    task.repeatRule = encodeRepeatRule(`EVERY:${n}:${u}`, prev?.until || null, prev?.max ?? null);
    touchEntity(task); saveState(); renderTasks();
  };
  document.getElementById("detRepeatEveryN").onchange = updateRepeatEvery;
  document.getElementById("detRepeatEveryUnit").onchange = updateRepeatEvery;
  const updateRepeatLimits = () => {
    const prev = parseRepeatRule(task.repeatRule);
    if (!prev) return;
    const until = document.getElementById("detRepeatUntil").value || null;
    const maxVal = parseInt(document.getElementById("detRepeatMax").value, 10);
    const max = !isNaN(maxVal) && maxVal >= 1 ? maxVal : null;
    task.repeatRule = encodeRepeatRule(prev.base, until, max);
    touchEntity(task); saveState(); renderTasks();
  };
  document.getElementById("detRepeatUntil").onchange = updateRepeatLimits;
  document.getElementById("detRepeatMax").onchange = updateRepeatLimits;
  document.getElementById("detRepeatFromComp").onchange = (e) => {
    task.repeatFromCompletion = e.target.checked;
    touchEntity(task); saveState();
  };
  const daysWrap = document.getElementById("detRepeatDays");
  const curParsed = parseRepeatRule(task.repeatRule);
  if (curParsed && curParsed.base.startsWith("DAYS:")) {
    const activeDays = new Set(parseRepeatDays(task.repeatRule));
    DAY_LABELS.forEach(([num, lbl]) => {
      const btn = document.createElement("button");
      const sel = activeDays.has(num);
      btn.className = "chip";
      if (sel) { btn.style.background = "var(--primary)"; btn.style.color = "#fff"; btn.style.borderColor = "transparent"; }
      btn.textContent = lbl;
      btn.onclick = () => {
        if (sel) activeDays.delete(num); else activeDays.add(num);
        const sorted = [...activeDays].sort((a, b) => a - b);
        task.repeatRule = sorted.length ? encodeRepeatRule("DAYS:" + sorted.join(","), curParsed.until, curParsed.max) : null;
        touchEntity(task); saveState(); renderAll();
      };
      daysWrap.appendChild(btn);
    });
  }
  document.getElementById("detNote").oninput = (e) => { task.note = e.target.value; touchEntity(task); saveState(); };
  panel.ondragover = (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
      e.preventDefault();
      panel.classList.add("drop-target");
    }
  };
  panel.ondragleave = () => panel.classList.remove("drop-target");
  panel.ondrop = (e) => {
    panel.classList.remove("drop-target");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      e.preventDefault();
      handleAttachFiles(task.id, { target: { files: e.dataTransfer.files } });
    }
  };

  const attsDiv = document.getElementById("detAtts");
  for (const att of atts) {
    const blob = await getAttachmentBlob(att.id);
    if (reqId !== detailRenderSeq) return;
    const row = document.createElement("div");
    row.className = "att-item";
    if (blob && att.mimeType.startsWith("image/")) {
      const img = document.createElement("img");
      const thumbUrl = URL.createObjectURL(blob);
      detailBlobUrls.push(thumbUrl);
      img.src = thumbUrl;
      row.appendChild(img);
    } else {
      const ic = document.createElement("span");
      ic.style.flex = "0"; ic.textContent = "📄";
      row.appendChild(ic);
    }
    const nameEl = document.createElement("span");
    nameEl.textContent = att.fileName;
    row.appendChild(nameEl);
    const delBtn = document.createElement("button");
    delBtn.className = "icon-btn";
    delBtn.textContent = "✕";
    delBtn.onclick = async (e) => {
      e.stopPropagation();
      att.deleted = true; touchEntity(att);
      await deleteAttachmentBlob(att.id);
      saveState(); renderAll();
    };
    row.appendChild(delBtn);
    row.onclick = () => {
      if (blob) {
        const openUrl = URL.createObjectURL(blob);
        window.open(openUrl, "_blank");
        setTimeout(() => URL.revokeObjectURL(openUrl), 60000);
      } else {
        showToast("Archivo no disponible en este navegador");
      }
    };
    attsDiv.appendChild(row);
  }
}

function renderQuickFilterBar() {
  const bar = document.getElementById("quickFilterBar");
  if (!bar) return;
  bar.querySelectorAll("[data-qf]").forEach(btn => {
    btn.classList.toggle("active", activeQuickFilters.has(btn.getAttribute("data-qf")));
  });
  const clr = document.getElementById("clearQuickFiltersBtn");
  if (clr) clr.style.display = activeQuickFilters.size ? "inline-block" : "none";
}

function renderCalendarView(container, items) {
  const y = calendarCursor.getFullYear();
  const m = calendarCursor.getMonth();
  const monthName = new Date(y, m, 1).toLocaleDateString("es-ES", { month: "long", year: "numeric" });
  const toolbar = document.createElement("div");
  toolbar.className = "cal-toolbar";
  toolbar.innerHTML = `
    <div style="display:flex;gap:6px;align-items:center;">
      <button class="btn" onclick="shiftCalendarMonth(-1)">◀</button>
      <strong style="text-transform:capitalize;">${escapeHtml(monthName)}</strong>
      <button class="btn" onclick="shiftCalendarMonth(1)">▶</button>
    </div>
    <button class="btn" onclick="shiftCalendarMonth(0)">Hoy</button>
  `;
  container.appendChild(toolbar);

  const grid = document.createElement("div");
  grid.className = "cal-grid";
  ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].forEach(d => {
    const hdr = document.createElement("div");
    hdr.className = "cal-dow";
    hdr.textContent = d;
    grid.appendChild(hdr);
  });

  const first = new Date(y, m, 1);
  const startOffset = (first.getDay() + 6) % 7;
  const startDate = new Date(y, m, 1 - startOffset);
  const todayEp = dateToEpochDay(new Date());
  const byDay = new Map();
  items.forEach(t => {
    if (t.dueDate == null) return;
    if (!byDay.has(t.dueDate)) byDay.set(t.dueDate, []);
    byDay.get(t.dueDate).push(t);
  });

  for (let i = 0; i < 42; i++) {
    const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    const ep = dateToEpochDay(d);
    const cell = document.createElement("div");
    cell.className = "cal-cell" + (d.getMonth() !== m ? " other-month" : "") + (ep === todayEp ? " today" : "");
    cell.ondragover = (e) => { if (dragTaskId) e.preventDefault(); };
    cell.ondrop = (e) => {
      if (!dragTaskId) return;
      e.preventDefault();
      const tk = state.tasks.find(x => x.id === dragTaskId && !x.deleted);
      dragTaskId = null;
      if (!tk) return;
      tk.dueDate = ep;
      touchEntity(tk); saveState(); renderAll();
    };
    const num = document.createElement("div");
    num.className = "cal-day-num";
    num.textContent = String(d.getDate());
    cell.appendChild(num);
    (byDay.get(ep) || []).slice(0, 4).forEach(tk => {
      const pill = document.createElement("div");
      pill.className = "cal-pill" + (tk.completedAt != null ? " done" : "");
      pill.textContent = tk.title;
      pill.title = tk.title;
      pill.draggable = true;
      pill.ondragstart = () => { dragTaskId = tk.id; };
      pill.onclick = (e) => { e.stopPropagation(); selectedTaskId = tk.id; renderAll(); };
      cell.appendChild(pill);
    });
    const extra = (byDay.get(ep) || []).length - 4;
    if (extra > 0) {
      const more = document.createElement("div");
      more.style.cssText = "font-size:10px;color:var(--muted);";
      more.textContent = `+${extra} más`;
      cell.appendChild(more);
    }
    grid.appendChild(cell);
  }
  container.appendChild(grid);
}

function renderKanbanView(container, pending, makeCard) {
  const board = document.createElement("div");
  board.className = "kanban-board";
  const cols = [
    [0, "Ninguna"],
    [1, "Baja"],
    [2, "Media"],
    [3, "Alta"],
  ];
  cols.forEach(([prio, label]) => {
    const col = document.createElement("div");
    col.className = "kanban-col";
    col.ondragover = (e) => { if (dragTaskId) e.preventDefault(); };
    col.ondrop = (e) => {
      if (!dragTaskId) return;
      e.preventDefault();
      const tk = state.tasks.find(x => x.id === dragTaskId && !x.deleted);
      dragTaskId = null;
      if (!tk || (tk.priority || 0) === prio) return;
      tk.priority = prio;
      touchEntity(tk); saveState(); renderAll();
    };
    const list = pending.filter(t => (t.priority || 0) === prio);
    const hdr = document.createElement("div");
    hdr.className = "kanban-col-hdr";
    hdr.innerHTML = `<span>${label}</span><span>${list.length}</span>`;
    col.appendChild(hdr);
    list.forEach(t => col.appendChild(makeCard(t)));
    board.appendChild(col);
  });
  container.appendChild(board);
}
