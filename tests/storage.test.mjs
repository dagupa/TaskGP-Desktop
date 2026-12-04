import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { IDBFactory } from "fake-indexeddb";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    key: (i) => Array.from(map.keys())[i] ?? null,
    get length() { return map.size; },
    _map: map,
  };
}

function loadFreshStorageEnv({ withIndexedDb = true } = {}) {
  const utilPath = path.join(desktopDir, "src", "js", "util.js");
  const storagePath = path.join(desktopDir, "src", "js", "storage.js");
  delete require.cache[utilPath];
  delete require.cache[storagePath];

  const util = require(utilPath);
  Object.assign(globalThis, util);
  globalThis.localStorage = createMemoryStorage();
  globalThis.state = {};
  if (withIndexedDb) {
    globalThis.indexedDB = new IDBFactory();
  } else {
    delete globalThis.indexedDB;
  }
  const storage = require(storagePath);
  return { storage, ls: globalThis.localStorage };
}

function makeLargeSnapshot(listCount = 40, taskCount = 500) {
  const lists = [];
  const tasks = [];
  const steps = [];
  const attachments = [];
  for (let i = 0; i < listCount; i++) {
    lists.push({
      id: `l_${i}`, name: `Lista ${i}`, color: -14265450, icon: "list",
      groupId: null, position: i + 1, updatedAt: 1000 + i, deleted: false,
    });
  }
  for (let i = 0; i < taskCount; i++) {
    const tid = `t_${i}`;
    tasks.push({
      id: tid, listId: `l_${i % listCount}`, title: `Tarea ${i}`, note: "",
      dueDate: null, reminderAt: null, important: i % 5 === 0, myDay: null,
      repeatRule: null, completedAt: null, position: i + 1, updatedAt: 2000 + i, deleted: false,
    });
    if (i % 2 === 0) {
      steps.push({ id: `s_${i}`, taskId: tid, title: `Paso ${i}`, done: false, position: 1, updatedAt: 2000 + i, deleted: false });
    }
    if (i % 10 === 0) {
      attachments.push({ id: `a_${i}`, taskId: tid, fileName: `f_${i}.txt`, mimeType: "text/plain", hash: "", updatedAt: 2000 + i, deleted: false });
    }
  }
  return {
    deviceId: "web-mig",
    theme: "dark",
    soundEnabled: false,
    clickSoundEnabled: true,
    digestEnabled: true,
    digestTime: "08:30",
    lists, tasks, steps, attachments,
  };
}

test("migrates 500 tasks, 40 lists, steps and attachments from localStorage without data loss and keeps backup", async () => {
  const { storage, ls } = loadFreshStorageEnv({ withIndexedDb: true });
  try {
    const sample = makeLargeSnapshot(40, 500);
    ls.setItem(storage.STORAGE_KEY, JSON.stringify(sample));

    const loaded = await storage.initStorage();
    assert.equal(storage.getStorageMode(), "indexeddb");
    assert.equal(loaded.lists.length, 40);
    assert.equal(loaded.tasks.length, 500);
    assert.equal(loaded.steps.length, 250);
    assert.equal(loaded.attachments.length, 50);
    assert.equal(loaded.theme, "dark");
    assert.equal(loaded.digestTime, "08:30");

    // Original eliminado solo tras verificar; backup conservado
    assert.equal(ls.getItem(storage.STORAGE_KEY), null);
    const backupKey = Array.from(ls._map.keys()).find((k) => k.startsWith(`${storage.STORAGE_KEY}_backup_`));
    assert.ok(backupKey, "Backup key must exist in localStorage");
    assert.equal(JSON.parse(ls.getItem(backupKey)).tasks.length, 500);
  } finally {
    storage.closeStorage();
  }
});

test("dirty tracking writes only the modified task in a single transaction", async () => {
  const { storage, ls } = loadFreshStorageEnv({ withIndexedDb: true });
  const sample = makeLargeSnapshot(40, 500);
  ls.setItem(storage.STORAGE_KEY, JSON.stringify(sample));
  await storage.initStorage();

  const calls = [];
  const tempDb = await new Promise((res, rej) => {
    const r = globalThis.indexedDB.open(storage.TASKGP_DB_NAME, storage.TASKGP_DB_VERSION);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const dbProto = Object.getPrototypeOf(tempDb);
  tempDb.close();
  const realTransaction = dbProto.transaction;
  dbProto.transaction = function (storeNames, mode) {
    const tx = realTransaction.call(this, storeNames, mode);
    if (mode === "readwrite") {
      const puts = [];
      const origObjectStore = tx.objectStore.bind(tx);
      tx.objectStore = (name) => {
        const os = origObjectStore(name);
        const origPut = os.put.bind(os);
        os.put = (val) => { puts.push({ store: name, id: val.id || val.key }); return origPut(val); };
        return os;
      };
      calls.push({ stores: Array.isArray(storeNames) ? storeNames : [storeNames], puts });
    }
    return tx;
  };

  try {
    // Sin cambios -> 0 transacciones
    await storage.flushState();
    assert.equal(calls.length, 0);

    // Modificar 1 sola tarea -> 1 transacción solo sobre ["tasks"] con 1 único put
    globalThis.state.tasks[42].title = "Editada";
    globalThis.state.tasks[42].updatedAt = 999999;
    await storage.flushState();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].stores, ["tasks"]);
    assert.deepEqual(calls[0].puts, [{ store: "tasks", id: "t_42" }]);
  } finally {
    dbProto.transaction = realTransaction;
    storage.closeStorage();
  }
});

