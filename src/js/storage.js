const STORAGE_KEY = "taskgp_web_v1";
const TASKGP_DB_NAME = "taskgp_db";
const TASKGP_DB_VERSION = 3;
const TASKGP_CHANNEL_NAME = "taskgp";
const META_KEYS = ["deviceId", "theme", "soundEnabled", "clickSoundEnabled", "digestEnabled", "digestTime", "hlcLastMs", "hlcLastCnt", "syncMeta", "templates", "listTemplates", "compactMode", "pomodoroStats", "lastWeeklyReview"];

function _upgradeStoreItems(tx, storeName, transform) {
  const store = tx.objectStore(storeName);
  store.openCursor().onsuccess = (ev) => {
    const cursor = ev.target.result;
    if (!cursor) return;
    cursor.update(transform(cursor.value));
    cursor.continue();
  };
}

const DB_MIGRATIONS = [
  {
    version: 1,
    upgrade(db) {
      if (!db.objectStoreNames.contains("lists")) db.createObjectStore("lists", { keyPath: "id" });
      if (!db.objectStoreNames.contains("tasks")) db.createObjectStore("tasks", { keyPath: "id" });
      if (!db.objectStoreNames.contains("steps")) db.createObjectStore("steps", { keyPath: "id" });
      if (!db.objectStoreNames.contains("attachments_meta")) db.createObjectStore("attachments_meta", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    }
  },
  {
    version: 2,
    upgrade(db, tx) {
      if (!db.objectStoreNames.contains("tags")) db.createObjectStore("tags", { keyPath: "id" });
      if (!db.objectStoreNames.contains("task_tags")) db.createObjectStore("task_tags", { keyPath: ["taskId", "tagId"] });
      if (!db.objectStoreNames.contains("saved_views")) db.createObjectStore("saved_views", { keyPath: "id" });
      _upgradeStoreItems(tx, "lists", (l) => ({ ...l, hlc: l.hlc || "" }));
      _upgradeStoreItems(tx, "tasks", (t) => ({
        ...t,
        priority: t.priority ?? 0,
        repeatFromCompletion: !!t.repeatFromCompletion,
        repeatSourceId: t.repeatSourceId ?? null,
        hlc: t.hlc || "",
      }));
      _upgradeStoreItems(tx, "steps", (s) => ({ ...s, hlc: s.hlc || "" }));
      _upgradeStoreItems(tx, "attachments_meta", (a) => ({ ...a, hlc: a.hlc || "" }));
    }
  },
  {
    version: 3,
    upgrade(db) {
      if (!db.objectStoreNames.contains("list_groups")) db.createObjectStore("list_groups", { keyPath: "id" });
    }
  }
];

let _taskDb = null;
let _storageMode = "indexeddb";
let _storagePersisted = null;
let _saveTimer = null;
let _flushQueue = Promise.resolve();
let _broadcast = null;
let _fallbackToastShown = false;
const _tabInstanceId = (typeof crypto !== "undefined" && crypto.randomUUID)
  ? crypto.randomUUID()
  : ("tab-" + Math.random().toString(36).slice(2) + Date.now());

const _persisted = {
  list_groups: new Map(),
  lists: new Map(),
  tasks: new Map(),
  steps: new Map(),
  attachments_meta: new Map(),
  tags: new Map(),
  task_tags: new Map(),
  saved_views: new Map(),
  meta: new Map(),
};

// ---- IndexedDB for attachments ----
function openAttDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("taskgp_attachments_db", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("files", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function putAttachmentBlob(id, blob) {
  const db = await openAttDB();
  return new Promise((res, rej) => {
    const tx = db.transaction("files", "readwrite");
    tx.objectStore("files").put({ id, blob });
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
async function getAttachmentBlob(id) {
  const db = await openAttDB();
  return new Promise((res) => {
    const tx = db.transaction("files", "readonly");
    const req = tx.objectStore("files").get(id);
    req.onsuccess = () => res(req.result ? req.result.blob : null);
    req.onerror = () => res(null);
  });
}
async function deleteAttachmentBlob(id) {
  const db = await openAttDB();
  return new Promise((res) => {
    const tx = db.transaction("files", "readwrite");
    tx.objectStore("files").delete(id);
    tx.oncomplete = () => res();
    tx.onerror = () => res();
    tx.onabort = () => res();
  });
}

function createDefaultState() {
  const t = nowMs();
  const defListId = uid();
  return {
    deviceId: "web-" + uid().slice(0, 6),
    theme: "system",
    soundEnabled: true,
    clickSoundEnabled: true,
    digestEnabled: false,
    digestTime: "09:00",
    hlcLastMs: 0,
    hlcLastCnt: 0,
    syncMeta: {
      lastExportedAt: 0,
      lastFullExportAt: 0,
      lastSyncAt: {},
      pendingGhostPrune: false,
      pendingGhostPruneSince: 0,
      pendingGhostPruneFirstEmptyAt: 0,
      autoIntervalMs: 0,
      lastStatus: null,
    },
    listGroups: [],
    lists: [{ id: defListId, name: "Tareas", color: hexToAndroidInt("#265396"), icon: "list", groupId: null, position: t, updatedAt: t, hlc: "", deleted: false }],
    tasks: [],
    steps: [],
    attachments: [],
    tags: [],
    taskTags: [],
    savedViews: [],
    templates: [],
    listTemplates: [],
    compactMode: false,
    lastWeeklyReview: null,
    pomodoroStats: { date: "", count: 0 }
  };
}

function normalizeLoadedState(parsed) {
  const base = createDefaultState();
  const out = { ...base, ...parsed };
  out.listGroups = (Array.isArray(out.listGroups) ? out.listGroups : []).map(g => ({
    ...g,
    color: g.color ?? hexToAndroidInt("#2564CF"),
    icon: g.icon || "folder",
    hlc: g.hlc || ""
  }));
  out.templates = Array.isArray(out.templates) ? out.templates : [];
  out.listTemplates = Array.isArray(out.listTemplates) ? out.listTemplates : [];
  out.compactMode = !!out.compactMode;
  out.lastWeeklyReview = out.lastWeeklyReview || null;
  out.pomodoroStats = (out.pomodoroStats && typeof out.pomodoroStats === "object") ? out.pomodoroStats : { date: "", count: 0 };
  out.lists = (Array.isArray(out.lists) ? out.lists : []).map(l => ({ ...l, hlc: l.hlc || "" }));
  out.tasks = (Array.isArray(out.tasks) ? out.tasks : []).map(t => ({
    ...t,
    priority: t.priority ?? 0,
    repeatFromCompletion: !!t.repeatFromCompletion,
    repeatSourceId: t.repeatSourceId ?? null,
    estimatedMinutes: t.estimatedMinutes ?? null,
    timeSpentMinutes: t.timeSpentMinutes ?? 0,
    hlc: t.hlc || "",
  }));
  out.steps = (Array.isArray(out.steps) ? out.steps : []).map(s => ({ ...s, hlc: s.hlc || "" }));
  out.attachments = (Array.isArray(out.attachments) ? out.attachments : []).map(a => ({ ...a, hlc: a.hlc || "" }));
  out.tags = (Array.isArray(out.tags) ? out.tags : []).map(tg => ({ ...tg, hlc: tg.hlc || "" }));
  out.taskTags = (Array.isArray(out.taskTags) ? out.taskTags : []).map(tt => ({ ...tt, hlc: tt.hlc || "" }));
  out.savedViews = (Array.isArray(out.savedViews) ? out.savedViews : []).map(sv => ({ ...sv, hlc: sv.hlc || "" }));
  out.soundEnabled = out.soundEnabled ?? true;
  out.clickSoundEnabled = out.clickSoundEnabled ?? true;
  out.theme = out.theme || "system";
  out.digestEnabled = out.digestEnabled ?? false;
  out.digestTime = out.digestTime || "09:00";
  out.deviceId = out.deviceId || base.deviceId;
  return out;
}

function loadState() {
  if (typeof localStorage !== "undefined") {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        return normalizeLoadedState(JSON.parse(raw));
      } catch {}
    }
  }
  return createDefaultState();
}

function _reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function _txToPromise(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
    tx.onerror = () => reject(tx.error || new Error("Transaction error"));
  });
}

function openTaskDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB no disponible"));
      return;
    }
    let req;
    try {
      req = indexedDB.open(TASKGP_DB_NAME, TASKGP_DB_VERSION);
    } catch (e) {
      reject(e);
      return;
    }
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      const oldV = ev.oldVersion || 0;
      const newV = ev.newVersion || TASKGP_DB_VERSION;
      for (const m of DB_MIGRATIONS) {
        if (m.version > oldV && m.version <= newV) {
          m.upgrade(db, req.transaction);
        }
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        if (_taskDb === db) _taskDb = null;
        if (typeof showUpdateBanner === "function") {
          showUpdateBanner("Hay cambios en otra pestaña — recargar", () => location.reload());
        }
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error("Error abriendo IndexedDB"));
    req.onblocked = () => reject(new Error("IndexedDB bloqueada por otra pestaña"));
  });
}

