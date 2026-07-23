// SPDX-License-Identifier: MPL-2.0
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

test("ships the dependency-free offline entrypoint", () => {
  const html = read("index.html");
  assert.match(html, /href="style\.css"/);
  assert.match(html, /src="js\/etq-core\.js"/);
  assert.match(html, /src="js\/audio-reactive\.js"/);
  assert.match(html, /src="js\/visuals\.js"/);
  assert.match(html, /src="js\/app\.js"/);
  assert.doesNotMatch(html, /<script[^>]+src="https?:/i);
  assert.doesNotMatch(html, /<link[^>]+href="https?:/i);
  assert.doesNotMatch(html, /type="module"/i);
});

test("contains no runtime network client", () => {
  const scripts = [
    "js/etq-core.js",
    "js/audio-reactive.js",
    "js/visuals.js",
    "js/app.js"
  ].map(read).join("\n");
  assert.doesNotMatch(scripts, /\bfetch\s*\(/);
  assert.doesNotMatch(scripts, /\bXMLHttpRequest\b/);
  assert.doesNotMatch(scripts, /\bWebSocket\b/);
  assert.doesNotMatch(scripts, /\bEventSource\b/);
});

test("uses unique HTML identifiers", () => {
  const html = read("index.html");
  const identifiers = Array.from(
    html.matchAll(/\bid="([^"]+)"/g),
    (match) => match[1]
  );
  assert.equal(new Set(identifiers).size, identifiers.length);
});

test("does not retain the previous repository application", () => {
  assert.equal(fs.existsSync(path.join(root, "lambroast.py")), false);
  assert.equal(fs.existsSync(path.join(root, "styles.css")), false);
  assert.equal(fs.existsSync(path.join(root, ".github/workflows/proof-html.yml")), false);
  assert.equal(fs.existsSync(path.join(root, ".github/workflows/auto-assign.yml")), false);
});

test("marks new source files with MPL-2.0 SPDX identifiers", () => {
  for (const relativePath of [
    "index.html",
    "style.css",
    "js/etq-core.js",
    "js/audio-reactive.js",
    "js/visuals.js",
    "js/app.js",
    "scripts/render_previews.py",
    ".github/workflows/pages.yml",
    ".github/workflows/verify.yml"
  ]) {
    assert.match(read(relativePath).slice(0, 200), /SPDX-License-Identifier: MPL-2\.0/);
  }
});

test("ships README play-through and deterministic preview assets", () => {
  const readme = read("README.md");
  assert.match(readme, /https:\/\/qsolkcb\.github\.io\/VIZ\//);
  assert.match(readme, /assets\/etq-303-spirograph\.svg/);
  assert.match(readme, /assets\/etq-matplotlib-3d\.svg/);
  assert.ok(fs.statSync(path.join(root, "assets/etq-303-spirograph.svg")).size > 100_000);
  assert.ok(fs.statSync(path.join(root, "assets/etq-matplotlib-3d.svg")).size > 100_000);
});

test("deploys the dependency-free site with current Pages actions", () => {
  const workflow = read(".github/workflows/pages.yml");
  assert.match(workflow, /actions\/configure-pages@v5/);
  assert.match(workflow, /actions\/upload-pages-artifact@v3/);
  assert.match(workflow, /actions\/deploy-pages@v5/);
  assert.match(workflow, /path: \./);
});
