import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { HlcClockEngine } = require(path.resolve(__dirname, "..", "src", "js", "hlc.js"));

test("HlcClockEngine orders monotonically even when wall clock goes backward (Android SyncRobustTest vector)", () => {
  let now = 2000;
  const clock = new HlcClockEngine("devA", 0, 0, () => now);

  const first = clock.tick();
  assert.equal(first, "0000000002000-0000-devA");

  now = 1500; // clock skewed backwards
  const second = clock.tick();
  assert.equal(second, "0000000002000-0001-devA");

  clock.observe("0000000005000-0003-devB");
  const third = clock.tick();
  assert.equal(third, "0000000005000-0005-devA");

  assert.ok(second > first);
  assert.ok(third > "0000000005000-0003-devB");
});

test("HlcClockEngine format, parse, effective legacy fallback and tie-breaking match Android", () => {
  assert.equal(HlcClockEngine.format(5000, 3, "devB"), "0000000005000-0003-devB");
  assert.deepEqual(HlcClockEngine.parse("0000000005000-0003-devB"), { ms: 5000, cnt: 3 });
  assert.equal(HlcClockEngine.parse(""), null);
  assert.equal(HlcClockEngine.parse("invalid"), null);

  assert.equal(HlcClockEngine.effective("", 9999), "0000000009999-0000-legacy");
  assert.equal(HlcClockEngine.effective("0000000002000-0001-devB", 9999), "0000000002000-0001-devB");

  // Remote HLC wins over higher wall-clock updatedAt
  assert.equal(
    HlcClockEngine.isRemoteNewer("0000000002000-0001-devB", 5000, "0000000001000-0000-devA", 9999),
    true
  );
  // DeviceId tie-break when ms and counter match
  assert.equal(
    HlcClockEngine.isRemoteNewer("0000000002000-0001-devB", 2000, "0000000002000-0001-devA", 2000),
    true
  );
  assert.equal(
    HlcClockEngine.isRemoteNewer("0000000002000-0001-devA", 2000, "0000000002000-0001-devB", 2000),
    false
  );
});
