const PRESET_COLORS = [
  "#265396", "#2564CF", "#0078D4", "#038387", "#008272", "#107C10",
  "#498205", "#CA5010", "#D83B01", "#D13438", "#A4262C", "#E3008C",
  "#C239B3", "#881798", "#5C2D91", "#4F6BED", "#5D5A58"
];
const LIST_ICONS = [
  ["list", "☰"],
  ["work", "💼"], ["briefcase", "🧳"], ["meeting", "👥"], ["calendar", "📅"],
  ["mail", "✉"], ["phone", "📞"], ["laptop", "💻"], ["code", "🧑‍💻"],
  ["folder", "📁"], ["document", "📄"], ["analytics", "📊"], ["rocket", "🚀"],
  ["target", "🚩"], ["timer", "⏱"], ["idea", "💡"], ["build", "🔧"],
  ["school", "🎓"], ["finance", "💰"], ["savings", "🐷"],
  ["home", "🏠"], ["shopping", "🛒"], ["bag", "🛍"], ["family", "👨‍👩‍👧"],
  ["pets", "🐾"], ["garden", "🌸"], ["food", "🍽"], ["coffee", "☕"],
  ["fitness", "🏋"], ["bike", "🚲"], ["health", "❤"], ["meds", "🩺"],
  ["travel", "✈"], ["car", "🚗"], ["book", "📖"], ["music", "🎵"],
  ["movie", "🎬"], ["gaming", "🎮"], ["camera", "📷"], ["brush", "🎨"],
  ["gift", "🎁"], ["celebration", "🎉"], ["bed", "🌙"], ["star", "⭐"]
];
const ICON_MAP = Object.fromEntries(LIST_ICONS);
const PRIORITY_LABELS = ["Ninguna", "Baja", "Media", "Alta"];
const PRIORITY_COLORS = ["", "#3B82F6", "#F59E0B", "#EF4444"];

let state = createDefaultState();
let currentSource = "myday";
let selectedTaskId = null;
let showCompleted = false;
let syncDirHandle = null;
let editingListId = null;
let editingGroupId = null;
let editingTagId = null;
let modalColor = PRESET_COLORS[0];
let modalIcon = "list";
let groupModalColor = PRESET_COLORS[0];
let groupModalIcon = "folder";
let tagModalColor = PRESET_COLORS[1];
const EXPANDED_GROUPS_KEY = "taskgp_expanded_groups";
const SORT_ORDERS_KEY = "taskgp_sort_orders";
function loadExpandedGroupIds() {
  try {
    if (typeof localStorage === "undefined") return new Set();
    const raw = localStorage.getItem(EXPANDED_GROUPS_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch { return new Set(); }
}
function saveExpandedGroupIds() {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(EXPANDED_GROUPS_KEY, JSON.stringify([...expandedGroupIds]));
    }
  } catch {}
}
function loadSortOrders() {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(SORT_ORDERS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}
function saveSortOrders() {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SORT_ORDERS_KEY, JSON.stringify(sortOrdersBySource));
    }
  } catch {}
}
function getSortOrderForSource(source) {
  return sortOrdersBySource[source] || "manual";
}
function setSortOrderForSource(source, sort) {
  sortOrdersBySource[source] = sort || "manual";
  saveSortOrders();
}
let expandedGroupIds = loadExpandedGroupIds();
let sortOrdersBySource = loadSortOrders();
let overduePromptSource = null;
let handledOverdueIds = new Set();
let activeOverdueTaskId = null;
let dragTaskId = null;
let dragListId = null;
let dragGroupId = null;
let cameraStream = null;
let cameraTaskId = null;
let firedReminders = new Map(); // taskId -> reminderAt ya notificado
let selectionMode = false;
const selectedTaskIds = new Set();
let visibleTaskIds = [];
let mainViewMode = "list"; // "list" | "calendar" | "kanban"
let calendarCursor = new Date();
const activeQuickFilters = new Set();
let notePreviewMode = false;
let pomodoroState = { taskId: null, mode: "work", secondsLeft: 25 * 60, running: false, timerId: null };
let syncFolderState = "unknown"; // "unsupported" | "no-handle" | "prompt" | "granted" | "error"
let lastDigestDate = null;
function activeListGroups() { return (state.listGroups || []).filter(g => !g.deleted).sort((a, b) => a.position - b.position); }
function activeLists() { return state.lists.filter(l => !l.deleted).sort((a, b) => a.position - b.position); }
function activeTasks() { return state.tasks.filter(t => !t.deleted); }
function activeTags() { return (state.tags || []).filter(t => !t.deleted).sort((a, b) => a.name.localeCompare(b.name)); }
function activeSavedViews() { return (state.savedViews || []).filter(v => !v.deleted).sort((a, b) => a.name.localeCompare(b.name)); }
function activeTemplates() { return (state.templates || []).filter(tp => !tp.deleted).sort((a, b) => a.title.localeCompare(b.title)); }
function activeListTemplates() { return (state.listTemplates || []).filter(lt => !lt.deleted).sort((a, b) => a.name.localeCompare(b.name)); }
function getTagIdsForTask(taskId) {
  return (state.taskTags || []).filter(tt => !tt.deleted && tt.taskId === taskId).map(tt => tt.tagId);
}
function ensureDefaultList() {
  const al = activeLists();
  if (al.length) return al[0].id;
  const t = nowMs();
  const l = { id: uid(), name: "Tareas", color: hexToAndroidInt("#265396"), icon: "list", groupId: null, position: t, updatedAt: t, hlc: hlcTick(), deleted: false };
  state.lists.push(l);
  saveState();
  return l.id;
}
function ensureNamedList(name = "Tareas") {
  const target = name.trim().toLowerCase();
  const existing = activeLists().find(l => (l.name || "").trim().toLowerCase() === target);
  if (existing) return existing.id;
  const t = nowMs();
  const l = { id: uid(), name: name.trim(), color: hexToAndroidInt("#265396"), icon: "list", groupId: null, position: t, updatedAt: t, hlc: hlcTick(), deleted: false };
  state.lists.push(l);
  saveState();
  return l.id;
}

