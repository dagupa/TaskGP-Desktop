window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
const REMINDER_MISSED_WINDOW_MS = 24 * 60 * 60 * 1000;
function checkReminders() {
  const now = nowMs();
  activeTasks().filter(t => t.completedAt == null && t.reminderAt && t.reminderAt <= now && firedReminders.get(t.id) !== t.reminderAt).forEach(t => {
    firedReminders.set(t.id, t.reminderAt);
    // Recordatorios muy antiguos (app cerrada durante días) se descartan sin avisar.
    if (now - t.reminderAt > REMINDER_MISSED_WINDOW_MS) return;
    playDing();
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("TaskGP — Recordatorio", { body: t.title });
    } else {
      showToast(`🔔 Recordatorio: ${t.title}`);
    }
  });
}
// Background loop for browser notifications (reminders + daily digest)
setInterval(() => {
  checkReminders();
  const now = nowMs();
  if (state.digestEnabled) {
    const d = new Date();
    const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const tStr = todayStr();
    if (hhmm === state.digestTime && lastDigestDate !== tStr) {
      lastDigestDate = tStr;
      const tEpoch = dateToEpochDay(d);
      const dueToday = activeTasks().filter(t => t.completedAt == null && (t.dueDate === tEpoch || t.myDay === tStr));
      if (dueToday.length > 0 && "Notification" in window && Notification.permission === "granted") {
        new Notification(`TaskGP — ${dueToday.length} tareas para hoy`, { body: dueToday.slice(0, 4).map(x => "• " + x.title).join("\n") });
      }
    }
  }
}, 15000);
document.getElementById("searchInput").oninput = () => renderTasks();
document.getElementById("newTaskInput").oninput = () => renderSuggestions();
document.getElementById("newTaskInput").onkeydown = (e) => { if (e.key === "Enter") addTask(); };
document.addEventListener("click", (e) => {
  const target = e.target;
  if (!target || !target.closest) return;
  if (target.closest(".task-check")) return; // ya suena playDing() al completar
  if (target.closest("button, .nav-item, .chip, .icon-btn, .task-card, .completed-toggle, input[type=checkbox]")) {
    playClick();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushState();
});
window.addEventListener("pagehide", () => { flushState(); });
window.addEventListener("beforeunload", () => { flushState(); });

function registerPwaServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (location.protocol !== "https:" && !isLocal) return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    location.reload();
  });

  navigator.serviceWorker.register("./sw.js").then((reg) => {
    const promptReload = (worker) => {
      if (!worker) return;
      showUpdateBanner("Hay una versión nueva — recargar", () => {
        worker.postMessage({ type: "SKIP_WAITING" });
      });
    };

    if (reg.waiting) {
      promptReload(reg.waiting);
    }
    reg.addEventListener("updatefound", () => {
      const next = reg.installing;
      if (!next) return;
      next.addEventListener("statechange", () => {
        if (next.state === "installed" && navigator.serviceWorker.controller) {
          promptReload(next);
        }
      });
    });
  }).catch(() => {});
}

async function bootstrap() {
  await initStorage();
  renderAll();
  const loading = document.getElementById("loadingScreen");
  if (loading) loading.style.display = "none";
  registerPwaServiceWorker();
  restartAutoSyncTimer();
  if (typeof refreshSyncFolderState === "function") await refreshSyncFolderState();
  if (typeof window !== "undefined" && window.showDirectoryPicker) {
    syncSyncthing(false, { silentIfNoFolder: true });
  }
}

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "k" || e.key.toLowerCase() === "p")) {
    e.preventDefault();
    if (typeof openCommandPalette === "function") openCommandPalette();
    return;
  }
  if (e.key === "Escape") {
    const openBackdrops = Array.from(document.querySelectorAll(".modal-backdrop")).filter(el => el.style.display === "flex");
    if (openBackdrops.length) {
      openBackdrops.forEach(el => { el.style.display = "none"; });
      return;
    }
    if (typeof selectionMode !== "undefined" && selectionMode) { toggleSelectionMode(); return; }
  }
  const tag = (document.activeElement?.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return;
  if (e.key.toLowerCase() === "n" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    document.getElementById("newTaskInput")?.focus();
  } else if (e.key === "/" && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    document.getElementById("searchInput")?.focus();
  } else if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    syncSyncthing();
  }
});

bootstrap();
