const SNAPSHOT_VERSION = 2;
const TOMBSTONE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const FULL_SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const GHOST_PRUNE_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
const SOLO_CLEAR_MIN_ELAPSED_MS = 24 * 60 * 60 * 1000;

function isSyncFileName(name) {
  return (name.startsWith("todoclone-sync-") || name.startsWith("todoclone-inc-")) && name.endsWith(".json");
}

function encodeSnapshot({
  deviceId,
  listGroups = [],
  lists = [],
  tasks = [],
  steps = [],
  attachments = [],
  tags = [],
  taskTags = [],
  savedViews = [],
  templates = [],
  listTemplates = [],
  exportedAt = Date.now(),
  incremental = false,
  sinceMillis = 0,
  stale = false,
  lastWeeklyReview = null,
}) {
  const root = {
    version: SNAPSHOT_VERSION,
    deviceId,
    exportedAt,
  };
  if (incremental) {
    root.incremental = true;
    root.since = sinceMillis;
  }
  if (stale) {
    root.stale = true;
  }
  if (lastWeeklyReview) {
    root.lastWeeklyReview = lastWeeklyReview;
  }
  if (listGroups.length > 0) {
    root.listGroups = listGroups.map(g => ({
      id: g.id,
      name: g.name,
      color: g.color ?? -14326577,
      icon: g.icon || "folder",
      position: g.position ?? 0,
      updatedAt: g.updatedAt,
      hlc: g.hlc || "",
      deleted: !!g.deleted,
    }));
  }
  root.lists = lists.map(l => ({
    id: l.id,
    name: l.name,
    color: l.color,
    icon: l.icon || "list",
    groupId: l.groupId ?? null,
    position: l.position ?? 0,
    updatedAt: l.updatedAt,
    hlc: l.hlc || "",
    deleted: !!l.deleted,
  }));
  root.tasks = tasks.map(t => ({
    id: t.id,
    listId: t.listId,
    title: t.title,
    note: t.note || "",
    dueDate: t.dueDate ?? null,
    reminderAt: t.reminderAt ?? null,
    important: !!t.important,
    priority: t.priority ?? 0,
    myDay: t.myDay ?? null,
    repeatRule: t.repeatRule ?? null,
    repeatFromCompletion: !!t.repeatFromCompletion,
    repeatSourceId: t.repeatSourceId ?? null,
    estimatedMinutes: t.estimatedMinutes ?? null,
    timeSpentMinutes: t.timeSpentMinutes ?? 0,
    completedAt: t.completedAt ?? null,
    position: t.position ?? 0,
    updatedAt: t.updatedAt,
    hlc: t.hlc || "",
    deleted: !!t.deleted,
  }));
  root.steps = steps.map(s => ({
    id: s.id,
    taskId: s.taskId,
    title: s.title,
    done: !!s.done,
    position: s.position ?? 0,
    updatedAt: s.updatedAt,
    hlc: s.hlc || "",
    deleted: !!s.deleted,
  }));
  root.attachments = attachments.map(a => ({
    id: a.id,
    taskId: a.taskId,
    fileName: a.fileName,
    hash: a.hash || "",
    mimeType: a.mimeType || "*/*",
    updatedAt: a.updatedAt,
    hlc: a.hlc || "",
    deleted: !!a.deleted,
  }));
  root.tags = tags.map(tg => ({
    id: tg.id,
    name: tg.name,
    color: tg.color,
    updatedAt: tg.updatedAt,
    hlc: tg.hlc || "",
    deleted: !!tg.deleted,
  }));
  root.taskTags = taskTags.map(tt => ({
    taskId: tt.taskId,
    tagId: tt.tagId,
    updatedAt: tt.updatedAt,
    hlc: tt.hlc || "",
    deleted: !!tt.deleted,
  }));
  root.savedViews = savedViews.map(sv => ({
    id: sv.id,
    name: sv.name,
    icon: sv.icon || "filter",
    listId: sv.listId ?? null,
    tagId: sv.tagId ?? null,
    priority: sv.priority ?? null,
    dueFilter: sv.dueFilter || "ALL",
    updatedAt: sv.updatedAt,
    hlc: sv.hlc || "",
    deleted: !!sv.deleted,
  }));
  if (templates.length > 0) {
    root.templates = templates.map(tp => ({
      id: tp.id,
      title: tp.title,
      note: tp.note || "",
      important: !!tp.important,
      priority: tp.priority ?? 0,
      repeatRule: tp.repeatRule ?? null,
      repeatFromCompletion: !!tp.repeatFromCompletion,
      steps: Array.isArray(tp.steps) ? tp.steps : [],
      updatedAt: tp.updatedAt,
      hlc: tp.hlc || "",
      deleted: !!tp.deleted,
    }));
  }
  if (listTemplates.length > 0) {
    root.listTemplates = listTemplates.map(lt => ({
      id: lt.id,
      name: lt.name,
      color: lt.color ?? -14326577,
      icon: lt.icon || "list",
      tasks: Array.isArray(lt.tasks) ? lt.tasks : [],
      updatedAt: lt.updatedAt,
      hlc: lt.hlc || "",
      deleted: !!lt.deleted,
    }));
  }
  return JSON.stringify(root, null, 2);
}

