// Runs the launcher's Home screen in jsdom against a fake native plugin and a fake GitHub.
// Usage: node tools/ui-test.js [path to a folder that has node_modules/jsdom]
const path = require("path"), fs = require("fs");
const jsdomDir = process.argv[2] || process.env.JSDOM_DIR || path.join(__dirname, "..");
const { JSDOM } = require(path.resolve(jsdomDir, "node_modules/jsdom"));
const www = path.join(__dirname, "..", "www");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log(c ? "ok" : "FAIL", m); if (!c) fails++; };

const REPO = "LordCrazyerOfLife/NaBlooLife-Overhaul";
// what the fake GitHub returns: 3 branches, but "no-build-yet" has no release
const BRANCHES = [{ name: "main" }, { name: "core-rewrite" }, { name: "no-build-yet" }];
const asset = (size, url, at) => ({ name: "NaBlooLife.apk", size, updated_at: at, browser_download_url: url });
const RELEASES = [
  { tag_name: "latest", published_at: "2026-12-01T10:00:00Z", assets: [asset(191797657, "https://example/main.apk", "2026-12-01T10:00:00Z")] },
  { tag_name: "branch-core-rewrite", published_at: "2026-12-02T10:00:00Z", assets: [asset(195000000, "https://example/core.apk", "2026-12-02T10:00:00Z")] },
  { tag_name: "branch-gone-branch", published_at: "2026-11-01T10:00:00Z", assets: [asset(1, "https://example/gone.apk", "2026-11-01T10:00:00Z")] },
];

async function boot(opts = {}) {
  const dom = new JSDOM(fs.readFileSync(path.join(www, "index.html"), "utf8").replace(/<script src="app.js"><\/script>/, ""), { runScripts: "dangerously", url: "https://localhost/", pretendToBeVisual: true });
  const w = dom.window, calls = [], listeners = {};
  const state = Object.assign({ installed: { installed: false }, files: [], free: 5e10 }, opts);
  if (opts.storage) for (const [k, v] of Object.entries(opts.storage)) w.localStorage.setItem("nbl:" + k, JSON.stringify(v));
  const plugin = {
    getInstalled: async () => state.installed,
    fileInfo: async ({ name }) => { const f = state.files.find((x) => x.name === name); return f ? { exists: true, size: f.size } : { exists: false }; },
    freeSpace: async () => ({ free: state.free, total: 1e11 }),
    download: async (a) => {
      calls.push(["download", a]);
      (listeners.progress || []).forEach((f) => f({ name: a.name, done: 50, total: 100 }));
      const size = RELEASES.flatMap((r) => r.assets).find((x) => x.browser_download_url === a.url).size;
      state.files = state.files.filter((x) => x.name !== a.name).concat([{ name: a.name, size }]);
      return { name: a.name, size };
    },
    install: async (a) => { calls.push(["install", a]); },
    launch: async (a) => { calls.push(["launch", a]); },
    uninstall: async (a) => { calls.push(["uninstall", a]); },
    deleteFile: async (a) => { calls.push(["deleteFile", a]); state.files = []; },
    addListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); return { remove() {} }; },
  };
  // the same surface the real Android bridge gives a page without a bundler
  w.Capacitor = { isNativePlatform: () => true, nativePromise: (p, m, o) => (p === "Launcher" && typeof plugin[m] === "function" ? plugin[m](o) : Promise.reject(new Error("no such method " + m))), addListener: (p, e, cb) => plugin.addListener(e, cb) };
  const fetches = [];
  w.fetch = async (u) => {
    fetches.push(String(u));
    if (opts.offline) throw new Error("offline");
    if (u.includes(`repos/${REPO}/branches`)) return { ok: true, status: 200, json: async () => BRANCHES };
    if (u.includes(`repos/${REPO}/releases`)) return { ok: true, status: 200, json: async () => RELEASES };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  w.confirm = () => true; w.scrollTo = () => {};
  const s = w.document.createElement("script"); s.textContent = fs.readFileSync(path.join(www, "app.js"), "utf8"); w.document.body.appendChild(s);
  await wait(150);
  const d = w.document;
  return {
    w, d, calls, state, fetches,
    click: (sel) => d.querySelector(sel).click(),
    pick: async (branch) => { const sel = d.querySelector("#branch"); sel.value = branch; sel.dispatchEvent(new w.Event("change", { bubbles: true })); await wait(20); },
    text: () => d.querySelector("#main").textContent,
    options: () => [...d.querySelectorAll("#branch option")].map((o) => o.value),
  };
}