function _taskTagKey(tt) { return `${tt.taskId}\u0000${tt.tagId}`; }

function _recordPersistedSignatures(st) {
  _persisted.list_groups.clear();
  _persisted.list_groups.clear();
  _persisted.lists.clear();
  _persisted.tasks.clear();
  _persisted.steps.clear();
  _persisted.attachments_meta.clear();
  _persisted.tags.clear();
  _persisted.task_tags.clear();
  _persisted.saved_views.clear();
  _persisted.meta.clear();
  for (const item of (st.listGroups || [])) _persisted.list_groups.set(item.id, JSON.stringify(item));
  for (const item of st.lists) _persisted.lists.set(item.id, JSON.stringify(item));
  for (const item of st.tasks) _persisted.tasks.set(item.id, JSON.stringify(item));
  for (const item of st.steps) _persisted.steps.set(item.id, JSON.stringify(item));
  for (const item of st.attachments) _persisted.attachments_meta.set(item.id, JSON.stringify(item));
  for (const item of st.tags) _persisted.tags.set(item.id, JSON.stringify(item));
  for (const item of st.taskTags) _persisted.task_tags.set(_taskTagKey(item), JSON.stringify(item));
  for (const item of st.savedViews) _persisted.saved_views.set(item.id, JSON.stringify(item));
  for (const k of META_KEYS) _persisted.meta.set(k, JSON.stringify({ key: k, value: st[k] }));
}