function decodeSnapshot(jsonText) {
  const root = JSON.parse(jsonText);
  return {
    version: root.version || 1,
    deviceId: root.deviceId || "",
    exportedAt: root.exportedAt || 0,
    incremental: !!root.incremental,
    since: root.since || 0,
    stale: !!root.stale,
    listGroups: (root.listGroups || []).map(o => ({
      id: o.id,
      name: o.name,
      color: o.color ?? -14326577,
      icon: o.icon || "folder",
      position: o.position ?? 0,
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    lists: (root.lists || []).map(o => ({
      id: o.id,
      name: o.name,
      color: o.color ?? -14326577,
      icon: o.icon || "list",
      groupId: o.groupId ?? null,
      position: o.position ?? 0,
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    tasks: (root.tasks || []).map(o => ({
      id: o.id,
      listId: o.listId,
      title: o.title,
      note: o.note || "",
      dueDate: o.dueDate ?? null,
      reminderAt: o.reminderAt ?? null,
      important: !!o.important,
      priority: o.priority ?? 0,
      myDay: o.myDay ?? null,
      repeatRule: o.repeatRule ?? null,
      repeatFromCompletion: !!o.repeatFromCompletion,
      repeatSourceId: o.repeatSourceId ?? null,
      estimatedMinutes: o.estimatedMinutes ?? null,
      timeSpentMinutes: o.timeSpentMinutes ?? 0,
      completedAt: o.completedAt ?? null,
      position: o.position ?? 0,
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    steps: (root.steps || []).map(o => ({
      id: o.id,
      taskId: o.taskId,
      title: o.title,
      done: !!o.done,
      position: o.position ?? 0,
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    attachments: (root.attachments || []).map(o => ({
      id: o.id,
      taskId: o.taskId,
      fileName: o.fileName,
      hash: o.hash || "",
      mimeType: o.mimeType || "*/*",
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    tags: (root.tags || []).map(o => ({
      id: o.id,
      name: o.name,
      color: o.color ?? -14326577,
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    taskTags: (root.taskTags || []).map(o => ({
      taskId: o.taskId,
      tagId: o.tagId,
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    savedViews: (root.savedViews || []).map(o => ({
      id: o.id,
      name: o.name,
      icon: o.icon || "filter",
      listId: o.listId ?? null,
      tagId: o.tagId ?? null,
      priority: o.priority ?? null,
      dueFilter: o.dueFilter || "ALL",
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    templates: (root.templates || []).map(o => ({
      id: o.id,
      title: o.title,
      note: o.note || "",
      important: !!o.important,
      priority: o.priority ?? 0,
      repeatRule: o.repeatRule ?? null,
      repeatFromCompletion: !!o.repeatFromCompletion,
      steps: Array.isArray(o.steps) ? o.steps : [],
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    listTemplates: (root.listTemplates || []).map(o => ({
      id: o.id,
      name: o.name,
      color: o.color ?? -14326577,
      icon: o.icon || "list",
      tasks: Array.isArray(o.tasks) ? o.tasks : [],
      updatedAt: o.updatedAt,
      hlc: o.hlc || "",
      deleted: !!o.deleted,
    })),
    lastWeeklyReview: root.lastWeeklyReview || null,
  };
}

function shouldApplyRemote(localExists, localHlc, localUpdatedAt, remoteHlc, remoteUpdatedAt, staleMissingCutoff) {
  if (!localExists) {
    return staleMissingCutoff <= 0 || remoteUpdatedAt >= staleMissingCutoff;
  }
  return HlcClockEngine.isRemoteNewer(remoteHlc, remoteUpdatedAt, localHlc, localUpdatedAt);
}

function mergeSnapshotIntoState(stateObj, jsonText, { nowProvider = () => Date.now(), lastFullExportAt = 0, hlcObserveFn = () => {}, hlcTickFn = () => "", forceRestore = false } = {}) {
  const snapshot = decodeSnapshot(jsonText);
  const hasSyncedBefore = lastFullExportAt > 0;
  const staleMissingCutoff = (snapshot.stale && hasSyncedBefore && !forceRestore) ? (nowProvider() - TOMBSTONE_RETENTION_MS) : 0;

  // Restauración forzada (copia de seguridad): lo no borrado del snapshot gana siempre y se re-sella.
  const shouldApply = (localExists, local, remote) => {
    if (forceRestore && !remote.deleted) return true;
    return shouldApplyRemote(localExists, local?.hlc || "", local?.updatedAt || 0, remote.hlc, remote.updatedAt, staleMissingCutoff);
  };
  const restamp = (remote, local) => {
    if (forceRestore && local && !HlcClockEngine.isRemoteNewer(remote.hlc, remote.updatedAt, local.hlc || "", local.updatedAt || 0)) {
      return { ...remote, hlc: hlcTickFn(), updatedAt: Math.max(remote.updatedAt, nowProvider()) };
    }
    return remote;
  };

  stateObj.tags = stateObj.tags || [];
  stateObj.taskTags = stateObj.taskTags || [];
  stateObj.savedViews = stateObj.savedViews || [];
  stateObj.templates = stateObj.templates || [];
  stateObj.listTemplates = stateObj.listTemplates || [];

  let mergedLists = 0, mergedTasks = 0, mergedSteps = 0, mergedAttachments = 0;
  const deletedAttachmentCandidates = [];

  const mergeById = (arr, remoteItems, onApply) => {
    const map = new Map(arr.map((it, i) => [it.id, i]));
    let count = 0;
    for (const remote of remoteItems) {
      hlcObserveFn(remote.hlc);
      const idx = map.get(remote.id);
      const local = idx != null ? arr[idx] : null;
      if (shouldApply(local != null, local, remote)) {
        const stamped = restamp(remote, local);
        const stored = onApply ? onApply(stamped, local) : stamped;
        if (idx != null) arr[idx] = stored;
        else { arr.push(stored); map.set(remote.id, arr.length - 1); }
        count++;
      }
    }
    return count;
  };

  if (!Array.isArray(stateObj.listGroups)) stateObj.listGroups = [];
  mergeById(stateObj.listGroups, snapshot.listGroups || []);
  mergedLists = mergeById(stateObj.lists, snapshot.lists);
  mergedTasks = mergeById(stateObj.tasks, snapshot.tasks, (remote, local) => {
    const preservedCalendarId = local?.calendarEventId ?? remote.calendarEventId;
    return preservedCalendarId !== undefined ? { ...remote, calendarEventId: preservedCalendarId } : remote;
  });
  mergedSteps = mergeById(stateObj.steps, snapshot.steps);
  mergedAttachments = mergeById(stateObj.attachments, snapshot.attachments, (remote, local) => {
    if (remote.deleted && local && local.hash) deletedAttachmentCandidates.push(local);
    return remote;
  });
  mergeById(stateObj.tags, snapshot.tags);
  mergeById(stateObj.savedViews, snapshot.savedViews);
  mergeById(stateObj.templates, snapshot.templates || []);
  mergeById(stateObj.listTemplates, snapshot.listTemplates || []);
  if (snapshot.lastWeeklyReview && (!stateObj.lastWeeklyReview || snapshot.lastWeeklyReview > stateObj.lastWeeklyReview)) {
    stateObj.lastWeeklyReview = snapshot.lastWeeklyReview;
  }

  const ttMap = new Map(stateObj.taskTags.map((it, i) => [`${it.taskId}\u0000${it.tagId}`, i]));
  for (const remote of snapshot.taskTags) {
    hlcObserveFn(remote.hlc);
    const key = `${remote.taskId}\u0000${remote.tagId}`;
    const idx = ttMap.get(key);
    const local = idx != null ? stateObj.taskTags[idx] : null;
    if (shouldApply(local != null, local, remote)) {
      const stamped = restamp(remote, local);
      if (idx != null) stateObj.taskTags[idx] = stamped;
      else { stateObj.taskTags.push(stamped); ttMap.set(key, stateObj.taskTags.length - 1); }
    }
  }

  return { mergedLists, mergedTasks, mergedSteps, mergedAttachments, deletedAttachmentCandidates };
}

function purgeConfirmedTombstones(stateObj, lastFullExportAt, cutoffMillis) {
  if (!lastFullExportAt || lastFullExportAt <= 0) return 0;
  let purged = 0;
  const keep = (item) => {
    const shouldPurge = item.deleted && item.updatedAt < cutoffMillis && item.updatedAt <= lastFullExportAt;
    if (shouldPurge) purged++;
    return !shouldPurge;
  };
  stateObj.listGroups = (stateObj.listGroups || []).filter(keep);
  stateObj.lists = stateObj.lists.filter(keep);
  stateObj.tasks = stateObj.tasks.filter(keep);
  stateObj.steps = stateObj.steps.filter(keep);
  stateObj.attachments = stateObj.attachments.filter(keep);
  stateObj.tags = (stateObj.tags || []).filter(keep);
  stateObj.taskTags = (stateObj.taskTags || []).filter(keep);
  stateObj.savedViews = (stateObj.savedViews || []).filter(keep);
  stateObj.templates = (stateObj.templates || []).filter(keep);
  stateObj.listTemplates = (stateObj.listTemplates || []).filter(keep);
  return purged;
}

async function pruneStaleLocalGhosts(stateObj, store, myFullName, myIncName, { nowProvider = () => Date.now(), hlcTickFn = () => "" } = {}) {
  const allFiles = await store.listJsonFiles();
  const allOtherFiles = allFiles.filter(f => f !== myFullName && f !== myIncName);
  if (allOtherFiles.length === 0) return { status: "NoOtherDevices", prunedCount: 0, deletedAttachmentCandidates: [] };

  const remoteFullFiles = allOtherFiles.filter(f => f.startsWith("todoclone-sync-") && f.endsWith(".json"));
  if (remoteFullFiles.length === 0) return { status: "NoUsableReference", prunedCount: 0, deletedAttachmentCandidates: [] };

  const listIds = new Set();
  const taskIds = new Set();
  const stepIds = new Set();
  const attachmentIds = new Set();
  const tagIds = new Set();
  const taskTagKeys = new Set();
  const savedViewIds = new Set();
  let parsedRemoteFullCount = 0;

  for (const fileName of remoteFullFiles) {
    const raw = await store.read(fileName);
    if (!raw || !raw.trim()) continue;
    let snap;
    try { snap = decodeSnapshot(raw); } catch { continue; }
    parsedRemoteFullCount++;
    snap.lists.forEach(x => listIds.add(x.id));
    snap.tasks.forEach(x => taskIds.add(x.id));
    snap.steps.forEach(x => stepIds.add(x.id));
    snap.attachments.forEach(x => attachmentIds.add(x.id));
    snap.tags.forEach(x => tagIds.add(x.id));
    snap.taskTags.forEach(x => taskTagKeys.add(`${x.taskId}\u0000${x.tagId}`));
    snap.savedViews.forEach(x => savedViewIds.add(x.id));
  }
  if (parsedRemoteFullCount === 0) return { status: "NoUsableReference", prunedCount: 0, deletedAttachmentCandidates: [] };

  const markTs = nowProvider();
  const cutoff = markTs - TOMBSTONE_RETENTION_MS;
  const prunedTaskIds = new Set();
  const prunedTagIds = new Set();
  const prunedListIds = new Set();
  const deletedAttachmentCandidates = [];
  let pruned = 0;

  const markDeleted = (item) => {
    item.deleted = true;
    item.updatedAt = markTs;
    item.hlc = hlcTickFn();
    pruned++;
  };

  const markTaskDeletedWithChildren = (task) => {
    if (prunedTaskIds.has(task.id)) return;
    prunedTaskIds.add(task.id);
    markDeleted(task);
    for (const s of stateObj.steps) {
      if (!s.deleted && s.taskId === task.id) markDeleted(s);
    }
    for (const a of stateObj.attachments) {
      if (!a.deleted && a.taskId === task.id) {
        if (a.hash) deletedAttachmentCandidates.push(a);
        markDeleted(a);
      }
    }
    for (const tt of (stateObj.taskTags || [])) {
      if (!tt.deleted && tt.taskId === task.id) markDeleted(tt);
    }
  };

  for (const l of stateObj.lists) {
    if (!l.deleted && l.updatedAt < cutoff && !listIds.has(l.id)) {
      prunedListIds.add(l.id);
      markDeleted(l);
    }
  }

  if (prunedListIds.size > 0) {
    let defaultListIdCache = null;
    const resolveDefaultListId = () => {
      if (defaultListIdCache) return defaultListIdCache;
      const active = stateObj.lists.filter(l => !l.deleted).sort((a, b) => (a.position || 0) - (b.position || 0));
      if (active.length) { defaultListIdCache = active[0].id; return defaultListIdCache; }
      const def = { id: uid(), name: "Tareas", color: -14265450, icon: "list", groupId: null, position: markTs, updatedAt: markTs, hlc: hlcTickFn(), deleted: false };
      stateObj.lists.push(def);
      defaultListIdCache = def.id;
      return defaultListIdCache;
    };
    for (const t of stateObj.tasks) {
      if (t.deleted || !prunedListIds.has(t.listId)) continue;
      if (t.updatedAt < cutoff && !taskIds.has(t.id)) {
        markTaskDeletedWithChildren(t);
      } else {
        t.listId = resolveDefaultListId();
        t.updatedAt = markTs;
        t.hlc = hlcTickFn();
      }
    }
  }

  for (const t of stateObj.tasks) {
    if (!t.deleted && !prunedTaskIds.has(t.id) && t.updatedAt < cutoff && !taskIds.has(t.id)) {
      markTaskDeletedWithChildren(t);
    }
  }
  for (const s of stateObj.steps) {
    if (!s.deleted && !prunedTaskIds.has(s.taskId) && s.updatedAt < cutoff && !stepIds.has(s.id)) markDeleted(s);
  }
  for (const a of stateObj.attachments) {
    if (!a.deleted && !prunedTaskIds.has(a.taskId) && a.updatedAt < cutoff && !attachmentIds.has(a.id)) {
      if (a.hash) deletedAttachmentCandidates.push(a);
      markDeleted(a);
    }
  }
  for (const tg of (stateObj.tags || [])) {
    if (!tg.deleted && tg.updatedAt < cutoff && !tagIds.has(tg.id)) {
      prunedTagIds.add(tg.id);
      markDeleted(tg);
      for (const tt of (stateObj.taskTags || [])) {
        if (!tt.deleted && tt.tagId === tg.id) markDeleted(tt);
      }
    }
  }
  for (const tt of (stateObj.taskTags || [])) {
    if (!tt.deleted && !prunedTaskIds.has(tt.taskId) && !prunedTagIds.has(tt.tagId) && tt.updatedAt < cutoff && !taskTagKeys.has(`${tt.taskId}\u0000${tt.tagId}`)) {
      markDeleted(tt);
    }
  }
  for (const sv of (stateObj.savedViews || [])) {
    if (!sv.deleted && sv.updatedAt < cutoff && !savedViewIds.has(sv.id)) markDeleted(sv);
  }

  return { status: "ExecutedWithReference", prunedCount: pruned, deletedAttachmentCandidates };
}

async function syncWithStore({
  stateObj,
  store,
  syncMeta,
  fullRecovery = false,
  nowProvider = () => Date.now(),
  hlcTickFn = () => "",
  hlcObserveFn = () => {},
  onAfterMerge = null,
}) {
  const deviceId = stateObj.deviceId;
  const myFullName = `todoclone-sync-${deviceId}.json`;
  const myIncName = `todoclone-inc-${deviceId}.json`;
  syncMeta.lastSyncAt = syncMeta.lastSyncAt || {};

  const exportTs = nowProvider();
  const isStaleExport = syncMeta.lastExportedAt > 0 && (exportTs - syncMeta.lastExportedAt) > TOMBSTONE_RETENTION_MS;
  if (isStaleExport && !syncMeta.pendingGhostPrune) {
    syncMeta.pendingGhostPrune = true;
    syncMeta.pendingGhostPruneSince = exportTs;
  }

  let mergedLists = 0, mergedTasks = 0, mergedSteps = 0, mergedAttachments = 0, failedRemoteFiles = 0;
  const allDeletedAttachmentCandidates = [];

  for (const fileName of await store.listJsonFiles()) {
    if (fileName === myFullName || fileName === myIncName) continue;
    const raw = await store.read(fileName);
    if (!raw || !raw.trim()) continue;
    const lastRemoteTs = syncMeta.lastSyncAt[fileName] || 0;
    let exportedAt = 0;
    try { exportedAt = JSON.parse(raw).exportedAt || 0; } catch {}
    if (!fullRecovery && exportedAt > 0 && exportedAt <= lastRemoteTs) continue;

    let res;
    try {
      res = mergeSnapshotIntoState(stateObj, raw, {
        nowProvider,
        lastFullExportAt: syncMeta.lastFullExportAt || 0,
        hlcObserveFn,
      });
    } catch (err) {
      if (err && (err.name === "AbortError" || err.isCancellation)) throw err;
      failedRemoteFiles++;
      continue;
    }
    mergedLists += res.mergedLists;
    mergedTasks += res.mergedTasks;
    mergedSteps += res.mergedSteps;
    mergedAttachments += res.mergedAttachments;
    allDeletedAttachmentCandidates.push(...res.deletedAttachmentCandidates);
    if (exportedAt > lastRemoteTs) syncMeta.lastSyncAt[fileName] = exportedAt;
  }

  if (onAfterMerge) await onAfterMerge();

  let pruneWarning = null;
  if (syncMeta.pendingGhostPrune && syncMeta.pendingGhostPruneSince > 0 && (exportTs - syncMeta.pendingGhostPruneSince) > GHOST_PRUNE_MAX_AGE_MS) {
    syncMeta.pendingGhostPrune = false;
    syncMeta.pendingGhostPruneSince = 0;
    syncMeta.pendingGhostPruneFirstEmptyAt = 0;
    pruneWarning = "Aviso: no se pudo reconciliar tras más de 60 días; se desactivó el modo de protección.";
  }

  let prunedStaleGhosts = 0;
  if (syncMeta.pendingGhostPrune) {
    const outcome = await pruneStaleLocalGhosts(stateObj, store, myFullName, myIncName, { nowProvider, hlcTickFn });
    allDeletedAttachmentCandidates.push(...outcome.deletedAttachmentCandidates);
    if (outcome.status === "ExecutedWithReference") {
      syncMeta.pendingGhostPrune = false;
      syncMeta.pendingGhostPruneSince = 0;
      syncMeta.pendingGhostPruneFirstEmptyAt = 0;
      prunedStaleGhosts = outcome.prunedCount;
    } else if (outcome.status === "NoOtherDevices") {
      const firstEmpty = syncMeta.pendingGhostPruneFirstEmptyAt || 0;
      if (firstEmpty <= 0) {
        syncMeta.pendingGhostPruneFirstEmptyAt = exportTs;
      } else if ((exportTs - firstEmpty) >= SOLO_CLEAR_MIN_ELAPSED_MS) {
        syncMeta.pendingGhostPrune = false;
        syncMeta.pendingGhostPruneSince = 0;
        syncMeta.pendingGhostPruneFirstEmptyAt = 0;
      }
    } else {
      syncMeta.pendingGhostPruneFirstEmptyAt = 0;
    }
  }

  const exportStale = isStaleExport || !!syncMeta.pendingGhostPrune;
  const lastFullExportAt = syncMeta.lastFullExportAt || 0;
  const needFullSnapshot = fullRecovery ||
    lastFullExportAt <= 0 ||
    !(await store.exists(myFullName)) ||
    (exportTs - lastFullExportAt) > FULL_SNAPSHOT_MAX_AGE_MS;

  if (needFullSnapshot) {
    await store.write(myFullName, encodeSnapshot({
      deviceId,
      listGroups: stateObj.listGroups || [],
      lists: stateObj.lists,
      tasks: stateObj.tasks,
      steps: stateObj.steps,
      attachments: stateObj.attachments,
      tags: stateObj.tags || [],
      taskTags: stateObj.taskTags || [],
      savedViews: stateObj.savedViews || [],
      templates: stateObj.templates || [],
      listTemplates: stateObj.listTemplates || [],
      exportedAt: exportTs,
      stale: exportStale,
      lastWeeklyReview: stateObj.lastWeeklyReview || null,
    }));
    await store.delete(myIncName);
    syncMeta.lastFullExportAt = exportTs;
    syncMeta.lastExportedAt = exportTs;
  } else {
    const since = lastFullExportAt - 1;
    await store.write(myIncName, encodeSnapshot({
      deviceId,
      listGroups: (stateObj.listGroups || []).filter(x => x.updatedAt > since),
      lists: stateObj.lists.filter(x => x.updatedAt > since),
      tasks: stateObj.tasks.filter(x => x.updatedAt > since),
      steps: stateObj.steps.filter(x => x.updatedAt > since),
      attachments: stateObj.attachments.filter(x => x.updatedAt > since),
      tags: (stateObj.tags || []).filter(x => x.updatedAt > since),
      taskTags: (stateObj.taskTags || []).filter(x => x.updatedAt > since),
      savedViews: (stateObj.savedViews || []).filter(x => x.updatedAt > since),
      templates: (stateObj.templates || []).filter(x => x.updatedAt > since),
      listTemplates: (stateObj.listTemplates || []).filter(x => x.updatedAt > since),
      exportedAt: exportTs,
      incremental: true,
      sinceMillis: since,
      stale: exportStale,
      lastWeeklyReview: stateObj.lastWeeklyReview || null,
    }));
    syncMeta.lastExportedAt = exportTs;
  }

  const purgedTombstones = purgeConfirmedTombstones(stateObj, syncMeta.lastFullExportAt, exportTs - TOMBSTONE_RETENTION_MS);

  const mergeWarning = failedRemoteFiles > 0
    ? `Aviso: ${failedRemoteFiles} archivo(s) remoto(s) no se pudieron leer o fusionar.`
    : null;
  const warning = [mergeWarning, pruneWarning].filter(Boolean).join("\n") || null;

  const result = {
    mergedLists,
    mergedTasks,
    mergedSteps,
    mergedAttachments,
    purgedTombstones,
    incremental: !needFullSnapshot,
    prunedStaleGhosts,
    failedRemoteFiles,
    warning,
    deletedAttachmentCandidates: allDeletedAttachmentCandidates,
  };
  syncMeta.lastStatus = {
    timestamp: exportTs,
    mergedLists,
    mergedTasks,
    mergedSteps,
    mergedAttachments,
    purgedTombstones,
    prunedStaleGhosts,
    failedRemoteFiles,
    warning,
    error: null,
  };
  return result;
}

if (typeof module !== "undefined") {
  module.exports = {
    SNAPSHOT_VERSION,
    TOMBSTONE_RETENTION_MS,
    FULL_SNAPSHOT_MAX_AGE_MS,
    GHOST_PRUNE_MAX_AGE_MS,
    SOLO_CLEAR_MIN_ELAPSED_MS,
    isSyncFileName,
    encodeSnapshot,
    decodeSnapshot,
    shouldApplyRemote,
    mergeSnapshotIntoState,
    purgeConfirmedTombstones,
    pruneStaleLocalGhosts,
    syncWithStore,
  };
}
