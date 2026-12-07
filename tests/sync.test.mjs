import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const jsDir = path.resolve(__dirname, "..", "src", "js");

const util = require(path.join(jsDir, "util.js"));
const hlc = require(path.join(jsDir, "hlc.js"));
Object.assign(globalThis, util, hlc);
const syncCore = require(path.join(jsDir, "sync-core.js"));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const BASE = 200 * DAY;

class InMemoryFolder {
  constructor() { this.files = new Map(); }
  async listJsonFiles() { return Array.from(this.files.keys()).filter(syncCore.isSyncFileName); }
  async exists(name) { return this.files.has(name); }
  async read(name) { return this.files.get(name) ?? null; }
  async write(name, content) { this.files.set(name, content); }
  async delete(name) { this.files.delete(name); }
}

function makeDevice(name, clockRef, folder) {
  const engine = new hlc.HlcClockEngine(`dev${name}`, 0, 0, () => clockRef.now);
  const stateObj = {
    deviceId: `dev${name}`,
    lists: [{ id: "l1", name: "Lista", color: -14265450, icon: "list", groupId: null, position: 1, updatedAt: BASE, hlc: "", deleted: false }],
    tasks: [],
    steps: [],
    attachments: [],
    tags: [],
    taskTags: [],
    savedViews: [],
  };
  const syncMeta = {
    lastExportedAt: 0,
    lastFullExportAt: 0,
    lastSyncAt: {},
    pendingGhostPrune: false,
    pendingGhostPruneSince: 0,
    pendingGhostPruneFirstEmptyAt: 0,
    lastStatus: null,
  };
  return {
    name,
    fullName: `todoclone-sync-dev${name}.json`,
    incName: `todoclone-inc-dev${name}.json`,
    state: stateObj,
    meta: syncMeta,
    addTask(id, title = id, listId = "l1") {
      stateObj.tasks.push({
        id, listId, title, note: "", dueDate: null, reminderAt: null,
        important: false, priority: 0, myDay: null, repeatRule: null,
        repeatFromCompletion: false, repeatSourceId: null, completedAt: null,
        position: 1, updatedAt: clockRef.now, hlc: engine.tick(), deleted: false,
      });
    },
    deleteTask(id) {
      const t = stateObj.tasks.find(x => x.id === id);
      t.deleted = true; t.updatedAt = clockRef.now; t.hlc = engine.tick();
    },
    task(id) { return stateObj.tasks.find(x => x.id === id) || null; },
    sync(fullRecovery = false) {
      return syncCore.syncWithStore({
        stateObj,
        store: folder,
        syncMeta,
        fullRecovery,
        nowProvider: () => clockRef.now,
        hlcTickFn: () => engine.tick(),
        hlcObserveFn: (r) => engine.observe(r),
      });
    },
  };
}

test("encodeSnapshot and decodeSnapshot support v2 fields and v1 backward compatibility", () => {
  const json = syncCore.encodeSnapshot({
    deviceId: "dev1",
    lists: [{ id: "l1", name: "Trabajo", color: -1, icon: "work", updatedAt: 100, hlc: "0000000000100-0000-dev1", deleted: false }],
    tasks: [{ id: "t1", listId: "l1", title: "Alta", priority: 3, repeatFromCompletion: true, repeatSourceId: "t0", updatedAt: 200, hlc: "0000000000200-0000-dev1", deleted: false }],
    tags: [{ id: "tg1", name: "Tag", color: -1, updatedAt: 100, hlc: "", deleted: false }],
    taskTags: [{ taskId: "t1", tagId: "tg1", updatedAt: 100, hlc: "", deleted: false }],
    savedViews: [{ id: "sv1", name: "Hoy", icon: "filter", dueFilter: "TODAY", updatedAt: 100, hlc: "", deleted: false }],
    exportedAt: 300,
    stale: true,
  });
  const dec = syncCore.decodeSnapshot(json);
  assert.equal(dec.version, 2);
  assert.equal(dec.stale, true);
  assert.equal(dec.tasks[0].priority, 3);
  assert.equal(dec.tasks[0].repeatFromCompletion, true);
  assert.equal(dec.tasks[0].repeatSourceId, "t0");
  assert.equal(dec.tags.length, 1);
  assert.equal(dec.taskTags.length, 1);
  assert.equal(dec.savedViews.length, 1);

  const v1 = JSON.stringify({
    version: 1, deviceId: "old", exportedAt: 50,
    lists: [{ id: "l1", name: "L", updatedAt: 50 }],
    tasks: [{ id: "t1", listId: "l1", title: "Old", updatedAt: 50 }],
    steps: [],
  });
  const decV1 = syncCore.decodeSnapshot(v1);
  assert.equal(decV1.tasks[0].priority, 0);
  assert.equal(decV1.tasks[0].repeatSourceId, null);
  assert.equal(decV1.tasks[0].hlc, "");
});

