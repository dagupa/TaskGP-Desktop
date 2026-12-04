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
const repeat = require(path.join(jsDir, "repeat.js"));

function isoToEpochDay(iso) {
  return util.strToEpochDay(iso);
}

test("RepeatSchedule month-end and leap year clamping (Jan 31, Feb 29, LAST_DAY_OF_MONTH)", () => {
  assert.equal(repeat.epochDayToIso(repeat.nextRepeatDate(isoToEpochDay("2025-01-31"), "MONTHLY")), "2025-02-28");
  assert.equal(repeat.epochDayToIso(repeat.nextRepeatDate(isoToEpochDay("2024-01-31"), "MONTHLY")), "2024-02-29");
  assert.equal(repeat.epochDayToIso(repeat.nextRepeatDate(isoToEpochDay("2025-01-31"), "LAST_DAY_OF_MONTH")), "2025-02-28");
  assert.equal(repeat.epochDayToIso(repeat.nextRepeatDate(isoToEpochDay("2024-01-31"), "LAST_DAY_OF_MONTH")), "2024-02-29");
  assert.equal(repeat.epochDayToIso(repeat.nextRepeatDate(isoToEpochDay("2025-02-28"), "LAST_DAY_OF_MONTH")), "2025-03-31");
  assert.equal(repeat.epochDayToIso(repeat.nextRepeatDate(isoToEpochDay("2024-02-29"), "YEARLY")), "2025-02-28");
});

test("RepeatSchedule EVERY N UNIT, DAYS, UNTIL, MAX and overdue advancement", () => {
  assert.equal(repeat.epochDayToIso(repeat.nextRepeatDate(isoToEpochDay("2026-11-25"), "EVERY:3:DAYS")), "2026-11-28");
  assert.equal(repeat.epochDayToIso(repeat.nextRepeatDate(isoToEpochDay("2026-11-25"), "EVERY:2:WEEKS")), "2026-12-09");
  assert.equal(repeat.epochDayToIso(repeat.nextRepeatDate(isoToEpochDay("2026-11-25"), "EVERY:3:MONTHS")), "2027-02-25");

  // Overdue advances to first date >= today
  const next = repeat.nextRepeatDueDate("WEEKLY", isoToEpochDay("2026-11-10"), false, isoToEpochDay("2026-11-28"));
  assert.equal(repeat.epochDayToIso(next), "2026-12-01");

  // repeatFromCompletion uses today
  const fromComp = repeat.nextRepeatDueDate("WEEKLY", isoToEpochDay("2026-11-10"), true, isoToEpochDay("2026-11-28"));
  assert.equal(repeat.epochDayToIso(fromComp), "2026-12-05");

  // UNTIL & MAX
  assert.equal(repeat.nextRepeatDate(isoToEpochDay("2026-11-27"), "DAILY|UNTIL:2026-11-27"), null);
  assert.equal(repeat.consumeRepeatOccurrence("EVERY:2:DAYS|MAX:3"), "EVERY:2:DAYS|MAX:2");
  assert.equal(repeat.consumeRepeatOccurrence("EVERY:2:DAYS|MAX:1"), null);
  assert.equal(repeat.parseRepeatRule("UNKNOWN"), null);
});

