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
let expandedGroupIds = loadExpandedGroupIds();
let dragTaskId = null;
let dragListId = null;
let dragGroupId = null;
let cameraStream = null;
let cameraTaskId = null;
let firedReminders = new Map(); // taskId -> reminderAt ya notificado
let selectionMode = false;
const selectedTaskIds = new Set();
let visibleTaskIds = [];
let lastDigestDate = null;
function activeListGroups() { return (state.listGroups || []).filter(g => !g.deleted).sort((a, b) => a.position - b.position); }
function activeLists() { return state.lists.filter(l => !l.deleted).sort((a, b) => a.position - b.position); }
function activeTasks() { return state.tasks.filter(t => !t.deleted); }
function activeTags() { return (state.tags || []).filter(t => !t.deleted).sort((a, b) => a.name.localeCompare(b.name)); }
function activeSavedViews() { return (state.savedViews || []).filter(v => !v.deleted).sort((a, b) => a.name.localeCompare(b.name)); }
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