async function _readAllFromTaskDb(db) {
  const tx = db.transaction(["list_groups", "lists", "tasks", "steps", "attachments_meta", "tags", "task_tags", "saved_views", "meta"], "readonly");
  const [listGroups, lists, tasks, steps, attachments, tags, taskTags, savedViews, metaRows] = await Promise.all([
    _reqToPromise(tx.objectStore("list_groups").getAll()),
    _reqToPromise(tx.objectStore("lists").getAll()),
    _reqToPromise(tx.objectStore("tasks").getAll()),
    _reqToPromise(tx.objectStore("steps").getAll()),
    _reqToPromise(tx.objectStore("attachments_meta").getAll()),
    _reqToPromise(tx.objectStore("tags").getAll()),
    _reqToPromise(tx.objectStore("task_tags").getAll()),
    _reqToPromise(tx.objectStore("saved_views").getAll()),
    _reqToPromise(tx.objectStore("meta").getAll()),
  ]);
  const metaMap = new Map(metaRows.map(r => [r.key, r.value]));
  return { listGroups, lists, tasks, steps, attachments, tags, taskTags, savedViews, metaMap };
}

async function _verifyMigrationCounts(db, expected) {
  const tx = db.transaction(["lists", "tasks", "steps", "attachments_meta", "tags", "task_tags", "saved_views"], "readonly");
  const [cLists, cTasks, cSteps, cAtts, cTags, cTaskTags, cViews] = await Promise.all([
    _reqToPromise(tx.objectStore("lists").count()),
    _reqToPromise(tx.objectStore("tasks").count()),
    _reqToPromise(tx.objectStore("steps").count()),
    _reqToPromise(tx.objectStore("attachments_meta").count()),
    _reqToPromise(tx.objectStore("tags").count()),
    _reqToPromise(tx.objectStore("task_tags").count()),
    _reqToPromise(tx.objectStore("saved_views").count()),
  ]);
  return {
    ok: cLists === expected.lists &&
      cTasks === expected.tasks &&
      cSteps === expected.steps &&
      cAtts === expected.attachments &&
      cTags === expected.tags &&
      cTaskTags === expected.taskTags &&
      cViews === expected.savedViews,
    counts: { lists: cLists, tasks: cTasks, steps: cSteps, attachments: cAtts, tags: cTags, taskTags: cTaskTags, savedViews: cViews }
  };
}

