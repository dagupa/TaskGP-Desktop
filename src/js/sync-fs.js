function createBrowserSyncFolderStore(dirHandle) {
  return {
    async listJsonFiles() {
      const names = [];
      for await (const entry of dirHandle.values()) {
        if (entry.kind === "file" && isSyncFileName(entry.name)) {
          names.push(entry.name);
        }
      }
      return names;
    },
    async exists(name) {
      try {
        await dirHandle.getFileHandle(name);
        return true;
      } catch {
        return false;
      }
    },
    async read(name) {
      try {
        const fh = await dirHandle.getFileHandle(name);
        return await (await fh.getFile()).text();
      } catch {
        return null;
      }
    },
    async write(name, content) {
      const fh = await dirHandle.getFileHandle(name, { create: true });
      const writable = await fh.createWritable();
      await writable.write(content);
      await writable.close();
    },
    async delete(name) {
      try {
        await dirHandle.removeEntry(name);
      } catch {}
    },
  };
}

async function syncAttachmentFilesWithFolder(dirHandle, stateObj) {
  const attDir = await dirHandle.getDirectoryHandle("attachments", { create: true });
  const remoteByHash = new Map();
  for await (const entry of attDir.values()) {
    if (entry.kind === "file") {
      remoteByHash.set(entry.name, entry);
    }
  }

  let localIds = null;
  if (typeof openAttDB === "function") {
    try {
      const db = await openAttDB();
      localIds = await new Promise((res) => {
        const tx = db.transaction("files", "readonly");
        const req = tx.objectStore("files").getAllKeys();
        req.onsuccess = () => res(new Set(req.result || []));
        req.onerror = () => res(null);
      });
    } catch {}
  }

  for (const att of stateObj.attachments) {
    if (att.deleted || !att.hash) continue;
    const hasRemote = remoteByHash.has(att.hash);
    if (localIds) {
      const hasLocal = localIds.has(att.id);
      if (hasLocal && hasRemote) continue;
      if (hasLocal && !hasRemote) {
        const localBlob = await getAttachmentBlob(att.id);
        if (localBlob) {
          const fh = await attDir.getFileHandle(att.hash, { create: true });
          const writable = await fh.createWritable();
          await writable.write(localBlob);
          await writable.close();
          remoteByHash.set(att.hash, fh);
        }
        continue;
      }
      if (!hasLocal && hasRemote) {
        const file = await remoteByHash.get(att.hash).getFile();
        await putAttachmentBlob(att.id, file);
        localIds.add(att.id);
      }
      continue;
    }

    const localBlob = await getAttachmentBlob(att.id);
    if (localBlob) {
      if (!hasRemote) {
        const fh = await attDir.getFileHandle(att.hash, { create: true });
        const writable = await fh.createWritable();
        await writable.write(localBlob);
        await writable.close();
        remoteByHash.set(att.hash, fh);
      }
    } else if (hasRemote) {
      const file = await remoteByHash.get(att.hash).getFile();
      await putAttachmentBlob(att.id, file);
    }
  }
}

async function deleteUnreferencedRemoteAttachmentFiles(dirHandle, stateObj, candidates) {
  if (!dirHandle || !candidates || !candidates.length) return;
  const liveHashes = new Set(stateObj.attachments.filter(a => !a.deleted && a.hash).map(a => a.hash));
  let attDir;
  try {
    attDir = await dirHandle.getDirectoryHandle("attachments");
  } catch {
    return;
  }
  const seen = new Set();
  for (const cand of candidates) {
    if (!cand.hash || !seen.add(cand.hash)) continue;
    if (!liveHashes.has(cand.hash)) {
      try { await attDir.removeEntry(cand.hash); } catch {}
    }
  }
}
