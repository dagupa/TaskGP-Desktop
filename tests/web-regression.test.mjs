import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");

test("generated TaskGP.html defines exact top-level functions from original fixture", () => {
  const html = fs.readFileSync(path.join(desktopDir, "TaskGP.html"), "utf8");
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, "TaskGP.html must contain a <script> block");

  const defined = new Set();
  for (const line of scriptMatch[1].split(/\r?\n/)) {
    const m = line.match(/^(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
    if (m) defined.add(m[1]);
  }

  const expected = fs
    .readFileSync(path.join(__dirname, "fixtures", "functions.txt"), "utf8")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  assert.deepEqual([...defined].sort(), [...new Set(expected)].sort());
});

test("all onclick/onchange/oninput handlers in TaskGP.html reference defined functions", () => {
  const html = fs.readFileSync(path.join(desktopDir, "TaskGP.html"), "utf8");
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch);

  const defined = new Set();
  for (const line of scriptMatch[1].split(/\r?\n/)) {
    const m = line.match(/^(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
    if (m) defined.add(m[1]);
  }

  const attrRe = /\bon(?:click|change|input)="([^"]+)"/g;
  const missing = [];
  let match;
  while ((match = attrRe.exec(html)) !== null) {
    const expr = match[1].trim();
    // Ignorar llamadas directas al DOM como document.getElementById(...).click()
    if (expr.startsWith("document.")) continue;
    const fnMatch = expr.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
    assert.ok(fnMatch, `Handler inesperado: ${expr}`);
    if (!defined.has(fnMatch[1])) {
      missing.push(fnMatch[1]);
    }
  }
  assert.deepEqual(missing, []);
});

test("util.js and repeat.js export pure helpers for Node", () => {
  const util = require(path.join(desktopDir, "src", "js", "util.js"));
  const repeat = require(path.join(desktopDir, "src", "js", "repeat.js"));

  assert.equal(util.androidIntToHex(util.hexToAndroidInt("#265396")), "#265396");
  assert.equal(util.escapeHtml("<b>a&b</b>"), "&lt;b&gt;a&amp;b&lt;/b&gt;");
  assert.deepEqual(repeat.parseRepeatRule("EVERY:2:WEEKS|MAX:3"), {
    base: "EVERY:2:WEEKS",
    until: null,
    max: 3,
  });
  assert.equal(repeat.consumeRepeatOccurrence("DAILY|MAX:2"), "DAILY|MAX:1");
  assert.equal(repeat.consumeRepeatOccurrence("DAILY|MAX:1"), null);
});