test("incremental sync keeps all changes since last_full_export_at and rewrites full after >7 days", async () => {
  const folder = new InMemoryFolder();
  const clock = { now: BASE };
  const a = makeDevice("A", clock, folder);
  const b = makeDevice("B", clock, folder);

  a.addTask("X");
  await a.sync();
  assert.ok(await folder.exists(a.fullName));
  assert.ok(!(await folder.exists(a.incName)));

  clock.now += HOUR;
  a.addTask("Y");
  const r2 = await a.sync();
  assert.equal(r2.incremental, true);
  assert.ok(await folder.exists(a.incName));

  clock.now += HOUR;
  await b.sync();
  assert.ok(b.task("X"));
  assert.ok(b.task("Y"));

  // >7 days -> rewrites full and deletes incremental
  clock.now += 8 * DAY;
  a.addTask("Z");
  const r3 = await a.sync();
  assert.equal(r3.incremental, false);
  assert.ok(!(await folder.exists(a.incName)));
});

test("stale device prunes purged ghosts, rescues recent tasks on deleted lists, handles corrupt/solo/60d and rethrows cancellation", async () => {
  const folder = new InMemoryFolder();
  const clock = { now: BASE };
  const a = makeDevice("A", clock, folder);
  const b = makeDevice("B", clock, folder);

  a.addTask("T_OLD", "Fantasma");
  await a.sync();
  await b.sync();

  // A deletes T_OLD, purges at day 32, rewrites without T_OLD at day 40
  clock.now = BASE + DAY;
  a.deleteTask("T_OLD");
  await a.sync();
  clock.now = BASE + 32 * DAY;
  await a.sync();
  clock.now = BASE + 40 * DAY;
  await a.sync();

  // Corrupt remote full snapshot -> pending_ghost_prune stays true, stale=true, warning recorded
  const validA = await folder.read(a.fullName);
  await folder.write(a.fullName, "{corrupt");
  const b1 = await b.sync();
  assert.equal(b1.prunedStaleGhosts, 0);
  assert.equal(b1.failedRemoteFiles, 1);
  assert.ok(b.meta.pendingGhostPrune);
  assert.equal(JSON.parse(await folder.read(b.fullName)).stale, true);

  // Valid snapshot arrives next day -> prunes T_OLD and clears pending_ghost_prune
  clock.now = BASE + 41 * DAY;
  await folder.write(a.fullName, validA);
  const b2 = await b.sync();
  assert.equal(b2.prunedStaleGhosts, 1);
  assert.equal(b.task("T_OLD").deleted, true);
  assert.equal(b.meta.pendingGhostPrune, false);

  // Cancellation error must be rethrown
  const badStore = {
    listJsonFiles: async () => ["todoclone-sync-devX.json"],
    exists: async () => true,
    read: async () => "{bad",
    write: async () => {},
    delete: async () => {},
  };
  const abortingMergeState = { ...b.state };
  await assert.rejects(
    () => syncCore.syncWithStore({
      stateObj: abortingMergeState,
      store: {
        ...badStore,
        read: async () => JSON.stringify({
          version: 2, exportedAt: 9999999999,
          lists: [], tasks: [{ id: "t_x", listId: "l1", title: "X", updatedAt: 100 }], steps: [],
        }),
      },
      syncMeta: { lastExportedAt: 0, lastFullExportAt: 0, lastSyncAt: {} },
      hlcObserveFn: () => { const e = new Error("aborted"); e.name = "AbortError"; throw e; },
    }),
    { name: "AbortError" }
  );
});

