/* NaBlooLife Launcher — the interface. The heavy work (downloads, patching and signing, installing, the mod player) is done by the
 * native "Launcher" plugin; this file only decides what to ask it and shows the results. */
// If anything in this file throws, say so on screen instead of leaving a blank page.
window.addEventListener("error", (e) => {
  const m = document.getElementById("main");
  if (m && !m.children.length) m.innerHTML = '<div class="notice">The launcher hit an error: ' + String(e.message || e).replace(/[<&]/g, " ") + "</div>";
});
(() => {
  "use strict";
  const VERSION = "1.0.0";
  const OFFICIAL = "com.nabloolife.overhaul", PATCHED = "com.nabloolife.overhaux";
  const APK = "NaBlooLife.apk", PATCHED_FILE = "NaBlooLife-patched.apk";
  const DEFAULTS = { repo: "LordCrazyerOfLife/NaBlooLife-Overhaul", tag: "latest", gameUrl: "https://www.nabloolife.com/game.html", catalogUrl: "", rename: true };

  // ---- small helpers ---------------------------------------------------------------------------------------------------
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const store = {
    get(k, d) { try { const v = localStorage.getItem("nbl:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("nbl:" + k, JSON.stringify(v)); } catch (e) {} },
  };
  const cfg = () => Object.assign({}, DEFAULTS, store.get("cfg", {}));
  const mb = (n) => (n >= 1e9 ? (n / 1e9).toFixed(2) + " GB" : n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : n >= 1e3 ? Math.round(n / 1e3) + " KB" : n + " B");
  const when = (ms) => { try { return new Date(ms).toLocaleString(); } catch (e) { return ""; } };
  const toast = (text, kind) => {
    const t = document.createElement("div"); t.className = "toast " + (kind || ""); t.textContent = text; $("#toasts").appendChild(t);
    setTimeout(() => t.remove(), kind === "bad" ? 6000 : 3200);
  };

  // ---- the native plugin (a stand-in lets the screens be opened in a normal browser) ----------------------------------
  // Capacitor's native bridge (no bundler here) offers nativePromise(plugin, method, options) and addListener(plugin, event, callback).
  const cap = window.Capacitor;
  const native = !!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform() && typeof cap.nativePromise === "function");
  const none = () => Promise.reject(new Error("Open this in the launcher app on your phone."));
  const L = native
    ? new Proxy({}, { get: (_, method) => (method === "addListener" ? (event, cb) => cap.addListener("Launcher", event, cb) : (options) => cap.nativePromise("Launcher", method, options || {})) })
    : { getInstalled: () => Promise.resolve({ installed: false }), fileInfo: () => Promise.resolve({ exists: false }), listFiles: () => Promise.resolve({ files: [] }),
        freeSpace: () => Promise.resolve({ free: 5e10, total: 1e11 }), addListener: () => ({ remove() {} }),
        download: none, patch: none, install: none, launch: none, uninstall: none, deleteFile: () => Promise.resolve(), saveMod: () => Promise.resolve(),
        deleteMod: () => Promise.resolve(), openPlayer: none, canInstall: () => Promise.resolve({ allowed: true }) };

  // ---- state ---------------------------------------------------------------------------------------------------------------
  const S = {
    tab: store.get("tab", "home"),
    latest: null, latestErr: "", official: { installed: false }, patched: { installed: false },
    catalog: [], enabled: store.get("enabled", {}), custom: store.get("custom", []),
    busy: "", pct: 0, say: "", steps: [], result: null, files: [],
  };

  // ---- data ----------------------------------------------------------------------------------------------------------------
  async function loadCatalog() {
    let list = [];
    try { list = (await (await fetch("catalog.json")).json()).mods || []; } catch (e) {}
    const url = cfg().catalogUrl;
    if (url) {
      try { const r = (await (await fetch(url)).json()).mods || []; r.forEach((m) => { if (m.id && !list.some((x) => x.id === m.id)) list.push(Object.assign({ remote: true }, m)); }); } catch (e) { toast("Could not load the extra mod list.", "bad"); }
    }
    S.catalog = list.map((m) => Object.assign({ bundled: !m.url && !!m.file }, m));
  }
  const allMods = () => S.catalog.concat(S.custom.map((m) => Object.assign({ custom: true }, m)));
  const enabledMods = () => allMods().filter((m) => S.enabled[m.id]);

  async function loadLatest() {
    S.latest = null; S.latestErr = "";
    const c = cfg();
    try {
      const r = await fetch(`https://api.github.com/repos/${c.repo}/releases/tags/${encodeURIComponent(c.tag)}`, { headers: { Accept: "application/vnd.github+json" } });
      if (!r.ok) throw new Error("GitHub said " + r.status);
      const j = await r.json();
      const a = (j.assets || []).find((x) => x.name === APK) || (j.assets || []).find((x) => /\.apk$/i.test(x.name));
      if (!a) throw new Error("no APK in that release");
      S.latest = { name: a.name, size: a.size, updated: Date.parse(a.updated_at || j.published_at), url: a.browser_download_url, tag: j.tag_name, body: j.name || "" };
    } catch (e) { S.latestErr = e.message || String(e); }
  }
  async function loadInstalled() {
    try { S.official = await L.getInstalled({ package: OFFICIAL }); } catch (e) { S.official = { installed: false }; }
    try { S.patched = await L.getInstalled({ package: PATCHED }); } catch (e) { S.patched = { installed: false }; }
  }
  async function loadFiles() { try { S.files = (await L.listFiles()).files || []; } catch (e) { S.files = []; } }
  async function refresh() { await Promise.all([loadLatest(), loadInstalled(), loadFiles()]); render(); }

  const updateAvailable = () => S.official.installed && S.latest && S.latest.updated > (S.official.lastUpdate || 0) + 60000;

  // ---- progress events from the native side ------------------------------------------------------------------------------
  L.addListener && L.addListener("progress", (e) => { S.pct = e.total > 0 ? Math.round((100 * e.done) / e.total) : 0; S.say = e.total > 0 ? `${mb(e.done)} of ${mb(e.total)}` : mb(e.done); paintProgress(); });
  L.addListener && L.addListener("patchProgress", (e) => { S.pct = e.percent; S.say = e.what; paintProgress(); });
  function paintProgress() {
    const bar = $("#pbar > i"), txt = $("#ptxt");
    if (bar) bar.style.width = S.pct + "%";
    if (txt) txt.textContent = S.say;
  }
  const progressHtml = () => (S.busy ? `<div class="bar" id="pbar"><i style="width:${S.pct}%"></i></div><p class="small" id="ptxt">${esc(S.say)}</p>` : "");

  // ---- actions -------------------------------------------------------------------------------------------------------------
  async function ensureApk() {
    const need = S.latest;
    const info = await L.fileInfo({ name: APK });
    if (info.exists && need && info.size === need.size) { return { reused: true }; }
    if (!need) { if (info.exists) return { reused: true, unsure: true }; throw new Error("Can't reach GitHub to find the game (" + (S.latestErr || "offline") + ")."); }
    const free = (await L.freeSpace()).free;
    if (free < need.size * 1.3) throw new Error(`Not enough free space: need about ${mb(need.size * 1.3)}, have ${mb(free)}.`);
    S.say = "Downloading the game"; S.pct = 0; paintProgress();
    await L.download({ url: need.url, name: APK });
    return { reused: false };
  }
  async function run(kind, fn) {
    if (S.busy) return;
    S.busy = kind; S.pct = 0; S.say = ""; S.result = null; render();
    try { await fn(); } catch (e) { toast(e.message || String(e), "bad"); }
    S.busy = ""; await loadInstalled(); await loadFiles(); render();
  }
  const installOfficial = () => run("install", async () => { await ensureApk(); toast("Opening the installer…"); await L.install({ name: APK }); });
  const ensureModCode = async (m) => {
    if (!m.url || m.saved || m.bundled) return;
    const r = await fetch(m.url); if (!r.ok) throw new Error(`Could not download ${m.name} (${r.status}).`);
    await L.saveMod({ id: m.id, code: await r.text() }); m.saved = true;
  };
  const buildPatched = () => run("patch", async () => {
    const mods = enabledMods();
    S.steps = ["Get the game file", ...(mods.length ? ["Get " + mods.length + " mod" + (mods.length > 1 ? "s" : "")] : []), "Add the mods, rename, sign", "Ready to install"];
    const step = (n) => { S.stepAt = n; render(); };
    step(0); await ensureApk();
    step(1); for (const m of mods) await ensureModCode(m);
    step(mods.length ? 2 : 1);
    const res = await L.patch({ base: APK, out: PATCHED_FILE, rename: cfg().rename, mods: mods.map((m) => ({ id: m.id, name: m.name })) });
    S.result = res; S.stepAt = S.steps.length - 1;
    toast("Patched game ready.", "ok");
  });
  const installPatched = () => run("install", async () => { await L.install({ name: PATCHED_FILE }); });
  const play = (withMods) => run("play", async () => {
    const mods = withMods ? enabledMods() : [];
    for (const m of mods) await ensureModCode(m);
    await L.openPlayer({ url: cfg().gameUrl, mods: mods.map((m) => m.id) });
  });
  const launch = (pkg) => L.launch({ package: pkg }).catch((e) => toast(e.message, "bad"));
  const uninstall = (pkg) => { if (confirm("Uninstall this app? Its saves are erased with it.")) L.uninstall({ package: pkg }).catch((e) => toast(e.message, "bad")); };

  // ---- screens -------------------------------------------------------------------------------------------------------------
  const notice = () => (native ? "" : `<div class="notice">Preview in a browser: downloading, patching and installing only work inside the launcher app on your phone.</div>`);

  function home() {
    const o = S.official, l = S.latest, up = updateAvailable();
    const state = !o.installed ? `<span class="tag warn">Not installed</span>` : up ? `<span class="tag warn">Update available</span>` : l ? `<span class="tag ok">Up to date</span>` : `<span class="tag">Installed</span>`;
    return notice() + `
    <div class="card"><div class="big"><div class="ico">🎮</div><div class="grow"><h3>NaBlooLife</h3>
      <div>${state}${o.installed && o.versionName ? `<span class="tag">v${esc(o.versionName)}</span>` : ""}</div></div></div>
      <p>${l ? `Latest build: ${mb(l.size)}, published ${esc(when(l.updated))}.` : `Can't check for updates (${esc(S.latestErr || "offline")}).`}</p>
      ${o.installed && o.lastUpdate ? `<p class="small">Installed ${esc(when(o.lastUpdate))}.</p>` : ""}
      ${progressHtml()}
      <div class="btns">
        <button class="btn" data-act="install" ${S.busy || !l ? "disabled" : ""}>${!o.installed ? "Download &amp; install" : up ? "Update" : "Reinstall"}</button>
        ${o.installed ? `<button class="btn alt" data-act="open-official">Open</button>` : ""}
        ${o.installed ? `<button class="btn bad" data-act="uninstall-official">Uninstall</button>` : ""}
      </div></div>
    ${S.patched.installed ? `<div class="card"><div class="big"><div class="ico">🧩</div><div class="grow"><h3>Patched copy</h3><p>The game with your mods built in, installed next to the normal one with its own saves.</p></div></div>
      <div class="btns"><button class="btn" data-act="open-patched">Open</button><button class="btn bad" data-act="uninstall-patched">Uninstall</button></div></div>` : ""}
    <div class="card"><h3>Two ways to use mods</h3>
      <p><b>Patch</b> builds a copy of the game with the mods inside and installs it.<br><b>Play</b> runs the game inside the launcher with the mods switched on, with nothing to install.</p>
      <div class="btns"><button class="btn alt" data-tab-go="patch">Patch</button><button class="btn alt" data-tab-go="play">Play</button></div></div>`;
  }

  function modCard(m) {
    const on = !!S.enabled[m.id];
    return `<div class="card"><div class="mod"><div class="ico">${esc(m.icon || "🧩")}</div><div class="grow"><h3>${esc(m.name)}</h3>
      <div>${m.version ? `<span class="tag">v${esc(m.version)}</span>` : ""}${m.custom ? `<span class="tag">yours</span>` : ""}${m.bundled ? `<span class="tag">built in</span>` : ""}</div>
      <p>${esc(m.desc || "")}</p>${m.note ? `<p class="small">${esc(m.note)}</p>` : ""}
      ${m.custom ? `<div class="btns"><button class="btn bad" data-act="rm-mod" data-id="${esc(m.id)}">Remove</button></div>` : ""}</div>
      <label class="sw"><input type="checkbox" data-mod="${esc(m.id)}" ${on ? "checked" : ""}><span></span></label></div></div>`;
  }
  function mods() {
    const list = allMods(), n = enabledMods().length;
    return `<p class="small" style="margin:2px 4px 10px">${n} of ${list.length} switched on. These are used by <b>Patch</b> and <b>Play</b>.</p>` +
      list.map(modCard).join("") + `
    <div class="card"><h3>Add your own mod</h3><p>Pick a <code>.js</code> mod file, or give a link to one. Only add mods you trust: a mod can do anything the game can.</p>
      <div class="btns"><button class="btn alt" data-act="add-file">From a file…</button><button class="btn alt" data-act="add-url">From a link…</button></div>
      <input id="filepick" type="file" accept=".js,text/javascript" hidden></div>`;
  }

  function stepsHtml() {
    return S.steps.length ? `<ul class="steps">${S.steps.map((t, i) => `<li class="${i < (S.stepAt || 0) ? "done" : i === (S.stepAt || 0) && S.busy ? "now" : S.result && i <= (S.stepAt || 0) ? "done" : ""}">${esc(t)}</li>`).join("")}</ul>` : "";
  }
  function patch() {
    const list = enabledMods(), c = cfg(), base = S.files.find((f) => f.name === APK);
    return notice() + `
    <div class="card"><h3>Build a patched game</h3>
      <p>Takes the latest game, adds ${list.length ? "these mods" : "no mods (turn some on in Mods)"} and signs the copy so you can install it.</p>
      <div>${list.map((m) => `<span class="tag ok">${esc(m.icon || "")} ${esc(m.name)}</span>`).join("") || `<span class="tag">no mods</span>`}</div>
      <div class="row" style="margin-top:12px"><div class="grow"><b>Install next to the normal game</b><p class="small" style="margin:0">${c.rename ? "A second app with its own saves. Your normal game stays as it is." : "Replaces the normal game. Android needs the normal game uninstalled first, which erases its saves."}</p></div>
        <label class="sw"><input type="checkbox" data-cfg="rename" ${c.rename ? "checked" : ""}><span></span></label></div>
      ${stepsHtml()}${progressHtml()}
      <div class="btns"><button class="btn" data-act="build" ${S.busy ? "disabled" : ""}>${S.result ? "Build again" : "Build patched game"}</button></div></div>
    ${S.result ? `<div class="card"><h3>Ready</h3><p>${esc(S.result.name)} (${mb(S.result.size)}), ${S.result.mods} mod${S.result.mods === 1 ? "" : "s"}${S.result.renamed ? `, app id <code>${esc(S.result.finalPackage)}</code>` : ""}.</p>
      <div class="btns"><button class="btn" data-act="install-patched" ${S.busy ? "disabled" : ""}>Install</button></div></div>` : ""}
    <div class="card"><h3>Downloaded files</h3>
      ${S.files.length ? S.files.map((f) => `<p>${esc(f.name)} <span class="tag">${mb(f.size)}</span></p>`).join("") : `<p>Nothing downloaded yet.</p>`}
      ${base ? `<div class="btns"><button class="btn alt" data-act="clear-cache">Delete downloads</button></div>` : ""}</div>`;
  }

  function playTab() {
    const n = enabledMods().length;
    return notice() + `
    <div class="card"><div class="big"><div class="ico">▶</div><div class="grow"><h3>Play with mods</h3><p>Runs the game inside the launcher and switches on your ${n} mod${n === 1 ? "" : "s"}. Nothing to install.</p></div></div>
      ${progressHtml()}
      <div class="btns"><button class="btn" data-act="play" ${S.busy ? "disabled" : ""}>Play with ${n} mod${n === 1 ? "" : "s"}</button><button class="btn alt" data-act="play-plain" ${S.busy ? "disabled" : ""}>Play without mods</button></div></div>
    <div class="card"><h3>Good to know</h3>
      <p>• The game loads from <code>${esc(cfg().gameUrl)}</code>, so it needs the internet.</p>
      <p>• Saves here are the launcher's own. They are separate from the normal game app and from the patched copy.</p>
      <p>• Mods start each time the game starts. Switch them on or off in Mods first.</p></div>`;
  }

  function settings() {
    const c = cfg();
    return `<div class="card"><h3>Game source</h3>
      <label class="f">GitHub repository</label><input type="text" id="s-repo" value="${esc(c.repo)}" autocapitalize="off">
      <label class="f">Release tag</label><input type="text" id="s-tag" value="${esc(c.tag)}" autocapitalize="off">
      <label class="f">Game address (for Play)</label><input type="url" id="s-url" value="${esc(c.gameUrl)}" autocapitalize="off">
      <label class="f">Extra mod list address (optional)</label><input type="url" id="s-cat" value="${esc(c.catalogUrl)}" placeholder="https://…/catalog.json" autocapitalize="off">
      <div class="btns"><button class="btn" data-act="save-settings">Save</button><button class="btn alt" data-act="reset-settings">Reset</button></div></div>
    <div class="card"><h3>About</h3>
      <p>NaBlooLife Launcher ${VERSION}<br><span class="small">by Legally Distinct Studios</span></p>
      <p class="small">Patched copies are signed with the launcher's own key, so a later patch can update an earlier one. The patched app id is <code>${PATCHED}</code>.</p>
      <p class="small">Running ${native ? "inside the Android app" : "in a browser preview"}.</p></div>`;
  }

  const TABS = { home, mods, patch, play: playTab, settings };
  function render() {
    $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab));
    $("#main").innerHTML = TABS[S.tab]();
  }
  function go(tab) { S.tab = tab; store.set("tab", tab); render(); window.scrollTo(0, 0); }

  // ---- events --------------------------------------------------------------------------------------------------------------
  document.addEventListener("click", (e) => {
    const t = e.target.closest("#tabs button");
    if (t) return go(t.dataset.tab);
    const g = e.target.closest("[data-tab-go]");
    if (g) return go(g.dataset.tabGo);
    const a = e.target.closest("[data-act]");
    if (!a) return;
    const act = a.dataset.act;
    if (act === "install") return installOfficial();
    if (act === "open-official") return launch(OFFICIAL);
    if (act === "open-patched") return launch(PATCHED);
    if (act === "uninstall-official") return uninstall(OFFICIAL);
    if (act === "uninstall-patched") return uninstall(PATCHED);
    if (act === "build") return buildPatched();
    if (act === "install-patched") return installPatched();
    if (act === "play") return play(true);
    if (act === "play-plain") return play(false);
    if (act === "clear-cache") return L.deleteFile({}).then(() => refresh()).then(() => toast("Downloads deleted."));
    if (act === "add-file") return $("#filepick").click();
    if (act === "add-url") return addUrl();
    if (act === "rm-mod") return removeCustom(a.dataset.id);
    if (act === "save-settings") {
      store.set("cfg", { repo: $("#s-repo").value.trim() || DEFAULTS.repo, tag: $("#s-tag").value.trim() || DEFAULTS.tag, gameUrl: $("#s-url").value.trim() || DEFAULTS.gameUrl, catalogUrl: $("#s-cat").value.trim(), rename: cfg().rename });
      toast("Saved."); return loadCatalog().then(refresh);
    }
    if (act === "reset-settings") { store.set("cfg", {}); toast("Reset."); return loadCatalog().then(refresh); }
  });
  document.addEventListener("change", (e) => {
    const m = e.target.closest("[data-mod]");
    if (m) { S.enabled[m.dataset.mod] = m.checked; store.set("enabled", S.enabled); const k = $("#main > p.small"); if (k) { const all = allMods(); k.innerHTML = `${enabledMods().length} of ${all.length} switched on. These are used by <b>Patch</b> and <b>Play</b>.`; } return; }
    const c = e.target.closest("[data-cfg]");
    if (c) { store.set("cfg", Object.assign({}, cfg(), { [c.dataset.cfg]: c.checked })); return render(); }
    if (e.target.id === "filepick" && e.target.files[0]) {
      const f = e.target.files[0], r = new FileReader();
      r.onload = () => addCustom(f.name.replace(/\.js$/i, ""), String(r.result), "From a file");
      r.readAsText(f); e.target.value = "";
    }
  });
  function idFrom(name) { return "custom-" + String(name).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40); }
  async function addCustom(name, code, source) {
    if (!code.trim()) return toast("That file is empty.", "bad");
    const id = idFrom(name);
    try { await L.saveMod({ id, code }); } catch (e) { return toast(e.message || String(e), "bad"); }
    S.custom = S.custom.filter((m) => m.id !== id).concat([{ id, name, icon: "🧩", desc: `${source}, ${mb(code.length)}`, version: "" }]);
    store.set("custom", S.custom); S.enabled[id] = true; store.set("enabled", S.enabled); toast(name + " added and switched on.", "ok"); render();
  }
  async function addUrl() {
    const url = prompt("Link to a mod (.js file):");
    if (!url) return;
    try { const r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status); const name = decodeURIComponent(url.split("/").pop().split("?")[0] || "mod").replace(/\.js$/i, ""); await addCustom(name || "mod", await r.text(), "From a link"); }
    catch (e) { toast("Could not get that mod: " + (e.message || e), "bad"); }
  }
  async function removeCustom(id) {
    if (!confirm("Remove this mod?")) return;
    try { await L.deleteMod({ id }); } catch (e) {}
    S.custom = S.custom.filter((m) => m.id !== id); delete S.enabled[id]; store.set("custom", S.custom); store.set("enabled", S.enabled); render();
  }

  // ---- start ---------------------------------------------------------------------------------------------------------------
  window.NaBlooLauncher = { S, refresh, go, render, buildPatched, installOfficial, play, addCustom, enabledMods };
  loadCatalog().then(() => { render(); return refresh(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !S.busy) refresh(); });   // back from the installer: show the new state
})();