test("toggleTaskDone copies priority, steps, attachments, taskTags, sets repeatSourceId, and handles reopen cases", () => {
  Object.assign(globalThis, util, hlc, repeat);
  globalThis.saveState = () => {};
  let clock = 1000;
  globalThis.nowMs = () => clock;
  globalThis.state = {
    deviceId: "web-test",
    hlcLastMs: 0,
    hlcLastCnt: 0,
    lists: [{ id: "l1", name: "Trabajo", updatedAt: 100, hlc: "", deleted: false }],
    tasks: [{
      id: "t1", listId: "l1", title: "Diaria", note: "Nota",
      dueDate: isoToEpochDay("2026-11-29"), reminderAt: null,
      important: true, priority: 3, myDay: "2026-11-29",
      repeatRule: "DAILY", repeatFromCompletion: false, repeatSourceId: null,
      completedAt: null, position: 1, updatedAt: 100, hlc: "", deleted: false,
    }],
    steps: [{ id: "s1", taskId: "t1", title: "Paso 1", done: true, position: 1, updatedAt: 100, hlc: "", deleted: false }],
    attachments: [{ id: "a1", taskId: "t1", fileName: "f.pdf", hash: "abc123", mimeType: "application/pdf", updatedAt: 100, hlc: "", deleted: false }],
    tags: [{ id: "tg1", name: "Urgente", color: -1, updatedAt: 100, hlc: "", deleted: false }],
    taskTags: [{ taskId: "t1", tagId: "tg1", updatedAt: 100, hlc: "", deleted: false }],
    savedViews: [],
  };

  const tasksMod = require(path.join(jsDir, "tasks.js"));
  const todayEp = isoToEpochDay("2026-11-29");

  // 1. Completar -> crea sucesora con priority=3, repeatSourceId="t1", pasos, adjuntos (mismo hash) y taskTags
  clock = 2000;
  tasksMod.toggleTaskDone("t1", todayEp);
  const next = globalThis.state.tasks.find(x => x.id !== "t1" && !x.deleted);
  assert.ok(next);
  assert.equal(next.priority, 3);
  assert.equal(next.repeatSourceId, "t1");
  assert.equal(next.repeatRule, "DAILY");
  assert.equal(globalThis.state.steps.filter(s => !s.deleted && s.taskId === next.id).length, 1);
  assert.equal(globalThis.state.attachments.filter(a => !a.deleted && a.taskId === next.id)[0].hash, "abc123");
  assert.equal(globalThis.state.taskTags.filter(tt => !tt.deleted && tt.taskId === next.id).length, 1);

  // 2. Reabrir sin tocar sucesora -> borra sucesora y sus hijos, original conserva repeatRule
  clock = 3000;
  tasksMod.toggleTaskDone("t1", todayEp);
  assert.equal(globalThis.state.tasks.filter(x => !x.deleted).length, 1);
  assert.equal(globalThis.state.tasks[0].repeatRule, "DAILY");
  assert.equal(globalThis.state.taskTags.filter(tt => !tt.deleted && tt.taskId === next.id).length, 0);

  // 3. Recompletar, tocar sucesora (cambiar título), reabrir -> sucesora se conserva y original pierde repeatRule
  clock = 4000;
  tasksMod.toggleTaskDone("t1", todayEp);
  const next2 = globalThis.state.tasks.find(x => x.id !== "t1" && !x.deleted);
  next2.title = "Renombrada";
  next2.updatedAt = 4500;
  clock = 5000;
  tasksMod.toggleTaskDone("t1", todayEp);
  assert.equal(globalThis.state.tasks.find(x => x.id === "t1").repeatRule, null);
  assert.equal(globalThis.state.tasks.find(x => x.id === next2.id).deleted, false);

  // 4. Regla agotada (UNTIL:hoy) -> completar no genera sucesora, reabrir conserva repeatRule
  globalThis.state.tasks.push({
    id: "t_end", listId: "l1", title: "Última", note: "",
    dueDate: todayEp, reminderAt: null, important: false, priority: 0, myDay: null,
    repeatRule: "DAILY|UNTIL:2026-11-29", repeatFromCompletion: false, repeatSourceId: null,
    completedAt: null, position: 2, updatedAt: 100, hlc: "", deleted: false,
  });
  clock = 6000;
  tasksMod.toggleTaskDone("t_end", todayEp);
  assert.equal(globalThis.state.tasks.filter(x => x.repeatSourceId === "t_end").length, 0);
  clock = 7000;
  tasksMod.toggleTaskDone("t_end", todayEp);
  assert.equal(globalThis.state.tasks.find(x => x.id === "t_end").repeatRule, "DAILY|UNTIL:2026-11-29");
});