async function _migrateFromLocalStorage(db, rawLs) {
  const parsed = normalizeLoadedState(JSON.parse(rawLs));
  const tx = db.transaction(["lists", "tasks", "steps", "attachments_meta", "tags", "task_tags", "saved_views", "meta"], "readwrite");
  const lStore = tx.objectStore("lists");
  const tStore = tx.objectStore("tasks");
  const sStore = tx.objectStore("steps");
  const aStore = tx.objectStore("attachments_meta");
  const tgStore = tx.objectStore("tags");
  const ttStore = tx.objectStore("task_tags");
  const svStore = tx.objectStore("saved_views");
  const mStore = tx.objectStore("meta");
  for (const l of parsed.lists) lStore.put(l);
  for (const t of parsed.tasks) tStore.put(t);
  for (const s of parsed.steps) sStore.put(s);
  for (const a of parsed.attachments) aStore.put(a);
  for (const tg of parsed.tags) tgStore.put(tg);
  for (const tt of parsed.taskTags) ttStore.put(tt);
  for (const sv of parsed.savedViews) svStore.put(sv);
  for (const k of META_KEYS) mStore.put({ key: k, value: parsed[k] });
  await _txToPromise(tx);

  const check = await _verifyMigrationCounts(db, {
    lists: parsed.lists.length,
    tasks: parsed.tasks.length,
    steps: parsed.steps.length,
    attachments: parsed.attachments.length,
    tags: parsed.tags.length,
    taskTags: parsed.taskTags.length,
    savedViews: parsed.savedViews.length,
  });
  if (!check.ok) {
    throw new Error("La verificación de recuentos tras la migración falló");
  }

  const markTx = db.transaction(["meta"], "readwrite");
  markTx.objectStore("meta").put({
    key: "migration_v1",
    value: { migratedAt: nowMs(), counts: check.counts }
  });
  await _txToPromise(markTx);

  if (typeof localStorage !== "undefined") {
    localStorage.setItem(`${STORAGE_KEY}_backup_${nowMs()}`, rawLs);
    localStorage.removeItem(STORAGE_KEY);
  }
  return parsed;
}

function _setupBroadcastChannel() {
  if (_broadcast || typeof BroadcastChannel === "undefined") return;
  try {
    _broadcast = new BroadcastChannel(TASKGP_CHANNEL_NAME);
    _broadcast.onmessage = (ev) => {
      if (ev.data && ev.data.type === "state_updated" && ev.data.senderId !== _tabInstanceId) {
        if (typeof showUpdateBanner === "function") {
          showUpdateBanner("Hay cambios en otra pestaña — recargar", () => location.reload());
        }
      }
    };
  } catch {}
}

