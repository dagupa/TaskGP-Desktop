let _autoSyncTimer = null;
let _syncInFlight = null;

function buildSnapshotJson() {
  return encodeSnapshot({
    deviceId: state.deviceId,
    listGroups: state.listGroups || [],
    lists: state.lists,
    tasks: state.tasks,
    steps: state.steps,
    attachments: state.attachments,
    tags: state.tags || [],
    taskTags: state.taskTags || [],
    savedViews: state.savedViews || [],
    templates: state.templates || [],
    listTemplates: state.listTemplates || [],
    exportedAt: nowMs(),
  });
}

function mergeSnapshotText(raw) {
  const res = mergeSnapshotIntoState(state, raw, {
    nowProvider: nowMs,
    lastFullExportAt: state.syncMeta?.lastFullExportAt || 0,
    hlcObserveFn: hlcObserve,
  });
  return [res.mergedLists, res.mergedTasks, res.mergedSteps, res.mergedAttachments];
}

async function pickSyncFolder() {
  if (!window.showDirectoryPicker) {
    showToast("Tu navegador no soporta carpetas directas; usa Exportar / Importar");
    return;
  }
  try {
    syncDirHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    syncFolderState = "granted";
    await saveSyncDirHandle(syncDirHandle);
    await syncSyncthing();
  } catch {}
}

async function _resolveSyncDirHandle(requestIfPrompt = true) {
  if (syncDirHandle) return syncDirHandle;
  try {
    const saved = await loadSyncDirHandle();
    if (saved && saved.queryPermission) {
      let perm = await saved.queryPermission({ mode: "readwrite" });
      if (perm === "prompt" && requestIfPrompt && saved.requestPermission) {
        perm = await saved.requestPermission({ mode: "readwrite" });
      }
      if (perm === "granted") {
        syncDirHandle = saved;
        return saved;
      }
    }
  } catch {}
  return null;
}

async function syncSyncthing(fullRecovery = false, { silentIfNoFolder = false } = {}) {
  if (_syncInFlight) return _syncInFlight;
  const run = (async () => {
    const handle = await _resolveSyncDirHandle(!silentIfNoFolder);
    if (!handle) {
      if (silentIfNoFolder) return null;
      return pickSyncFolder();
    }
    state.syncMeta = state.syncMeta || {
      lastExportedAt: 0, lastFullExportAt: 0, lastSyncAt: {},
      pendingGhostPrune: false, pendingGhostPruneSince: 0, pendingGhostPruneFirstEmptyAt: 0,
      autoIntervalMs: 0, lastStatus: null,
    };
    try {
      const store = createBrowserSyncFolderStore(handle);
      const res = await syncWithStore({
        stateObj: state,
        store,
        syncMeta: state.syncMeta,
        fullRecovery,
        nowProvider: nowMs,
        hlcTickFn: hlcTick,
        hlcObserveFn: hlcObserve,
        onAfterMerge: () => syncAttachmentFilesWithFolder(handle, state),
      });
      await deleteUnreferencedRemoteAttachmentFiles(handle, state, res.deletedAttachmentCandidates);
      // Adjuntos eliminados remotamente: liberar el blob local (como Android borra el fichero local).
      for (const cand of (res.deletedAttachmentCandidates || [])) {
        if (cand && cand.id) await deleteAttachmentBlob(cand.id);
      }
      if (typeof flushState === "function") await flushState();
      else saveState();
      syncFolderState = "granted";
      renderAll();
      if (!silentIfNoFolder) {
        const msg = `Sync: ${res.mergedLists} listas, ${res.mergedTasks} tareas, ${res.mergedSteps} pasos` +
          (res.prunedStaleGhosts > 0 ? ` (${res.prunedStaleGhosts} antiguos descartados)` : "");
        showToast(msg);
      }
      return res;
    } catch (err) {
      state.syncMeta.lastStatus = {
        timestamp: nowMs(),
        mergedLists: 0, mergedTasks: 0, mergedSteps: 0, mergedAttachments: 0,
        purgedTombstones: 0, prunedStaleGhosts: 0, failedRemoteFiles: 0,
        warning: null, error: err?.message || String(err),
      };
      if (typeof flushState === "function") await flushState();
      else saveState();
      syncFolderState = "error";
      if (typeof renderSyncStatusBadge === "function") renderSyncStatusBadge();
      if (!silentIfNoFolder) showToast(`Error de sync: ${state.syncMeta.lastStatus.error}`);
      return null;
    }
  })();
  _syncInFlight = run;
  try {
    return await run;
  } finally {
    if (_syncInFlight === run) _syncInFlight = null;
  }
}

function restartAutoSyncTimer() {
  if (_autoSyncTimer) { clearInterval(_autoSyncTimer); _autoSyncTimer = null; }
  const ms = state.syncMeta?.autoIntervalMs || 0;
  if (ms > 0 && typeof window !== "undefined" && window.showDirectoryPicker) {
    _autoSyncTimer = setInterval(() => {
      syncSyncthing(false, { silentIfNoFolder: true });
    }, ms);
  }
}

function changeSyncAutoInterval(msStr) {
  state.syncMeta = state.syncMeta || {};
  state.syncMeta.autoIntervalMs = parseInt(msStr, 10) || 0;
  saveState();
  restartAutoSyncTimer();
}

function exportSnapshotFile() {
  const blob = new Blob([buildSnapshotJson()], { type: "application/json" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `todoclone-sync-${state.deviceId}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function refreshSyncFolderState() {
  if (typeof window === "undefined" || !window.showDirectoryPicker) {
    syncFolderState = "unsupported";
    renderSyncStatusBadge();
    return syncFolderState;
  }
  if (syncDirHandle) {
    syncFolderState = "granted";
    renderSyncStatusBadge();
    return syncFolderState;
  }
  try {
    const saved = await loadSyncDirHandle();
    if (!saved) { syncFolderState = "no-handle"; }
    else if (saved.queryPermission) {
      const perm = await saved.queryPermission({ mode: "readwrite" });
      syncFolderState = perm === "granted" ? "granted" : "prompt";
    } else {
      syncFolderState = "no-handle";
    }
  } catch {
    syncFolderState = "no-handle";
  }
  renderSyncStatusBadge();
  return syncFolderState;
}

function renderSyncStatusBadge() {
  const el = document.getElementById("syncStatusBadge");
  if (!el) return;
  const st = state.syncMeta?.lastStatus;
  if (syncFolderState === "unsupported") {
    el.textContent = "⚪ Sin carpeta directa (usa Exportar/Importar)";
  } else if (syncFolderState === "error" || st?.error) {
    el.textContent = `🔴 Error de sync — clic para reintentar`;
  } else if (syncFolderState === "prompt") {
    el.textContent = "🟡 Carpeta pendiente de permiso — clic para sync";
  } else if (syncFolderState === "no-handle") {
    el.textContent = "⚪ Sin carpeta Syncthing — clic para elegir";
  } else if (st?.timestamp) {
    const mins = Math.max(0, Math.round((nowMs() - st.timestamp) / 60000));
    const ago = mins < 1 ? "ahora" : mins < 60 ? `hace ${mins} min` : `hace ${Math.round(mins / 60)} h`;
    el.textContent = `🟢 Sync OK (${ago})`;
  } else {
    el.textContent = "🟢 Carpeta lista — clic para sincronizar";
  }
}

function handleSyncBadgeClick() {
  if (syncFolderState === "unsupported") openSettingsModal();
  else syncSyncthing();
}