test("falls back to localStorage when IndexedDB is unavailable", async () => {
  const { storage, ls } = loadFreshStorageEnv({ withIndexedDb: false });
  try {
    const sample = makeLargeSnapshot(2, 5);
    ls.setItem(storage.STORAGE_KEY, JSON.stringify(sample));

    const loaded = await storage.initStorage();
    assert.equal(storage.getStorageMode(), "localStorage");
    assert.equal(loaded.tasks.length, 5);

    globalThis.state.tasks[0].title = "Fallback edit";
    storage.saveState();
    const persisted = JSON.parse(ls.getItem(storage.STORAGE_KEY));
    assert.equal(persisted.tasks[0].title, "Fallback edit");
  } finally {
    storage.closeStorage();
  }
});

test("interrupted migration retries without data loss or duplicates", async () => {
  const { storage, ls } = loadFreshStorageEnv({ withIndexedDb: true });
  try {
    const sample = makeLargeSnapshot(5, 20);
    ls.setItem(storage.STORAGE_KEY, JSON.stringify(sample));

    // Simulamos migración interrumpida: algunas listas y tareas ya escritas en taskgp_db, pero SIN migration_v1 en meta
    await new Promise((resolve, reject) => {
      const req = globalThis.indexedDB.open(storage.TASKGP_DB_NAME, storage.TASKGP_DB_VERSION);
      req.onupgradeneeded = () => {
        for (const m of storage.DB_MIGRATIONS) m.upgrade(req.result, req.transaction);
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(["lists", "tasks"], "readwrite");
        tx.objectStore("lists").put(sample.lists[0]);
        tx.objectStore("tasks").put(sample.tasks[0]);
        tx.objectStore("tasks").put(sample.tasks[1]);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const loaded = await storage.initStorage();
    assert.equal(loaded.lists.length, 5);
    assert.equal(loaded.tasks.length, 20);
    assert.equal(loaded.steps.length, 10);
    assert.equal(loaded.attachments.length, 2);
    assert.equal(ls.getItem(storage.STORAGE_KEY), null);
  } finally {
    storage.closeStorage();
  }
});

test("IndexedDB v1 to v2 migration preserves data and backfills priority, repeatSourceId and hlc", async () => {
  const { storage } = loadFreshStorageEnv({ withIndexedDb: true });
  try {
    await new Promise((resolve, reject) => {
      const req = globalThis.indexedDB.open(storage.TASKGP_DB_NAME, 1);
      req.onupgradeneeded = () => {
        storage.DB_MIGRATIONS[0].upgrade(req.result, req.transaction);
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(["lists", "tasks", "meta"], "readwrite");
        tx.objectStore("lists").put({ id: "l1", name: "Casa", color: -14265450, icon: "list", groupId: null, position: 1, updatedAt: 100, deleted: false });
        tx.objectStore("tasks").put({ id: "t1", listId: "l1", title: "Antigua", note: "", dueDate: null, reminderAt: null, important: false, myDay: null, repeatRule: null, completedAt: null, position: 1, updatedAt: 100, deleted: false });
        tx.objectStore("meta").put({ key: "migration_v1", value: { migratedAt: 100 } });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const loaded = await storage.initStorage();
    assert.equal(loaded.lists.length, 1);
    assert.equal(loaded.lists[0].hlc, "");
    assert.equal(loaded.tasks.length, 1);
    assert.equal(loaded.tasks[0].priority, 0);
    assert.equal(loaded.tasks[0].repeatFromCompletion, false);
    assert.equal(loaded.tasks[0].repeatSourceId, null);
    assert.equal(loaded.tasks[0].hlc, "");
    assert.deepEqual(loaded.tags, []);
    assert.deepEqual(loaded.taskTags, []);
    assert.deepEqual(loaded.savedViews, []);

    // Verificar que escribir tags, taskTags (clave compuesta) y savedViews funciona en v2
    globalThis.state.tags.push({ id: "tg1", name: "Trabajo", color: -14265450, updatedAt: 200, hlc: "", deleted: false });
    globalThis.state.taskTags.push({ taskId: "t1", tagId: "tg1", updatedAt: 200, hlc: "", deleted: false });
    globalThis.state.savedViews.push({ id: "sv1", name: "Alta", icon: "filter", listId: null, tagId: "tg1", priority: 3, dueFilter: "ALL", updatedAt: 200, hlc: "", deleted: false });
    await storage.flushState();
  } finally {
    storage.closeStorage();
  }
});