async function requestPersistentStorage() {
  if (typeof navigator === "undefined" || !navigator.storage || !navigator.storage.persist) {
    _storagePersisted = null;
    return null;
  }
  try {
    const granted = await navigator.storage.persist();
    _storagePersisted = !!granted;
    return _storagePersisted;
  } catch {
    _storagePersisted = false;
    return false;
  }
}

function getStorageMode() { return _storageMode; }
function getStoragePersisted() { return _storagePersisted; }

async function initStorage() {
  _setupBroadcastChannel();
  _persisted.list_groups.clear();
  _persisted.list_groups.clear();
  _persisted.lists.clear();
  _persisted.tasks.clear();
  _persisted.steps.clear();
  _persisted.attachments_meta.clear();
  _persisted.tags.clear();
  _persisted.task_tags.clear();
  _persisted.saved_views.clear();
  _persisted.meta.clear();

  try {
    _taskDb = await openTaskDb();
    _storageMode = "indexeddb";
    const { listGroups, lists, tasks, steps, attachments, tags, taskTags, savedViews, metaMap } = await _readAllFromTaskDb(_taskDb);
    const rawLs = (typeof localStorage !== "undefined") ? localStorage.getItem(STORAGE_KEY) : null;
    const migrationMeta = metaMap.get("migration_v1");
    const isDbEmpty = listGroups.length === 0 && lists.length === 0 && tasks.length === 0 && steps.length === 0 && attachments.length === 0 && tags.length === 0 && taskTags.length === 0 && savedViews.length === 0 && !migrationMeta;

    if (rawLs && !migrationMeta && (isDbEmpty || (listGroups.length + lists.length + tasks.length + steps.length + attachments.length + tags.length + taskTags.length + savedViews.length) > 0)) {
      state = await _migrateFromLocalStorage(_taskDb, rawLs);
      _recordPersistedSignatures(state);
    } else if (isDbEmpty) {
      state = createDefaultState();
      await _doFlushState();
    } else {
      const assembled = {
        listGroups,
        lists,
        tasks,
        steps,
        attachments,
        tags,
        taskTags,
        savedViews,
      };
      for (const k of META_KEYS) {
        if (metaMap.has(k)) assembled[k] = metaMap.get(k);
      }
      state = normalizeLoadedState(assembled);
      _recordPersistedSignatures(state);
    }
    await requestPersistentStorage();
    return state;
  } catch {
    _taskDb = null;
    _storageMode = "localStorage";
    state = loadState();
    if (!_fallbackToastShown && typeof showToast === "function" && typeof document !== "undefined") {
      _fallbackToastShown = true;
      showToast("IndexedDB no disponible; usando almacenamiento local");
    }
    return state;
  }
}

function _computeStoreDiff(storeName, items, keyOrFn, prevMap) {
  const puts = [];
  const deletes = [];
  const nextSigs = new Map();
  const getSigKey = typeof keyOrFn === "function" ? (it) => _taskTagKey(it) : (it) => it[keyOrFn];
  const getDeleteKey = typeof keyOrFn === "function" ? keyOrFn : (k) => k;
  const prevKeysMap = new Map();
  for (const item of items) {
    const sigKey = getSigKey(item);
    const sig = JSON.stringify(item);
    nextSigs.set(sigKey, sig);
    if (prevMap.get(sigKey) !== sig) {
      puts.push(item);
    }
    if (typeof keyOrFn === "function") prevKeysMap.set(sigKey, keyOrFn(item));
  }
  for (const prevId of prevMap.keys()) {
    if (!nextSigs.has(prevId)) {
      if (typeof keyOrFn === "function") {
        const [taskId, tagId] = prevId.split("\u0000");
        deletes.push([taskId, tagId]);
      } else {
        deletes.push(getDeleteKey(prevId));
      }
    }
  }
  return { storeName, puts, deletes, nextSigs };
}