function tasksForSource(src) { return filterTasksForSource(src, ""); }
function filterTasksForSource(src, search) {
  const all = activeTasks();
  const q = search.trim().toLowerCase();
  if (q) return all.filter(t => t.title.toLowerCase().includes(q) || (t.note || "").toLowerCase().includes(q));
  const tStr = todayStr();
  const tEpoch = dateToEpochDay(new Date());
  if (src === "myday") return all.filter(t => t.myDay === tStr || t.dueDate === tEpoch || (t.completedAt == null && t.dueDate != null && t.dueDate < tEpoch));
  if (src === "important") return all.filter(t => t.important);
  if (src === "planned") return all.filter(t => t.dueDate != null);
  if (src === "all") return all;
  if (src.startsWith("tag_")) {
    const tagId = src.slice(4);
    const tagged = new Set((state.taskTags || []).filter(tt => !tt.deleted && tt.tagId === tagId).map(tt => tt.taskId));
    return all.filter(t => tagged.has(t.id));
  }
  if (src.startsWith("view_")) {
    const viewId = src.slice(5);
    const view = activeSavedViews().find(v => v.id === viewId);
    if (!view) return [];
    const tagged = view.tagId
      ? new Set((state.taskTags || []).filter(tt => !tt.deleted && tt.tagId === view.tagId).map(tt => tt.taskId))
      : null;
    return all.filter(t => {
      if (view.listId && t.listId !== view.listId) return false;
      if (tagged && !tagged.has(t.id)) return false;
      if (view.priority != null && (t.priority ?? 0) !== view.priority) return false;
      const df = view.dueFilter || "ALL";
      if (df === "TODAY") return t.dueDate === tEpoch;
      if (df === "OVERDUE") return t.dueDate != null && t.dueDate < tEpoch && t.completedAt == null;
      if (df === "UPCOMING") return t.dueDate != null && t.dueDate >= tEpoch;
      if (df === "NONE") return t.dueDate == null;
      return true;
    });
  }
  return all.filter(t => t.listId === src);
}

function applyQuickFilters(items) {
  if (!activeQuickFilters.size) return items;
  const tEpoch = dateToEpochDay(new Date());
  const attTaskIds = activeQuickFilters.has("att")
    ? new Set(state.attachments.filter(a => !a.deleted).map(a => a.taskId))
    : null;
  return items.filter(t => {
    if (activeQuickFilters.has("pending") && t.completedAt != null) return false;
    if (activeQuickFilters.has("today") && t.dueDate !== tEpoch) return false;
    if (activeQuickFilters.has("overdue") && !(t.dueDate != null && t.dueDate < tEpoch && t.completedAt == null)) return false;
    if (activeQuickFilters.has("high") && (t.priority || 0) !== 3) return false;
    if (attTaskIds && !attTaskIds.has(t.id)) return false;
    if (activeQuickFilters.has("nodate") && t.dueDate != null) return false;
    return true;
  });
}

function getMyDaySuggestions() {
  const tStr = todayStr();
  const tEpoch = dateToEpochDay(new Date());
  const open = activeTasks().filter(t => t.completedAt == null && t.myDay !== tStr);
  const overdue = open.filter(t => t.dueDate != null && t.dueDate < tEpoch);
  const overdueIds = new Set(overdue.map(t => t.id));
  const dueToday = open.filter(t => t.dueDate === tEpoch && !overdueIds.has(t.id));
  const used = new Set([...overdueIds, ...dueToday.map(t => t.id)]);
  const highPrio = open.filter(t => (t.priority || 0) === 3 && !used.has(t.id));
  return { overdue, dueToday, highPrio };
}
