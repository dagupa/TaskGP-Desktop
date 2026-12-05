function renderAll() {
  applyTheme();
  document.getElementById("todayLabel").textContent = new Date().toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" });
  renderSidebar();
  renderTasks();
  renderDetail();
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
      div.ondragstart = () => { dragListId = lst.id; dragGroupId = null; };
      div.ondragover = (e) => e.preventDefault();
      div.ondrop = (e) => {
        e.preventDefault();
        if (!dragListId || dragListId === lst.id) return;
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
    }
    const ico = ICON_MAP[lst.icon] || "☰";
    div.innerHTML = `<span style="color:${androidIntToHex(lst.color)};font-size:15px;">${ico}</span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(lst.name)}</span>
      <span class="count">${cnt > 0 ? cnt : ""}</span>
      <button class="edit-btn" title="Editar lista">✎</button>`;
    div.querySelector(".edit-btn").onclick = (e) => { e.stopPropagation(); openListModal(lst); };
    div.onclick = () => { document.getElementById("searchInput").value = ""; currentSource = lst.id; renderAll(); };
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
      if (expandedGroupIds.has(grp.id)) expandedGroupIds.delete(grp.id);
      else expandedGroupIds.add(grp.id);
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

  let items = filterTasksForSource(currentSource, search);
  visibleTaskIds = items.map(t => t.id);
  for (const id of [...selectedTaskIds]) if (!visibleTaskIds.includes(id)) selectedTaskIds.delete(id);
  let pending = items.filter(t => t.completedAt == null);
  let completed = items.filter(t => t.completedAt != null);

  const sort = document.getElementById("sortSelect").value;
  if (sort === "manual") pending.sort((a, b) => a.position - b.position);
  else if (sort === "due") pending.sort((a, b) => (a.dueDate ?? 9e9) - (b.dueDate ?? 9e9) || a.position - b.position);
  else if (sort === "priority") pending.sort((a, b) => (b.priority || 0) - (a.priority || 0) || a.position - b.position);
  else if (sort === "important") pending.sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || a.position - b.position);
  else if (sort === "alpha") pending.sort((a, b) => a.title.localeCompare(b.title));

  const container = document.getElementById("taskList");
  container.innerHTML = "";
  const tEpoch = dateToEpochDay(new Date());
  const tStr = todayStr();

  const makeCard = (task) => {
    const done = task.completedAt != null;
    const card = document.createElement("div");
    card.className = "task-card" + (done ? " done" : "") + (task.id === selectedTaskId && !selectionMode ? " selected" : "") + (selectionMode && selectedTaskIds.has(task.id) ? " selected" : "");
    if (!selectionMode && !done && sort === "manual" && currentSource !== "planned") {
      card.draggable = true;
      card.ondragstart = () => { dragTaskId = task.id; };
      card.ondragover = (e) => e.preventDefault();
      card.ondrop = (e) => {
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
async function renderDetail() {
  const panel = document.getElementById("detailPanel");
  const task = state.tasks.find(t => t.id === selectedTaskId && !t.deleted);
  if (!task) {
    panel.innerHTML = `<div class="empty-detail">Selecciona una tarea<br/>para ver o editar su detalle</div>`;
    return;
  }
  const al = activeLists();
  const steps = state.steps.filter(s => !s.deleted && s.taskId === task.id).sort((a, b) => a.position - b.position);
  const atts = state.attachments.filter(a => !a.deleted && a.taskId === task.id);
  const tStr = todayStr();

  panel.innerHTML = `
    <div>
      <span class="field-label">Título</span>
      <input id="detTitle" type="text" value="${escapeAttr(task.title)}" />
    </div>
    <div>
      <span class="field-label">Lista</span>
      <select id="detList">
        ${al.map(l => `<option value="${l.id}" ${l.id === task.listId ? "selected" : ""}>${escapeHtml(l.name)}</option>`).join("")}
      </select>
    </div>
    <div>
      <span class="field-label">Pasos</span>
      <div id="detSteps"></div>
      <div class="btn-row" style="margin-top:4px;">
        <input id="newStepInp" type="text" placeholder="Añadir paso..." />
        <button class="btn primary" style="flex:0 0 auto;" onclick="addStep('${task.id}')">+</button>
      </div>
    </div>
    <div class="toggle-row">
      <span>☀ Añadir a Mi día</span>
      <input id="detMyDay" type="checkbox" ${task.myDay === tStr ? "checked" : ""} />
    </div>
    <div class="toggle-row">
      <span>★ Importante</span>
      <input id="detImp" type="checkbox" ${task.important ? "checked" : ""} />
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
    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
        <span class="field-label" style="margin:0">Etiquetas</span>
        <button class="chip" onclick="openTagModal()">+ Etiqueta</button>
      </div>
      <div class="chip-row" id="detTags">
        ${(() => {
          const allTgs = activeTags();
          const sel = new Set(getTagIdsForTask(task.id));
          return allTgs.length
            ? allTgs.map(tg => `<button class="chip" style="${sel.has(tg.id) ? `background:${androidIntToHex(tg.color)};color:#fff;border-color:transparent;` : ""}" onclick="toggleTaskTag('${task.id}','${tg.id}')">#${escapeHtml(tg.name)}</button>`).join("")
            : `<span style="font-size:12px;color:var(--muted);">Sin etiquetas</span>`;
        })()}
      </div>
    </div>
    <div>
      <span class="field-label">Fecha de vencimiento</span>
      <input id="detDue" type="date" value="${epochDayToStr(task.dueDate)}" />
      <div class="chip-row">
        <button class="chip" onclick="setDueOffset('${task.id}', 0)">Hoy</button>
        <button class="chip" onclick="setDueOffset('${task.id}', 1)">Mañana</button>
        <button class="chip" onclick="setDueOffset('${task.id}', 7)">+7 días</button>
        <button class="chip" onclick="setDueOffset('${task.id}', null)">Quitar</button>
      </div>
    </div>
    <div>
      <span class="field-label">Recordatorio</span>
      <input id="detRem" type="datetime-local" value="${toLocalDatetimeValue(task.reminderAt)}" />
      <div class="chip-row">
        <button class="chip" onclick="setReminderPreset('${task.id}', '1h')">En 1 hora</button>
        <button class="chip" onclick="setReminderPreset('${task.id}', '9am')">Mañana 9:00</button>
        <button class="chip" onclick="setReminderPreset('${task.id}', null)">Quitar</button>
      </div>
      ${task.dueDate != null ? `
      <div style="display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap">
        <input id="detAdvTime" type="time" value="09:00" style="width:96px" />
        <select id="detAdvLead">
          <option value="5">5 min antes</option>
          <option value="10">10 min antes</option>
          <option value="15">15 min antes</option>
          <option value="30">30 min antes</option>
          <option value="60" selected>1 hora antes</option>
          <option value="120">2 horas antes</option>
          <option value="1440">1 día antes</option>
          <option value="2880">2 días antes</option>
        </select>
        <button class="chip" onclick="applyAdvanceReminder('${task.id}')">Con antelación</button>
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
    <div>
      <span class="field-label">Adjuntos</span>
      <div class="btn-row">
        <button class="btn" onclick="document.getElementById('attFileInp').click()">📎 Archivo / Imagen</button>
        <button class="btn" onclick="openCameraModal('${task.id}')">📷 Hacer foto</button>
        <input id="attFileInp" type="file" multiple style="display:none" onchange="handleAttachFiles('${task.id}', event)" />
      </div>
      <div id="detAtts"></div>
    </div>
    <div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
        <span class="field-label" style="margin:0">Nota</span>
        <button class="btn" onclick="startVoiceNote('${task.id}')" title="Dictar nota por voz" style="padding:2px 8px">🎤</button>
      </div>
      <textarea id="detNote">${escapeHtml(task.note || "")}</textarea>
    </div>
    <button class="btn" onclick="openInGoogleCalendar('${task.id}')">📅 Añadir a Google Calendar</button>
    <button class="btn danger" onclick="deleteTaskWithUndo('${task.id}')">Eliminar tarea</button>
  `;

  const stepsDiv = document.getElementById("detSteps");
  steps.forEach(s => {
    const row = document.createElement("div");
    row.className = "step-item" + (s.done ? " done" : "");
    row.innerHTML = `<input type="checkbox" ${s.done ? "checked" : ""} /><span>${escapeHtml(s.title)}</span><button class="icon-btn">✕</button>`;
    row.querySelector("input").onchange = () => { s.done = !s.done; touchEntity(s); saveState(); renderAll(); };
    row.querySelector("button").onclick = () => { s.deleted = true; touchEntity(s); saveState(); renderAll(); };
    stepsDiv.appendChild(row);
  });

  const attsDiv = document.getElementById("detAtts");
  for (const att of atts) {
    const row = document.createElement("div");
    row.className = "att-item";
    const blob = await getAttachmentBlob(att.id);
    if (blob && att.mimeType.startsWith("image/")) {
      const img = document.createElement("img");
      img.src = URL.createObjectURL(blob);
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
      if (blob) window.open(URL.createObjectURL(blob), "_blank");
      else showToast("Archivo no disponible en este navegador");
    };
    attsDiv.appendChild(row);
  }

  document.getElementById("detTitle").onchange = (e) => {
    const v = e.target.value.trim();
    if (v) { task.title = v; touchEntity(task); saveState(); renderTasks(); }
  };
  document.getElementById("detList").onchange = (e) => { task.listId = e.target.value; touchEntity(task); saveState(); renderAll(); };
  document.getElementById("newStepInp").onkeydown = (e) => { if (e.key === "Enter") addStep(task.id); };
  document.getElementById("detMyDay").onchange = (e) => { task.myDay = e.target.checked ? todayStr() : null; touchEntity(task); saveState(); renderAll(); };
  document.getElementById("detImp").onchange = (e) => { task.important = e.target.checked; touchEntity(task); saveState(); renderAll(); };
  document.getElementById("detPriority").onchange = (e) => { task.priority = parseInt(e.target.value, 10) || 0; touchEntity(task); saveState(); renderAll(); };
  document.getElementById("detDue").onchange = (e) => { task.dueDate = strToEpochDay(e.target.value); touchEntity(task); saveState(); renderAll(); };
  document.getElementById("detRem").onchange = async (e) => {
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
}
