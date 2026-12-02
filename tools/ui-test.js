// Runs the launcher screens in jsdom against a fake native plugin. Usage: node tools/ui-test.js [path to a folder that has node_modules/jsdom]
const path = require("path"), fs = require("fs");
const jsdomDir = process.argv[2] || process.env.JSDOM_DIR || path.join(__dirname, "..");
const { JSDOM } = require(path.resolve(jsdomDir, "node_modules/jsdom"));
const www = path.join(__dirname, "..", "www");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log(c ? "ok" : "FAIL", m); if (!c) fails++; };

async function boot(opts = {}) {
  const dom = new JSDOM(fs.readFileSync(path.join(www, "index.html"), "utf8").replace(/<script src="app.js"><\/script>/, ""), { runScripts: "dangerously", url: "https://localhost/", pretendToBeVisual: true });
  const w = dom.window, calls = [], listeners = {};
  const state = Object.assign({ official: { installed: false }, patched: { installed: false }, files: [], free: 5e10, failDownload: false, failPatch: false }, opts);
  const fs_ = state.shared = Object.assign({ access: false, exists: true, config: new Map(), saves: new Map() }, opts.shared || {});
  const plugin = {
    sharedStatus: async (o) => { (state.statusCalls = state.statusCalls || []).push(o && o.pkg); return { pkg: o && o.pkg, installed: fs_.installed !== false, supported: fs_.supported !== false, access: fs_.access, root: o && o.pkg, exists: fs_.exists }; },
    requestSharedAccess: async (o) => { calls.push(["requestSharedAccess", o && o.pkg]); },
    sharedList: async () => ({ config: [...fs_.config].map(([name, v]) => ({ name, size: v.length, modified: 1 })), saves: [...fs_.saves].map(([name, v]) => ({ name, size: v.length, modified: 1, head: v.slice(0, 6000) })) }),
    sharedRead: async ({ kind, name }) => { const m = kind === "save" ? fs_.saves : fs_.config; return { value: m.has(name) ? m.get(name) : null }; },
    sharedWrite: async ({ kind, name, value }) => { (kind === "save" ? fs_.saves : fs_.config).set(name, value); calls.push(["sharedWrite", kind, name]); },
    sharedDelete: async ({ kind, name }) => { (kind === "save" ? fs_.saves : fs_.config).delete(name); calls.push(["sharedDelete", kind, name]); },
    sharedBackup: async () => { calls.push(["sharedBackup"]); return { name: "20260101-120000", path: "/storage/emulated/0/NaBlooLife/backups/20260101-120000" }; },
    getInstalled: async ({ package: p }) => (p === "com.nabloolife.overhaul" ? state.official : state.patched),
    fileInfo: async ({ name }) => { const f = state.files.find((x) => x.name === name); return f ? { exists: true, size: f.size, modified: f.modified || 0 } : { exists: false }; },
    listFiles: async () => ({ files: state.files }),
    freeSpace: async () => ({ free: state.free, total: 1e11 }),
    download: async (a) => { calls.push(["download", a]); if (state.failDownload) throw new Error("Download failed: boom"); (listeners.progress || []).forEach((f) => f({ name: a.name, done: 50, total: 100 })); state.files = state.files.filter((x) => x.name !== a.name).concat([{ name: a.name, size: LATEST.size }]); return { name: a.name, size: LATEST.size }; },
    patch: async (a) => { calls.push(["patch", a]); if (state.failPatch) throw new Error("Patching failed: nope"); (listeners.patchProgress || []).forEach((f) => f({ what: "Signing", percent: 80 })); state.files = state.files.concat([{ name: a.out, size: 191e6 }]); return { name: a.out, size: 191e6, originalPackage: "com.nabloolife.overhaul", finalPackage: a.rename ? "com.nabloolife.overhaux" : "com.nabloolife.overhaul", renamed: a.rename, mods: a.mods.length }; },
    install: async (a) => { calls.push(["install", a]); }, launch: async (a) => { calls.push(["launch", a]); }, uninstall: async (a) => { calls.push(["uninstall", a]); },
    deleteFile: async (a) => { calls.push(["deleteFile", a]); state.files = []; }, saveMod: async (a) => { calls.push(["saveMod", a.id]); }, deleteMod: async (a) => { calls.push(["deleteMod", a.id]); },
    openPlayer: async (a) => { calls.push(["openPlayer", a]); }, canInstall: async () => ({ allowed: true }),
    addListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); return { remove() {} }; },
  };
  const LATEST = { size: 191797657 };
  // the same surface the real Android bridge gives a page without a bundler
  w.Capacitor = { isNativePlatform: () => true, nativePromise: (p, m, o) => (p === "Launcher" && typeof plugin[m] === "function" ? plugin[m](o) : Promise.reject(new Error("no such method " + m))), addListener: (p, e, cb) => plugin.addListener(e, cb) };
  const fetches = [];
  w.fetch = async (u) => {
    fetches.push(String(u));
    if (/^(mods\/|packs\.json)/.test(u)) { const f = path.join(www, u); return fs.existsSync(f) ? { ok: true, status: 200, text: async () => fs.readFileSync(f, "utf8"), json: async () => JSON.parse(fs.readFileSync(f, "utf8")) } : { ok: false, status: 404 }; }
    if (u === "catalog.json") return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(www, "catalog.json"), "utf8")) };
    if (/api.github.com\/repos\/(.+)\/releases\/tags\//.test(u)) {
      if (opts.offline) throw new Error("offline");
      return { ok: true, status: 200, json: async () => ({ tag_name: "latest", name: "Latest", published_at: "2026-12-01T10:00:00Z", assets: [{ name: "NaBlooLife.apk", size: LATEST.size, updated_at: "2026-12-01T10:00:00Z", browser_download_url: "https://example/NaBlooLife.apk" }, { name: "NaBlooLife-unsigned.ipa", size: 5, updated_at: "2026-12-01T10:00:00Z", browser_download_url: "x" }] }) };
    }
    return { ok: false, status: 404, text: async () => "", json: async () => ({}) };
  };
  w.confirm = () => true; w.prompt = () => "https://example/my-mod.js"; w.scrollTo = () => {};
  const s = w.document.createElement("script"); s.textContent = fs.readFileSync(path.join(www, "app.js"), "utf8"); w.document.body.appendChild(s);
  await wait(150);
  return { w, d: w.document, calls, state, fetches, plugin, click: (sel) => { w.document.querySelector(sel).click(); }, text: () => w.document.querySelector("#main").textContent };
}