async function _doFlushState() {
  if (_storageMode === "localStorage" || !_taskDb) {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
    if (_broadcast) _broadcast.postMessage({ type: "state_updated", senderId: _tabInstanceId });
    return false;
  }

  const metaItems = META_KEYS.map(k => ({ key: k, value: state[k] }));
  const diffs = [
    _computeStoreDiff("list_groups", state.listGroups || [], "id", _persisted.list_groups),
    _computeStoreDiff("lists", state.lists, "id", _persisted.lists),
    _computeStoreDiff("tasks", state.tasks, "id", _persisted.tasks),
    _computeStoreDiff("steps", state.steps, "id", _persisted.steps),
    _computeStoreDiff("attachments_meta", state.attachments, "id", _persisted.attachments_meta),
    _computeStoreDiff("tags", state.tags, "id", _persisted.tags),
    _computeStoreDiff("task_tags", state.taskTags, (tt) => [tt.taskId, tt.tagId], _persisted.task_tags),
    _computeStoreDiff("saved_views", state.savedViews, "id", _persisted.saved_views),
    _computeStoreDiff("meta", metaItems, "key", _persisted.meta),
  ].filter(d => d.puts.length > 0 || d.deletes.length > 0);

  if (diffs.length === 0) return false;

  const storeNames = diffs.map(d => d.storeName);
  const tx = _taskDb.transaction(storeNames, "readwrite");
  for (const d of diffs) {
    const store = tx.objectStore(d.storeName);
    for (const item of d.puts) store.put(item);
    for (const delId of d.deletes) store.delete(delId);
  }
  await _txToPromise(tx);

  for (const d of diffs) {
    _persisted[d.storeName] = d.nextSigs;
  }
  if (_broadcast) _broadcast.postMessage({ type: "state_updated", senderId: _tabInstanceId });
  return true;
}

function saveState() {
  if (_storageMode === "localStorage") {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
    if (_broadcast) _broadcast.postMessage({ type: "state_updated", senderId: _tabInstanceId });
    return;
  }
  clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => { flushState(); }, 300);
}

function flushState() {
  clearTimeout(_saveTimer);
  _saveTimer = null;
  _flushQueue = _flushQueue.then(() => _doFlushState()).catch(() => {});
  return _flushQueue;
}

async function saveSyncDirHandle(handle) {
  if (!_taskDb || _storageMode !== "indexeddb") return;
  const tx = _taskDb.transaction(["meta"], "readwrite");
  tx.objectStore("meta").put({ key: "sync_dir_handle", value: handle });
  await _txToPromise(tx);
}

async function loadSyncDirHandle() {
  if (!_taskDb || _storageMode !== "indexeddb") return null;
  const tx = _taskDb.transaction(["meta"], "readonly");
  const row = await _reqToPromise(tx.objectStore("meta").get("sync_dir_handle"));
  return row ? row.value : null;
}

function closeStorage() {
  clearTimeout(_saveTimer);
  _saveTimer = null;
  if (_broadcast) {
    try { _broadcast.close(); } catch {}
    _broadcast = null;
  }
  if (_taskDb) {
    try { _taskDb.close(); } catch {}
    _taskDb = null;
  }
}

if (typeof module !== "undefined") {
  module.exports = {
    STORAGE_KEY,
    TASKGP_DB_NAME,
    TASKGP_DB_VERSION,
    DB_MIGRATIONS,
    initStorage,
    closeStorage,
    loadState,
    saveState,
    flushState,
    createDefaultState,
    normalizeLoadedState,
    getStorageMode,
    getStoragePersisted,
    requestPersistentStorage,
    saveSyncDirHandle,
    loadSyncDirHandle,
  };
}