test("solo device waits 24h before clearing pending_ghost_prune and 60d cap clears with warning", async () => {
  const folder = new InMemoryFolder();
  const clock = { now: BASE };
  const b = makeDevice("B", clock, folder);
  b.addTask("T_SOLO");
  await b.sync();

  clock.now = BASE + 40 * DAY;
  await b.sync();
  assert.equal(b.meta.pendingGhostPrune, true);

  clock.now = BASE + 40 * DAY + HOUR;
  await b.sync();
  assert.equal(b.meta.pendingGhostPrune, true);

  clock.now = BASE + 41 * DAY;
  await b.sync();
  assert.equal(b.meta.pendingGhostPrune, false);
  assert.equal(b.task("T_SOLO").deleted, false);

  // 60d expiration
  await folder.write("todoclone-sync-devA.json", "{corrupt");
  b.meta.pendingGhostPrune = true;
  b.meta.pendingGhostPruneSince = BASE + 5 * DAY;
  clock.now = BASE + 70 * DAY;
  const expRes = await b.sync();
  assert.equal(b.meta.pendingGhostPrune, false);
  assert.ok(expRes.warning);
});

test("listGroups sync across full and incremental snapshots and prune/purge cleanly", async () => {
  const folder = new InMemoryFolder();
  const clock = { now: BASE };
  const a = makeDevice("A", clock, folder);
  const b = makeDevice("B", clock, folder);

  a.state.listGroups = [
    { id: "g1", name: "Trabajo", color: -14326577, icon: "folder", position: 1, updatedAt: clock.now, hlc: hlc.HlcClockEngine.format(clock.now, 0, "devA"), deleted: false },
  ];
  clock.now += 1;
  a.state.lists[0].groupId = "g1";
  a.state.lists[0].updatedAt = clock.now;
  a.state.lists[0].hlc = hlc.HlcClockEngine.format(clock.now, 0, "devA");
  await a.sync();
  await b.sync();
  assert.equal(b.state.listGroups.length, 1);
  assert.equal(b.state.listGroups[0].name, "Trabajo");
  assert.equal(b.state.lists[0].groupId, "g1");

  // Incremental listGroup update
  clock.now += HOUR;
  a.state.listGroups.push({
    id: "g2", name: "Personal", color: -14326577, icon: "folder", position: 2, updatedAt: clock.now, hlc: hlc.HlcClockEngine.format(clock.now, 0, "devA"), deleted: false,
  });
  const incRes = await a.sync();
  assert.equal(incRes.incremental, true);
  clock.now += HOUR;
  await b.sync();
  assert.equal(b.state.listGroups.length, 2);

  // Borrado lógico de grupo se propaga y su tombstone se purga a los 30 días tras snapshot completo
  clock.now += HOUR;
  const g1 = a.state.listGroups.find(g => g.id === "g1");
  g1.deleted = true;
  g1.updatedAt = clock.now;
  g1.hlc = hlc.HlcClockEngine.format(clock.now, 0, "devA");
  await a.sync();
  clock.now += HOUR;
  await b.sync();
  assert.equal(b.state.listGroups.find(g => g.id === "g1").deleted, true);

  clock.now += 31 * DAY;
  await a.sync(true);
  assert.ok(!a.state.listGroups.some(g => g.id === "g1"));
});