(async () => {
  // ---- first run: nothing installed
  let t = await boot();
  ok(/NaBlooLife/.test(t.text()) && /Not installed/.test(t.text()), "home: game shown as not installed");
  ok(/Latest build: 191\.8 MB/.test(t.text()), "home: latest build size read from the GitHub release");
  ok(!!t.d.querySelector("[data-act=install]") && !t.d.querySelector("[data-act=install]").disabled && /Download &?amp?;? ?install|Download & install/.test(t.d.querySelector("[data-act=install]").innerHTML.replace("&amp;", "&")), "home: Download & install button");
  ok(t.fetches.some((u) => /LordCrazyerOfLife\/NaBlooLife-Overhaul\/releases\/tags\/latest/.test(u)), "asks the right repo and tag");
  t.click("[data-act=install]"); await wait(200);
  ok(t.calls.map((c) => c[0]).join() === "download,install" && t.calls[0][1].name === "NaBlooLife.apk" && t.calls[0][1].url === "https://example/NaBlooLife.apk", "install: downloads the APK, then opens the installer");
  ok(!t.d.querySelector("#pbar"), "install: progress bar is gone once finished");

  // ---- tabs + mods
  t.click('[data-tab="mods"]'); await wait(20);
  ok(t.d.querySelectorAll("[data-mod]").length === 4 && /Strudel/.test(t.text()) && /Hydra/.test(t.text()) && /Scratch/.test(t.text()) && /NaBlooLife in NaBlooLife/.test(t.text()), "mods: the four bundled mods are listed");
  ok(/0 of 4 switched on/.test(t.text()), "mods: all off at first");
  const sw = (id) => t.d.querySelector(`[data-mod="${id}"]`);
  sw("nabloolife-strudel").checked = true; sw("nabloolife-strudel").dispatchEvent(new t.w.Event("change", { bubbles: true }));
  sw("nabloolife-scratch").checked = true; sw("nabloolife-scratch").dispatchEvent(new t.w.Event("change", { bubbles: true })); await wait(10);
  ok(/2 of 4 switched on/.test(t.text()), "mods: count follows the switches");
  ok(JSON.parse(t.w.localStorage.getItem("nbl:enabled"))["nabloolife-strudel"] === true, "mods: choice is remembered");

  // ---- patch: base file missing -> download -> patch
  t.click('[data-tab="patch"]'); await wait(20);
  ok(/Strudel/.test(t.text()) && /Scratch/.test(t.text()) && !/Hydra/.test(t.d.querySelector("#main .card").textContent), "patch: lists only the switched-on mods");
  t.calls.length = 0; t.state.files = [];
  t.click("[data-act=build]"); await wait(300);
  const seq = t.calls.map((c) => c[0]).join();
  ok(seq === "download,patch", "patch: gets the game file, then patches: " + seq);
  const pa = t.calls.find((c) => c[0] === "patch")[1];
  ok(pa.base === "NaBlooLife.apk" && pa.out === "NaBlooLife-patched.apk" && pa.rename === true && pa.mods.map((m) => m.id).sort().join() === "nabloolife-scratch,nabloolife-strudel", "patch: asks for rename + exactly the chosen mods");
  ok(/Ready/.test(t.text()) && /com\.nabloolife\.overhaux/.test(t.text()), "patch: result card shows the new app id");
  t.calls.length = 0; t.click("[data-act=install-patched]"); await wait(100);
  ok(t.calls.length === 1 && t.calls[0][0] === "install" && t.calls[0][1].name === "NaBlooLife-patched.apk", "patch: Install opens the installer for the patched file");

  // second build reuses the downloaded game file
  t.calls.length = 0; t.click("[data-act=build]"); await wait(300);
  ok(t.calls.map((c) => c[0]).join() === "patch", "patch: a second build reuses the downloaded game (no new download)");

  // rename off
  t.click("[data-cfg=rename]"); await wait(20);
  t.d.querySelector("[data-cfg=rename]"); ok(/Replaces the normal game/.test(t.text()) && /erases its saves/.test(t.text()), "patch: warns when 'install next to the normal game' is off");
  t.calls.length = 0; t.click("[data-act=build]"); await wait(300);
  ok(t.calls.find((c) => c[0] === "patch")[1].rename === false, "patch: rename=false is passed on");
  t.click("[data-cfg=rename]"); await wait(20);

  // ---- play
  t.click('[data-tab="play"]'); await wait(20);
  t.calls.length = 0; t.click("[data-act=play]"); await wait(100);
  const op = t.calls.find((c) => c[0] === "openPlayer");
  ok(op && op[1].url === "https://www.nabloolife.com/game.html" && op[1].mods.sort().join() === "nabloolife-scratch,nabloolife-strudel", "play: opens the game with the chosen mods");
  t.calls.length = 0; t.click("[data-act=play-plain]"); await wait(100);
  ok(t.calls.find((c) => c[0] === "openPlayer")[1].mods.length === 0, "play without mods sends none");

  // ---- custom mods
  t.click('[data-tab="mods"]'); await wait(20);
  t.calls.length = 0;
  await t.w.NaBlooLauncher.addCustom("My Cool Mod", "console.log(1)", "From a file"); await wait(20);
  ok(t.calls.some((c) => c[0] === "saveMod" && c[1] === "custom-my-cool-mod") && /My Cool Mod/.test(t.text()) && t.d.querySelectorAll("[data-mod]").length === 5, "custom: saved natively and listed");
  ok(t.w.NaBlooLauncher.S.enabled["custom-my-cool-mod"] === true, "custom: switched on when added");
  t.click("[data-act=rm-mod]"); await wait(30);
  ok(t.calls.some((c) => c[0] === "deleteMod") && t.d.querySelectorAll("[data-mod]").length === 4, "custom: remove works");

  // ---- settings
  t.click('[data-tab="settings"]'); await wait(20);
  t.d.querySelector("#s-repo").value = "someone/other-game"; t.d.querySelector("#s-tag").value = "v2";
  t.fetches.length = 0; t.click("[data-act=save-settings]"); await wait(250);
  ok(t.fetches.some((u) => /someone\/other-game\/releases\/tags\/v2/.test(u)), "settings: a new repo/tag is used for the next check");
  t.click("[data-act=reset-settings]"); await wait(250);

  // ---- updates
  t = await boot({ official: { installed: true, versionName: "1.0", lastUpdate: Date.parse("2026-11-01") } });
  ok(/Update available/.test(t.text()) && /Update/.test(t.d.querySelector("[data-act=install]").textContent), "update: older install than the latest release is flagged");
  ok(!!t.d.querySelector("[data-act=open-official]") && !!t.d.querySelector("[data-act=uninstall-official]"), "update: Open and Uninstall are offered");
  t.click("[data-act=open-official]"); await wait(20); ok(t.calls[0][0] === "launch" && t.calls[0][1].package === "com.nabloolife.overhaul", "Open launches the official game");
  t = await boot({ official: { installed: true, versionName: "1.0", lastUpdate: Date.parse("2026-12-02") } });
  ok(/Up to date/.test(t.text()), "update: newer install than the release shows Up to date");
  t = await boot({ official: { installed: true, lastUpdate: 1 }, patched: { installed: true } });
  ok(/Patched copy/.test(t.text()), "home: patched copy card appears when it is installed");

  // ---- errors
  t = await boot({ failDownload: true });
  t.click("[data-act=install]"); await wait(200);
  ok(/Download failed: boom/.test(t.d.querySelector("#toasts").textContent) && !t.w.NaBlooLauncher.S.busy, "error: a failed download shows a message and the screen is usable again");
  t = await boot({ free: 1000 });
  t.click("[data-act=install]"); await wait(200);
  ok(/Not enough free space/.test(t.d.querySelector("#toasts").textContent) && !t.calls.some((c) => c[0] === "download"), "error: not enough space is caught before downloading");
  t = await boot({ offline: true });
  ok(/Can't check for updates/.test(t.text()) && t.d.querySelector("[data-act=install]").disabled, "offline: says so and disables Install");
  t = await boot({ failPatch: true }); t.click('[data-tab="patch"]'); await wait(10); t.click("[data-act=build]"); await wait(300);
  ok(/Patching failed: nope/.test(t.d.querySelector("#toasts").textContent) && !t.d.querySelector("[data-act=install-patched]"), "error: a failed patch shows why and no Install button");

  // ---- Data tab: the game's files
  const life = (id, first, age, dead) => JSON.stringify({ nbl: 1, meta: { id, summary: { id, first, last: "Smith", age, country: "FR", dead, savedAt: 1700000000000 }, savedAt: 1 }, root: { $r: 0 }, objs: [{ $o: { id: id } }] });
  t = await boot();
  t.click('[data-tab="data"]'); await wait(60);
  ok(/manage NaBlooLife saves and settings/.test(t.text()) && !/All files access/.test(t.text()) && !!t.d.querySelector("[data-act=allow-files]"), "data: without access it explains the game-files permission (no 'All files access')");
  t.click("[data-act=allow-files]"); await wait(20); ok(t.calls.some((c) => c[0] === "requestSharedAccess" && c[1] === "com.nabloolife.overhaul"), "data: Allow asks for the normal game's permission");
  t = await boot({ shared: { installed: false } }); t.click('[data-tab="data"]'); await wait(60); ok(/Install the game first/.test(t.text()), "data: says to install the game when it isn't");
  t = await boot({ official: { installed: true, lastUpdate: 1 }, shared: { supported: false } }); t.click('[data-tab="data"]'); await wait(60); ok(/Update the game/.test(t.text()), "data: says to update an old game build that can't share its files");
  t = await boot({ official: { installed: true, lastUpdate: 1 }, patched: { installed: true }, shared: { access: false } }); t.click('[data-tab="data"]'); await wait(60);
  ok(!!t.d.querySelector('[data-act=target][data-t=copy]') && /Which game/.test(t.text()), "data: with both installed you pick which game's files");
  t.calls.length = 0; t.click('[data-act=target][data-t=copy]'); await wait(60); t.click("[data-act=allow-files]"); await wait(20);
  ok((t.state.statusCalls || []).includes("com.nabloolife.overhaux") && t.calls.some((c) => c[0] === "requestSharedAccess" && c[1] === "com.nabloolife.overhaux"), "data: choosing the patched copy asks for that copy's permission");
  t = await boot({ shared: { access: true } }); t.click('[data-tab="data"]'); await wait(60);
  ok(/No saved lives yet/.test(t.text()) && t.d.querySelectorAll("[data-pack]").length > 0, "data: with access but nothing saved yet the lists are simply empty");

  const sh = { access: true, exists: true, config: new Map([["modloader-enabled", '{"black-market":false}'], ["bitlifepp-lives-index", JSON.stringify([{ id: "L1", first: "Ana" }, { id: "L2", first: "Bo" }])], ["modloader-custom-sources", JSON.stringify([{ kind: "file", id: "custom:abc", name: "Someone's mod", code64: "YQ==", on: true }])], ["fl-era", "1800s"]]),
    saves: new Map([["L1", life("L1", "Ana", 31, false)], ["L2", life("L2", "Bo", 80, true)]]) };
  t = await boot({ shared: sh }); t.click('[data-tab="data"]'); await wait(80);
  const packs = JSON.parse(fs.readFileSync(path.join(www, "packs.json"), "utf8")).packs;
  ok(t.d.querySelectorAll("[data-pack]").length === packs.length && packs.length >= 30, "data: every content pack and game mod is listed (" + packs.length + ")");
  ok(t.d.querySelector("#packcount").textContent === `${packs.length - 1} of ${packs.length} on` && !t.d.querySelector('[data-pack="black-market"]').checked && t.d.querySelector('[data-pack="rich-life"]').checked, "data: on/off read from the game's modloader-enabled file (missing = on)");
  sh.config.set("modloader-enabled", '{"black-market":false,"edited-outside":true}');       // the game or the user changes the file meanwhile
  const cb = t.d.querySelector('[data-pack="rich-life"]'); cb.checked = false; cb.dispatchEvent(new t.w.Event("change", { bubbles: true })); await wait(60);
  const en = JSON.parse(sh.config.get("modloader-enabled"));
  ok(en["rich-life"] === false && en["black-market"] === false && en["edited-outside"] === true, "data: switching a pack off writes it and keeps changes made elsewhere");
  t.click("[data-act=packs-off]"); await wait(80);
  const en2 = JSON.parse(sh.config.get("modloader-enabled"));
  ok(packs.filter((p) => p.kind === "pack").every((p) => en2[p.id] === false) && !("cheat" in en2 && en2.cheat === false) && en2["edited-outside"] === true, "data: All off switches the content packs (not the game mods) and keeps other keys");
  t.click("[data-act=packs-on]"); await wait(80); ok(packs.filter((p) => p.kind === "pack").every((p) => JSON.parse(sh.config.get("modloader-enabled"))[p.id] === true), "data: All on");
  const find = t.d.querySelector("#packfind"); find.value = "chess"; find.dispatchEvent(new t.w.Event("input", { bubbles: true }));
  ok([...t.d.querySelectorAll("#packlist .it")].filter((r) => !r.hidden).length >= 1 && [...t.d.querySelectorAll("#packlist .it")].filter((r) => !r.hidden).length < 5, "data: the search box filters the list");

  // mods into the game (same format the game's own Custom Mod Sources screen writes)
  const gm = t.d.querySelector('[data-gamemod="nabloolife-strudel"]'); gm.checked = true; gm.dispatchEvent(new t.w.Event("change", { bubbles: true })); await wait(150);
  const src = JSON.parse(sh.config.get("modloader-custom-sources")); const e1 = src.find((x) => x.id === "launcher:nabloolife-strudel");
  ok(e1 && e1.kind === "file" && e1.on === true && e1.name === "Strudel" && src.some((x) => x.id === "custom:abc"), "data: a bundled mod is added to the game's custom sources and the existing entry stays");
  ok(Buffer.from(e1.code64, "base64").toString("utf8") === fs.readFileSync(path.join(www, "mods/nabloolife-strudel.js"), "utf8"), "data: the stored code is the mod, byte for byte (UTF-8 base64 like the game expects)");
  const gm2 = t.d.querySelector('[data-gamemod="nabloolife-strudel"]'); gm2.checked = false; gm2.dispatchEvent(new t.w.Event("change", { bubbles: true })); await wait(100);
  ok(!JSON.parse(sh.config.get("modloader-custom-sources")).some((x) => x.id === "launcher:nabloolife-strudel") && JSON.parse(sh.config.get("modloader-custom-sources")).length === 1, "data: switching it off removes only that entry");
  const so = t.d.querySelector('[data-source="custom:abc"]'); so.checked = false; so.dispatchEvent(new t.w.Event("change", { bubbles: true })); await wait(60);
  ok(JSON.parse(sh.config.get("modloader-custom-sources"))[0].on === false, "data: a mod added in the game can be switched off from here");
  t.click("[data-act=rm-source]"); await wait(80); ok(JSON.parse(sh.config.get("modloader-custom-sources")).length === 0, "data: ... and removed");

  // saves
  ok(/Ana Smith/.test(t.text()) && /Bo Smith ✝/.test(t.text()) && /Age 31/.test(t.text()), "data: saved lives are listed with name, age and a mark for the dead (read from the file's meta)");
  const delBtn = [...t.d.querySelectorAll("[data-act=del-save]")].find((b) => b.dataset.id === "L1"); delBtn.click(); await wait(100);
  ok(!sh.saves.has("L1") && sh.saves.has("L2") && JSON.parse(sh.config.get("bitlifepp-lives-index")).map((x) => x.id).join() === "L2", "data: deleting a life removes its file and its entry in the game's lives index");
  const imp = t.d.querySelector("#savepick"); const f = new t.w.File([life("L9", "Imported", 5, false)], "x.json"); Object.defineProperty(imp, "files", { value: [f], configurable: true }); imp.dispatchEvent(new t.w.Event("change", { bubbles: true })); await wait(150);
  ok(sh.saves.has("L9") && JSON.parse(sh.config.get("bitlifepp-lives-index"))[0].first === "Imported" && /Imported Smith/.test(t.text()), "data: importing a life writes the file and adds it to the lives index");
  const bad = new t.w.File(["not json"], "bad.json"); const imp2 = t.d.querySelector("#savepick"); Object.defineProperty(imp2, "files", { value: [bad], configurable: true }); imp2.dispatchEvent(new t.w.Event("change", { bubbles: true })); await wait(120);
  ok(/not valid JSON/.test(t.d.querySelector("#toasts").textContent) && sh.saves.size === 2, "data: a bad file is refused with a message");
  t.calls.length = 0; t.click("[data-act=backup]"); await wait(60); ok(t.calls.some((c) => c[0] === "sharedBackup") && /backups\/20260101-120000/.test(t.d.querySelector("#toasts").textContent), "data: Back up everything");

  // raw files
  ok(/fl-era/.test(t.text()) && /modloader-enabled/.test(t.text()), "data: every setting file is listed");
  t.d.querySelectorAll("[data-act=edit-file]").forEach((b) => { if (b.dataset.key === "fl-era") b.click(); }); await wait(60);
  const ta = t.d.querySelector(".modal textarea"); ok(ta && ta.value === "1800s", "data: opening a file shows its text");
  ta.value = "1900s"; t.d.querySelector("[data-m=save]").click(); await wait(80); ok(sh.config.get("fl-era") === "1900s" && !t.d.querySelector(".modal"), "data: editing and saving writes the file");
  t.d.querySelectorAll("[data-act=edit-file]").forEach((b) => { if (b.dataset.key === "fl-era") b.click(); }); await wait(60); t.d.querySelector("[data-m=del]").click(); await wait(80);
  ok(!sh.config.has("fl-era"), "data: a setting file can be deleted");

  // ---- browser preview (no native app)
  const dom = new JSDOM(fs.readFileSync(path.join(www, "index.html"), "utf8").replace(/<script src="app.js"><\/script>/, ""), { runScripts: "dangerously", url: "https://localhost/" });
  dom.window.fetch = async (u) => (u === "catalog.json" ? { ok: true, json: async () => ({ mods: [] }) } : { ok: false, status: 404, json: async () => ({}) });
  const sc = dom.window.document.createElement("script"); sc.textContent = fs.readFileSync(path.join(www, "app.js"), "utf8"); dom.window.document.body.appendChild(sc); await wait(150);
  ok(/Preview in a browser/.test(dom.window.document.querySelector("#main").textContent), "browser preview: explains that installing needs the app");

  // a script error must not leave a blank page
  const dom2 = new JSDOM(fs.readFileSync(path.join(www, "index.html"), "utf8").replace(/<script src="app.js"><\/script>/, ""), { runScripts: "dangerously", url: "https://localhost/" });
  dom2.window.Capacitor = { isNativePlatform: () => true, nativePromise: () => { throw new Error("bridge exploded"); }, addListener: () => {} };
  dom2.window.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  const s2 = dom2.window.document.createElement("script"); s2.textContent = fs.readFileSync(path.join(www, "app.js"), "utf8"); dom2.window.document.body.appendChild(s2); await wait(200);
  ok(dom2.window.document.querySelector("#main").children.length > 0, "a failing bridge still shows something on screen");

  console.log(fails ? `\n${fails} FAILED` : "\nall passed");
  process.exit(fails ? 1 : 0);
})();
