async function ensureNotificationPermission() {
  if ("Notification" in window && Notification.permission === "default") {
    await Notification.requestPermission();
  }
}

async function setReminderPreset(taskId, preset) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  if (preset == null) {
    task.reminderAt = null;
  } else {
    await ensureNotificationPermission();
    if (preset === "1h") task.reminderAt = nowMs() + 3600000;
    else if (preset === "9am") {
      const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
      task.reminderAt = d.getTime();
    }
  }
  touchEntity(task); saveState(); renderAll();
}
function applyAdvanceReminder(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task || task.dueDate == null) return;
  const timeVal = document.getElementById("detAdvTime")?.value || "09:00";
  const leadMins = parseInt(document.getElementById("detAdvLead")?.value || "60", 10) || 0;
  const [hh, mm] = timeVal.split(":").map(Number);
  const dueDateObj = new Date(task.dueDate * 86400000);
  const dueLocal = new Date(
    dueDateObj.getUTCFullYear(),
    dueDateObj.getUTCMonth(),
    dueDateObj.getUTCDate(),
    hh || 0,
    mm || 0,
    0,
    0
  );
  task.reminderAt = dueLocal.getTime() - leadMins * 60000;
  touchEntity(task);
  saveState();
  renderAll();
}
