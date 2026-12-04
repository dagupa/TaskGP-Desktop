#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const srcDir = path.join(desktopDir, "src");
const outFile = path.join(desktopDir, "TaskGP.html");
const pwaDir = path.join(desktopDir, "pwa");

const JS_ORDER = [
  "util.js",
  "hlc.js",
  "storage.js",
  "state.js",
  "repeat.js",
  "tasks.js",
  "reminders.js",
  "render.js",
  "sync-core.js",
  "sync-fs.js",
  "sync.js",
  "importers.js",
  "ui.js",
  "main.js",
];

function buildHtml({ pwaHead = "" } = {}) {
  const template = fs.readFileSync(path.join(srcDir, "template.html"), "utf8");
  const css = fs.readFileSync(path.join(srcDir, "styles.css"), "utf8").trimEnd();
  const js = JS_ORDER
    .map((file) => fs.readFileSync(path.join(srcDir, "js", file), "utf8").trimEnd())
    .join("\n\n");

  const header = "<!-- GENERADO por scripts/build-web.mjs — no editar -->\n";
  const body = template
    .replace("<!-- PWA_HEAD -->\n", () => (pwaHead ? pwaHead + "\n" : ""))
    .replace("<!-- PWA_HEAD -->", () => pwaHead)
    .replace("/* INJECT_CSS */", () => css)
    .replace("/* INJECT_JS */", () => js);

  return header + body;
}

function computePwaOutputs() {
  const pwaIndexHtml = buildHtml({
    pwaHead: '<link rel="manifest" href="./manifest.webmanifest" />\n<meta name="theme-color" content="#265396" />',
  });
  const manifestContent = fs.readFileSync(path.join(srcDir, "manifest.webmanifest"), "utf8");
  const iconsSrcDir = path.join(srcDir, "icons");
  const iconFiles = fs.existsSync(iconsSrcDir)
    ? fs.readdirSync(iconsSrcDir).filter((f) => f.endsWith(".png")).sort()
    : [];

  const shellUrls = [
    "./",
    "./index.html",
    "./manifest.webmanifest",
    ...iconFiles.map((f) => `./icons/${f}`),
  ];

  const hash = crypto.createHash("sha256");
  hash.update(pwaIndexHtml);
  hash.update(manifestContent);
  for (const f of iconFiles) {
    hash.update(fs.readFileSync(path.join(iconsSrcDir, f)));
  }
  const cacheVersion = "taskgp-pwa-" + hash.digest("hex").slice(0, 12);

  const swTemplate = fs.readFileSync(path.join(srcDir, "sw.js"), "utf8");
  const swContent = "// GENERADO por scripts/build-web.mjs — no editar\n" + swTemplate
    .replace("__CACHE_VERSION__", () => cacheVersion)
    .replace("__SHELL_URLS__", () => JSON.stringify(shellUrls, null, 2));

  return { pwaIndexHtml, manifestContent, iconsSrcDir, iconFiles, swContent };
}

const isCheck = process.argv.includes("--check");
const portableHtml = buildHtml();
const pwa = computePwaOutputs();

if (isCheck) {
  const current = fs.existsSync(outFile) ? fs.readFileSync(outFile, "utf8") : "";
  if (current !== portableHtml) {
    console.error("ERROR: desktop/TaskGP.html no coincide con la salida de scripts/build-web.mjs. Ejecuta `npm run build`.");
    process.exit(1);
  }
  const pwaChecks = [
    [path.join(pwaDir, "index.html"), pwa.pwaIndexHtml],
    [path.join(pwaDir, "manifest.webmanifest"), pwa.manifestContent],
    [path.join(pwaDir, "sw.js"), pwa.swContent],
  ];
  for (const [filePath, expected] of pwaChecks) {
    const actual = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
    if (actual !== expected) {
      console.error(`ERROR: ${path.relative(process.cwd(), filePath)} no coincide con la build. Ejecuta \`npm run build\`.`);
      process.exit(1);
    }
  }
  for (const f of pwa.iconFiles) {
    const srcBuf = fs.readFileSync(path.join(pwa.iconsSrcDir, f));
    const dstPath = path.join(pwaDir, "icons", f);
    const dstBuf = fs.existsSync(dstPath) ? fs.readFileSync(dstPath) : Buffer.alloc(0);
    if (!srcBuf.equals(dstBuf)) {
      console.error(`ERROR: ${path.relative(process.cwd(), dstPath)} no coincide con src/icons/${f}. Ejecuta \`npm run build\`.`);
      process.exit(1);
    }
  }
  console.log("OK: desktop/TaskGP.html y desktop/pwa/ están al día.");
} else {
  fs.writeFileSync(outFile, portableHtml, "utf8");
  fs.mkdirSync(path.join(pwaDir, "icons"), { recursive: true });
  fs.writeFileSync(path.join(pwaDir, "index.html"), pwa.pwaIndexHtml, "utf8");
  fs.writeFileSync(path.join(pwaDir, "manifest.webmanifest"), pwa.manifestContent, "utf8");
  fs.writeFileSync(path.join(pwaDir, "sw.js"), pwa.swContent, "utf8");
  for (const f of pwa.iconFiles) {
    fs.copyFileSync(path.join(pwa.iconsSrcDir, f), path.join(pwaDir, "icons", f));
  }
  console.log(`Generado ${path.relative(process.cwd(), outFile)} (${portableHtml.length} bytes) y desktop/pwa/.`);
}