(async () => {
  // ---- first run: nothing installed
  let t = await boot();
  ok(!t.d.querySelector("#tabs"), "only Home: no tab bar");
  ok(/NaBlooLife/.test(t.text()) && /Not installed/.test(t.text()), "game shown as not installed");
  ok(JSON.stringify(t.options()) === JSON.stringify(["main", "core-rewrite"]), "branch list: branches with a build, main first (no-build-yet and the deleted branch left out)");
  ok(/main \(stable\)/.test(t.d.querySelector("#branch").textContent), "main is marked stable");
  ok(/Build of main: 191\.8 MB/.test(t.text()), "shows the main build's size");
  ok(t.fetches.some((u) => u.includes(`repos/${REPO}/branches`)) && t.fetches.some((u) => u.includes(`repos/${REPO}/releases`)), "asks GitHub for branches and releases of the game repo");

  // ---- install main
  t.click("[data-act=install]"); await wait(150);
  ok(t.calls.some((c) => c[0] === "download" && c[1].url === "https://example/main.apk" && c[1].name === "NaBlooLife-main.apk"), "install: downloads main's APK under its own name");
  ok(t.calls.some((c) => c[0] === "install" && c[1].name === "NaBlooLife-main.apk"), "install: opens the installer with it");
  ok(t.w.localStorage.getItem("nbl:installedBranch") === '"main"', "remembers the game came from main");

  // ---- pick another branch
  await t.pick("core-rewrite");
  ok(/Build of core-rewrite: 195\.0 MB/.test(t.text()), "picking a branch shows its build");
  ok(t.w.localStorage.getItem("nbl:branch") === '"core-rewrite"', "the picked branch is saved");
  t.calls.length = 0;
  t.click("[data-act=install]"); await wait(150);
  ok(t.calls.some((c) => c[0] === "download" && c[1].url === "https://example/core.apk" && c[1].name === "NaBlooLife-core-rewrite.apk"), "installs the picked branch's APK");

  // ---- the installed game came from main, core-rewrite is picked: offer to switch
  t = await boot({ installed: { installed: true, versionName: "1.0", lastUpdate: Date.parse("2026-12-02T12:00:00Z") }, storage: { installedBranch: "main", branch: "core-rewrite" } });
  ok(/Update available/.test(t.text()) && /Switch to this branch/.test(t.d.querySelector("[data-act=install]").textContent), "installed from main, core-rewrite picked: Switch to this branch");
  ok(!!t.d.querySelector("[data-act=open]") && !!t.d.querySelector("[data-act=uninstall]"), "Open and Uninstall shown when installed");
  t.click("[data-act=open]"); await wait(20);
  ok(t.calls.some((c) => c[0] === "launch" && c[1].package === "com.nabloolife.overhaul"), "Open launches the game");

  // ---- same branch, installed after the build: up to date
  t = await boot({ installed: { installed: true, lastUpdate: Date.parse("2026-12-03T00:00:00Z") }, storage: { installedBranch: "main", branch: "main" } });
  ok(/Up to date/.test(t.text()) && /Reinstall/.test(t.d.querySelector("[data-act=install]").textContent), "installed and current: Up to date, Reinstall");

  // ---- the APK is already downloaded: no second download
  t = await boot({ files: [{ name: "NaBlooLife-main.apk", size: 191797657 }] });
  t.click("[data-act=install]"); await wait(150);
  ok(!t.calls.some((c) => c[0] === "download") && t.calls.some((c) => c[0] === "install"), "reuses an already downloaded APK of the same size");

  // ---- offline
  t = await boot({ offline: true });
  ok(/Can't reach GitHub/.test(t.text()) && t.d.querySelector("[data-act=install]").disabled, "offline: says so and can't install");

  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})();