test("parseNaturalLanguageTask mirrors Android parser", () => {
  const today = new Date(2026, 11, 4); // viernes
  const p = util.parseNaturalLanguageTask("Llamar al médico mañana a las 17:30 importante cada semana", today);
  assert.equal(p.title, "Llamar al médico");
  assert.equal(p.important, true);
  assert.equal(p.repeatRule, "WEEKLY");
  assert.equal(p.dueDate, util.dateToEpochDay(new Date(2026, 11, 5)));
  assert.equal(p.reminderAt, new Date(2026, 11, 5, 17, 30).getTime());
  assert.equal(p.hasMetadata, true);

  const w = util.parseNaturalLanguageTask("Reunión el viernes", today);
  assert.equal(w.dueDate, util.dateToEpochDay(new Date(2026, 11, 11)));

  const t = util.parseNaturalLanguageTask("Comprar pan a las 9", today);
  assert.equal(t.dueDate, util.dateToEpochDay(today));
  assert.equal(t.reminderAt, new Date(2026, 11, 4, 9, 0).getTime());

  const plain = util.parseNaturalLanguageTask("Comprar leche", today);
  assert.equal(plain.hasMetadata, false);
  assert.equal(plain.title, "Comprar leche");
});

test("forceRestore applies non-deleted snapshot items over newer local data and re-stamps", () => {
  const local = {
    lists: [{ id: "l1", name: "Local", color: 1, icon: "list", groupId: null, position: 1, updatedAt: BASE + 100, hlc: hlc.HlcClockEngine.format(BASE + 100, 0, "devA"), deleted: false }],
    tasks: [], steps: [], attachments: [], tags: [], taskTags: [], savedViews: [], listGroups: [],
  };
  const json = syncCore.encodeSnapshot({
    deviceId: "bk",
    lists: [{ id: "l1", name: "Backup", color: 1, icon: "list", position: 1, updatedAt: BASE, hlc: hlc.HlcClockEngine.format(BASE, 0, "bk"), deleted: false }],
    exportedAt: BASE,
  });
  const engine = new hlc.HlcClockEngine("devA", 0, 0, () => BASE + 200);
  syncCore.mergeSnapshotIntoState(local, json, { nowProvider: () => BASE + 200, hlcTickFn: () => engine.tick(), forceRestore: true });
  assert.equal(local.lists[0].name, "Backup");
  assert.ok(local.lists[0].updatedAt >= BASE + 200);
  assert.ok(local.lists[0].hlc > hlc.HlcClockEngine.format(BASE + 100, 0, "devA"));

  const normal = { ...local, lists: [{ ...local.lists[0], name: "Newer", updatedAt: BASE + 900, hlc: hlc.HlcClockEngine.format(BASE + 900, 0, "devA") }] };
  syncCore.mergeSnapshotIntoState(normal, json, { nowProvider: () => BASE + 1000 });
  assert.equal(normal.lists[0].name, "Newer");
});

test("ZIP backup writer/reader round-trips entries (stored)", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync(path.join(jsDir, "importers.js"), "utf8");
  const api = new Function(`${src}; return { buildZip, readZip, crc32 };`)();
  const enc = new TextEncoder();
  const zip = api.buildZip([
    { name: "snapshot.json", data: enc.encode('{"version":2}') },
    { name: "attachments/abc123", data: new Uint8Array([1, 2, 3, 4, 255]) },
  ]);
  const map = await api.readZip(await zip.arrayBuffer());
  assert.equal(new TextDecoder().decode(map.get("snapshot.json")), '{"version":2}');
  assert.deepEqual([...map.get("attachments/abc123")], [1, 2, 3, 4, 255]);
  assert.equal(api.crc32(enc.encode("123456789")), 0xCBF43926);
});

