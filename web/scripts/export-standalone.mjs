#!/usr/bin/env node
/**
 * Packs the built Vite app (dist/index.html + CSS + JS) and budget.json
 * into a single self-contained standalone HTML file that works directly
 * via file:// double-click or static hosting with zero external assets.
 *
 * Usage:
 *   node scripts/export-standalone.mjs [--data public/data/budget.json] [--out ../export/budzet-wroclaw-2027.html] [--city-tabs]
 *
 * --city-tabs shows the city selector; use it only when public/data/*.json is hosted next to the page.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, "..");
const distDir = path.join(webDir, "dist");

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--data" && argv[i + 1]) args.data = argv[++i];
    else if (argv[i] === "--out" && argv[i + 1]) args.out = argv[++i];
    else if (argv[i] === "--city-tabs") args.cityTabs = true;
  }
  return args;
}

function escapeInlineScript(code) {
  return code
    .replace(/<\/script/gi, "<\\/script")
    .replace(/<!--/g, "<\\!--")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeInlineStyle(css) {
  return css.replace(/<\/style/gi, "<\\/style");
}

function slugifyCity(city) {
  return String(city || "miasto")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/gi, "l")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const args = parseArgs(process.argv.slice(2));
const indexHtmlPath = path.join(distDir, "index.html");
const dataPath = path.resolve(webDir, args.data ?? "public/data/budget.json");

if (!fs.existsSync(indexHtmlPath)) {
  console.error("Error: dist/index.html not found. Run `vite build` first.");
  process.exit(1);
}
if (!fs.existsSync(dataPath)) {
  console.error(`Error: budget JSON not found at ${dataPath}`);
  process.exit(1);
}

const html = fs.readFileSync(indexHtmlPath, "utf8");
const rawJson = fs.readFileSync(dataPath, "utf8");
const budgetData = JSON.parse(rawJson);

const city = budgetData?.meta?.city ?? "Miasto";
const year = budgetData?.meta?.year ?? "";
const defaultFilename = `budzet-${slugifyCity(city)}${year ? `-${year}` : ""}.html`;
const outPath = path.resolve(webDir, args.out ?? path.join("..", "export", defaultFilename));

// Find built CSS & JS references in dist/index.html
const cssMatch = html.match(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/);
const jsMatch = html.match(/<script[^>]+src="([^"]+)"[^>]*><\/script>/);

if (!cssMatch || !jsMatch) {
  console.error("Error: could not locate built CSS/JS asset tags in dist/index.html");
  process.exit(1);
}

const cssFile = path.join(distDir, cssMatch[1].replace(/^\//, ""));
const jsFile = path.join(distDir, jsMatch[1].replace(/^\//, ""));

const cssContent = fs.readFileSync(cssFile, "utf8");
const jsContent = fs.readFileSync(jsFile, "utf8");

// Inline CSS into <head>, remove external <script src=...> from <head>,
// and embed data + app bundle cleanly at the end of <body> so it runs under file://.
let standalone = html
  .replace(/<title>[^<]*<\/title>/, `<title>Budżet Miasta ${city} ${year} — Eksplorator przepływów</title>`)
  .replace(cssMatch[0], `<style>\n${escapeInlineStyle(cssContent)}\n</style>`)
  .replace(jsMatch[0], "");

const payloadScripts = [
  `<script>window.__BUDGET_DATA__ = ${escapeInlineScript(JSON.stringify(budgetData))};${args.cityTabs ? " window.__CITY_TABS__ = true;" : ""}</script>`,
  `<script>\n${escapeInlineScript(jsContent)}\n</script>`,
].join("\n    ");

standalone = standalone.replace("</body>", `    ${payloadScripts}\n  </body>`);

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, standalone, "utf8");

const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(`Exported standalone HTML -> ${outPath} (${sizeKb} KB)`);
