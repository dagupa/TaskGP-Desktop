class HlcClockEngine {
  constructor(deviceId, initialPhysicalMs = 0, initialCounter = 0, wallClock = () => Date.now()) {
    this.deviceId = deviceId;
    this.lastPhysicalMs = initialPhysicalMs;
    this.lastCounter = initialCounter;
    this.wallClock = wallClock;
  }

  tick() {
    const nowMs = this.wallClock();
    if (nowMs > this.lastPhysicalMs) {
      this.lastPhysicalMs = nowMs;
      this.lastCounter = 0;
    } else {
      this.lastCounter = Math.min(this.lastCounter + 1, 9999);
    }
    return HlcClockEngine.format(this.lastPhysicalMs, this.lastCounter, this.deviceId);
  }

  observe(remoteHlc) {
    const parsed = HlcClockEngine.parse(remoteHlc);
    if (!parsed) return;
    const nowMs = this.wallClock();
    const maxPhysical = Math.max(nowMs, this.lastPhysicalMs, parsed.ms);
    if (maxPhysical === this.lastPhysicalMs && maxPhysical === parsed.ms) {
      this.lastCounter = Math.min(Math.max(this.lastCounter, parsed.cnt) + 1, 9999);
    } else if (maxPhysical === this.lastPhysicalMs) {
      this.lastCounter = Math.min(this.lastCounter + 1, 9999);
    } else if (maxPhysical === parsed.ms) {
      this.lastCounter = Math.min(parsed.cnt + 1, 9999);
    } else {
      this.lastCounter = 0;
    }
    this.lastPhysicalMs = maxPhysical;
  }

  currentState() {
    return { ms: this.lastPhysicalMs, cnt: this.lastCounter };
  }

  static format(physicalMs, counter, deviceId) {
    const ms = Math.max(0, Math.floor(physicalMs));
    const cnt = Math.min(9999, Math.max(0, Math.floor(counter)));
    return `${String(ms).padStart(13, "0")}-${String(cnt).padStart(4, "0")}-${deviceId}`;
  }

  static parse(hlc) {
    if (!hlc || typeof hlc !== "string" || !hlc.trim()) return null;
    const firstDash = hlc.indexOf("-");
    if (firstDash < 0) return null;
    const secondDash = hlc.indexOf("-", firstDash + 1);
    const msStr = hlc.slice(0, firstDash);
    const cntStr = secondDash < 0 ? hlc.slice(firstDash + 1) : hlc.slice(firstDash + 1, secondDash);
    if (!/^\d+$/.test(msStr) || !/^\d+$/.test(cntStr)) return null;
    return { ms: Number(msStr), cnt: Number(cntStr) };
  }

  static effective(hlc, fallbackUpdatedAt) {
    return hlc && hlc.trim() ? hlc : HlcClockEngine.format(fallbackUpdatedAt || 0, 0, "legacy");
  }

  static isRemoteNewer(remoteHlc, remoteUpdatedAt, localHlc, localUpdatedAt) {
    return HlcClockEngine.effective(remoteHlc, remoteUpdatedAt) > HlcClockEngine.effective(localHlc, localUpdatedAt);
  }
}

let _hlcEngine = null;
function _ensureHlcEngine() {
  const devId = (typeof state !== "undefined" && state.deviceId) ? state.deviceId : "web";
  const ms = (typeof state !== "undefined" && state.hlcLastMs) ? state.hlcLastMs : 0;
  const cnt = (typeof state !== "undefined" && state.hlcLastCnt) ? state.hlcLastCnt : 0;
  if (!_hlcEngine || _hlcEngine.deviceId !== devId) {
    _hlcEngine = new HlcClockEngine(devId, ms, cnt);
  }
  return _hlcEngine;
}
function resetHlcEngine() { _hlcEngine = null; }
function hlcTick() {
  const eng = _ensureHlcEngine();
  const hlc = eng.tick();
  if (typeof state !== "undefined") {
    const st = eng.currentState();
    state.hlcLastMs = st.ms;
    state.hlcLastCnt = st.cnt;
  }
  return hlc;
}
function hlcObserve(remoteHlc) {
  const eng = _ensureHlcEngine();
  eng.observe(remoteHlc);
  if (typeof state !== "undefined") {
    const st = eng.currentState();
    state.hlcLastMs = st.ms;
    state.hlcLastCnt = st.cnt;
  }
}
function touchEntity(entity, ts = nowMs()) {
  entity.updatedAt = ts;
  entity.hlc = hlcTick();
  return entity;
}

if (typeof module !== "undefined") {
  module.exports = { HlcClockEngine, hlcTick, hlcObserve, touchEntity, resetHlcEngine };
}