test("renderNoteMarkdown escapes HTML and renders markdown links, bold, code and checklists", () => {
  const html = util.renderNoteMarkdown("<script>alert(1)</script>\n**Importante** ver `cmd` en https://example.com/a?b=1\n- [ ] Paso 1\n- [x] Paso 2");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("<strong>Importante</strong>"));
  assert.ok(html.includes("<code"));
  assert.ok(html.includes('href="https://example.com/a?b=1"'));
  assert.ok(html.includes("☐ Paso 1"));
  assert.ok(html.includes("☑ Paso 2"));
});

test("templates sync across full and incremental snapshots and purge tombstones", async () => {
  const folder = new InMemoryFolder();
  const clock = { now: BASE };
  const a = makeDevice("A", clock, folder);
  const b = makeDevice("B", clock, folder);

  a.state.templates = [
    { id: "tp1", title: "Checklist viaje", note: "Pasaporte", important: true, priority: 2, repeatRule: null, repeatFromCompletion: false, steps: ["Maleta", "Cargador"], updatedAt: clock.now, hlc: hlc.HlcClockEngine.format(clock.now, 0, "devA"), deleted: false },
  ];
  await a.sync();
  await b.sync();
  assert.equal(b.state.templates.length, 1);
  assert.deepEqual(b.state.templates[0].steps, ["Maleta", "Cargador"]);

  clock.now += HOUR;
  a.state.templates[0].deleted = true;
  a.state.templates[0].updatedAt = clock.now;
  a.state.templates[0].hlc = hlc.HlcClockEngine.format(clock.now, 0, "devA");
  const incRes = await a.sync();
  assert.equal(incRes.incremental, true);
  clock.now += HOUR;
  await b.sync();
  assert.equal(b.state.templates[0].deleted, true);

  clock.now += 31 * DAY;
  await a.sync(true);
  assert.equal(a.state.templates.length, 0);
});

test("listTemplates sync across full and incremental snapshots and purge tombstones", async () => {
  const folder = new InMemoryFolder();
  const clock = { now: BASE };
  const a = makeDevice("A", clock, folder);
  const b = makeDevice("B", clock, folder);

  a.state.listTemplates = [
    {
      id: "lt1", name: "Onboarding", color: -14326577, icon: "work",
      tasks: [{ title: "Pedir accesos", note: "", important: true, priority: 3, repeatRule: null, repeatFromCompletion: false, steps: ["VPN", "Correo"] }],
      updatedAt: clock.now, hlc: hlc.HlcClockEngine.format(clock.now, 0, "devA"), deleted: false,
    },
  ];
  await a.sync();
  await b.sync();
  assert.equal(b.state.listTemplates.length, 1);
  assert.equal(b.state.listTemplates[0].tasks[0].title, "Pedir accesos");

  clock.now += HOUR;
  a.state.listTemplates[0].deleted = true;
  a.state.listTemplates[0].updatedAt = clock.now;
  a.state.listTemplates[0].hlc = hlc.HlcClockEngine.format(clock.now, 0, "devA");
  const incRes = await a.sync();
  assert.equal(incRes.incremental, true);
  clock.now += HOUR;
  await b.sync();
  assert.equal(b.state.listTemplates[0].deleted, true);

  clock.now += 31 * DAY;
  await a.sync(true);
  assert.equal(a.state.listTemplates.length, 0);
});

test("estimatedMinutes and timeSpentMinutes sync in v2 snapshots", () => {
  const json = syncCore.encodeSnapshot({
    deviceId: "dev1",
    tasks: [{ id: "t1", listId: "l1", title: "Estudio", estimatedMinutes: 60, timeSpentMinutes: 25, updatedAt: 100, hlc: "0000000000100-0000-dev1", deleted: false }],
    exportedAt: 200,
  });
  const dec = syncCore.decodeSnapshot(json);
  assert.equal(dec.tasks[0].estimatedMinutes, 60);
  assert.equal(dec.tasks[0].timeSpentMinutes, 25);
});
