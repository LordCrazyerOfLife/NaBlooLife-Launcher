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
        deleteMod: () => Promise.resolve(), openPlayer: none, canInstall: () => Promise.resolve({ allowed: true }),
        sharedStatus: () => Promise.resolve({ access: false, root: "/storage/emulated/0/NaBlooLife", exists: false }), requestSharedAccess: none, sharedList: none, sharedRead: none, sharedWrite: none, sharedDelete: none, sharedBackup: none };

  // ---- state ---------------------------------------------------------------------------------------------------------------
  const S = {
    tab: store.get("tab", "home"),
    latest: null, latestErr: "", official: { installed: false }, patched: { installed: false },
    catalog: [], enabled: store.get("enabled", {}), custom: store.get("custom", []),
    busy: "", pct: 0, say: "", steps: [], result: null, files: [],
    packs: [], shared: { access: false, root: "", exists: false, config: [], saves: [], enabled: {}, sources: [], err: "" },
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
    try { S.packs = (await (await fetch("packs.json")).json()).packs || []; } catch (e) { S.packs = []; }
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
  // ---- the shared NaBlooLife folder ------------------------------------------------------------------------------------
  // The game keeps one file per setting (config/KEY.json, the value as the game wrote it) and one per saved life (saves/ID.json).
  function extractMeta(head) {                     // the readable {"id":..,"summary":{..}} near the start of a save file
    const i = String(head || "").indexOf('"meta":'); if (i < 0) return null;
    const j = head.indexOf("{", i); if (j < 0) return null;
    let depth = 0, str = false, esc = false;
    for (let k = j; k < head.length; k++) {
      const c = head[k];
      if (str) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') str = false; }
      else if (c === '"') str = true; else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) { try { return JSON.parse(head.slice(j, k + 1)); } catch (e) { return null; } }
    }
    return null;
  }
  // which game's files: the normal app or the patched copy (both can be installed)
  const sharedPkg = () => { const t = cfg().dataTarget; if (t === "copy") return PATCHED; if (t === "official") return OFFICIAL; return S.official.installed || !S.patched.installed ? OFFICIAL : PATCHED; };
  const SH = (method, o) => L[method](Object.assign({ pkg: sharedPkg() }, o || {}));
  const cfgGet = async (key, dflt) => { const r = await SH("sharedRead", { kind: "config", name: key }); if (r.value == null) return dflt; try { return JSON.parse(r.value); } catch (e) { return dflt; } };
  const cfgSet = (key, val) => SH("sharedWrite", { kind: "config", name: key, value: JSON.stringify(val) });
  async function loadShared() {
    const sh = S.shared;
    try {
      const st = await SH("sharedStatus");
      Object.assign(sh, { access: !!st.access, root: st.root || "", exists: !!st.exists, installed: st.installed !== false, supported: st.supported !== false, pkg: st.pkg || sharedPkg(), err: "" });
      if (!sh.access) { sh.config = []; sh.saves = []; return; }
      const l = await SH("sharedList");
      sh.config = l.config || [];
      sh.saves = (l.saves || []).map((f) => { const m = extractMeta(f.head) || {}; return { id: f.name, size: f.size, modified: f.modified, summary: m.summary || null }; });
      const en = await cfgGet("modloader-enabled", {}); sh.enabled = en && typeof en === "object" ? en : {};
      const src = await cfgGet("modloader-custom-sources", []); sh.sources = Array.isArray(src) ? src : [];
    } catch (e) { sh.err = e.message || String(e); }
  }
  async function refresh() { await Promise.all([loadLatest(), loadInstalled(), loadFiles(), loadShared()]); render(); }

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


  // ---- Data tab: the game's own files -----------------------------------------------------------------------------------
  const b64 = (text) => { const bytes = new TextEncoder().encode(text); let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); };
  const isPackOn = (id) => S.shared.enabled[id] !== false;                  // the game's rule: on unless set to false
  const sourceOn = (x) => x.on !== false;
  const gameMod = (m) => S.shared.sources.find((x) => x.id === "launcher:" + m.id);

  function dataTab() {
    const sh = S.shared;
    if (!native) return notice();
    const both = S.official.installed && S.patched.installed;
    const which = both ? `<div class="card"><h3>Which game</h3><div class="btns"><button class="btn ${sharedPkg() === OFFICIAL ? "" : "alt"}" data-act="target" data-t="official">Normal game</button><button class="btn ${sharedPkg() === PATCHED ? "" : "alt"}" data-act="target" data-t="copy">Patched copy</button></div></div>` : "";
    if (!sh.installed) return which + `<div class="card"><h3>Install the game first</h3><p>The game keeps its saves and settings in its own files. Install it on the Home tab, then come back.</p></div>`;
    if (!sh.supported) return which + `<div class="card"><h3>Update the game</h3><p>This version of the game keeps its data inside its web view, where the launcher can't reach it. The file-storage version shares it with the launcher once you allow it.</p></div>`;
    if (!sh.access) {
      return which + `<div class="card"><h3>Game files</h3>
        <p>The game keeps its saves and settings as files in its own private folder. Allow the launcher to manage them and it can switch content packs on or off, add mods to the game, and back up or manage your saved lives.</p>
        <p class="small">Android will ask: “Allow NaBlooLife Launcher to manage NaBlooLife saves and settings?” No other app gets access, and no storage permission is needed.</p>
        <div class="btns"><button class="btn" data-act="allow-files">Allow access</button></div></div>`;
    }
    const packs = S.packs, onCount = packs.filter((p) => isPackOn(p.id)).length;
    const games = S.catalog.filter((m) => m.bundled || m.file);
    const others = sh.sources.filter((x) => !String(x.id).startsWith("launcher:"));
    return (sh.err ? `<div class="notice">${esc(sh.err)}</div>` : "") + `
    ${which}<div class="card"><h3>Game files</h3><p>${sh.pkg === PATCHED ? "Patched copy" : "Normal game"} <code>${esc(sh.pkg)}</code></p>
      <p class="small">${sh.config.length} setting files · ${sh.saves.length} saved lives. Change things while the game is closed; it reads them when it starts.</p>
      <div class="btns"><button class="btn alt" data-act="backup">Back up everything</button><button class="btn alt" data-act="reload-shared">Refresh</button></div></div>

    <h2>Content packs &amp; game mods</h2>
    <div class="card"><div class="row"><div class="grow"><b id="packcount">${onCount} of ${packs.length} on</b></div><button class="btn alt" data-act="packs-on">All on</button><button class="btn alt" data-act="packs-off">All off</button></div>
      <input type="text" class="find" id="packfind" placeholder="Search" autocapitalize="off">
      <div class="list" id="packlist">${packs.map((p) => `<div class="it" data-name="${esc((p.name + " " + p.id).toLowerCase())}"><div class="grow"><b>${esc(p.name)}</b><span>${esc(p.kind === "mod" ? "Game mod. " : "")}${esc(p.desc)}</span></div><label class="sw"><input type="checkbox" data-pack="${esc(p.id)}" ${isPackOn(p.id) ? "checked" : ""}><span></span></label></div>`).join("")}</div></div>

    <h2>Mods in the game</h2>
    <div class="card"><p class="small" style="margin-top:0">Switching one on puts it in the game's own Custom Mod Sources list. Switching it off removes it.</p>
      <div class="list">${games.map((m) => `<div class="it"><div class="grow"><b>${esc(m.icon || "")} ${esc(m.name)}</b><span>${esc(m.desc || "")}</span></div><label class="sw"><input type="checkbox" data-gamemod="${esc(m.id)}" ${gameMod(m) && sourceOn(gameMod(m)) ? "checked" : ""}><span></span></label></div>`).join("")}
      ${others.map((x) => `<div class="it"><div class="grow"><b>${esc(x.name || x.id)}</b><span>Added in the game</span></div><button class="btn bad" data-act="rm-source" data-id="${esc(x.id)}">Remove</button><label class="sw"><input type="checkbox" data-source="${esc(x.id)}" ${sourceOn(x) ? "checked" : ""}><span></span></label></div>`).join("")}</div></div>

    <h2>Saved lives</h2>
    <div class="card">${sh.saves.length ? `<div class="list">${sh.saves.map((v) => { const m = v.summary || {}; const name = m.first ? `${m.first} ${m.last || ""}`.trim() : v.id; return `<div class="it"><div class="grow"><b>${esc(name)}${m.dead ? " ✝" : ""}</b><span>${m.age != null ? "Age " + esc(m.age) + " · " : ""}${m.country ? esc(m.country) + " · " : ""}${mb(v.size)} · ${esc(when(m.savedAt || v.modified))}</span></div><button class="btn bad" data-act="del-save" data-id="${esc(v.id)}">Delete</button></div>`; }).join("")}</div>` : `<p>No saved lives yet.</p>`}
      <div class="btns"><button class="btn alt" data-act="import-save">Import a life…</button></div><input id="savepick" type="file" accept=".json,application/json" hidden></div>

    <h2>All setting files</h2>
    <div class="card"><div class="list">${sh.config.map((f) => `<div class="it"><div class="grow"><b>${esc(f.name)}</b><span>${mb(f.size)}</span></div><button class="btn alt" data-act="edit-file" data-key="${esc(f.name)}">Open</button></div>`).join("") || "<p>No setting files yet.</p>"}</div></div>`;
  }

  const packBusy = { p: Promise.resolve() };
  const queue = (fn) => (packBusy.p = packBusy.p.then(fn).catch((e) => toast(e.message || String(e), "bad")));
  const setPacks = (mut) => queue(async () => {                   // always read the file first: never overwrite what the game or you changed
    const cur = await cfgGet("modloader-enabled", {}); const m = cur && typeof cur === "object" ? cur : {};
    mut(m); await cfgSet("modloader-enabled", m); S.shared.enabled = m;
    const c = $("#packcount"); if (c) c.textContent = `${S.packs.filter((p) => isPackOn(p.id)).length} of ${S.packs.length} on`;
  });
  const setSources = (mut) => queue(async () => {
    const cur = await cfgGet("modloader-custom-sources", []); const list = Array.isArray(cur) ? cur : [];
    const next = await mut(list); await cfgSet("modloader-custom-sources", next); S.shared.sources = next;
  });
  async function setGameMod(id, on) {
    const m = S.catalog.find((x) => x.id === id); if (!m) return;
    const code = on ? await (async () => { const r = await fetch(m.file); if (!r.ok) throw new Error(`Could not read ${m.name} (${r.status}).`); return r.text(); })() : "";
    await setSources(async (list) => { const rest = list.filter((x) => x.id !== "launcher:" + id); if (on) rest.push({ kind: "file", id: "launcher:" + id, name: m.name, code64: b64(code), on: true }); return rest; });
    toast(on ? `${m.name} added to the game.` : `${m.name} removed.`, "ok");
  }
  const delSave = (id) => queue(async () => {
    if (!confirm("Delete this life? It can't be undone. Back up first if you are unsure.")) return;
    await SH("sharedDelete", { kind: "save", name: id });
    const idx = await cfgGet("bitlifepp-lives-index", []);
    if (Array.isArray(idx)) await cfgSet("bitlifepp-lives-index", idx.filter((x) => x && x.id !== id));
    await loadShared(); render(); toast("Deleted.");
  });
  const importSave = (text) => queue(async () => {
    let j; try { j = JSON.parse(text); } catch (e) { throw new Error("That file is not valid JSON."); }
    const id = j && (j.nbl === 1 ? j.meta && j.meta.id : j.id); const summary = j && (j.nbl === 1 ? j.meta && j.meta.summary : j.summary);
    if (id == null) throw new Error("That file does not look like a NaBlooLife save.");
    if (S.shared.saves.some((v) => v.id === String(id)) && !confirm("A life with this id is already saved. Replace it?")) return;
    await SH("sharedWrite", { kind: "save", name: String(id), value: text });
    if (summary) { const idx = await cfgGet("bitlifepp-lives-index", []); const rest = (Array.isArray(idx) ? idx : []).filter((x) => x && x.id !== String(id)); rest.unshift(summary); await cfgSet("bitlifepp-lives-index", rest); }
    await loadShared(); render(); toast("Life imported.", "ok");
  });
  async function editFile(key) {
    const r = await SH("sharedRead", { kind: "config", name: key }); const value = r.value == null ? "" : r.value;
    const big = value.length > 400000;
    const m = document.createElement("div"); m.className = "modal";
    m.innerHTML = `<div><h3>${esc(key)}</h3><p class="small">${big ? "This file is large, so it is shown read-only. " : "Edit the text, then Save. "}Change files only while the game is closed.</p><textarea spellcheck="false" ${big ? "readonly" : ""}></textarea>
      <div class="btns"><button class="btn" data-m="save" ${big ? "disabled" : ""}>Save</button><button class="btn bad" data-m="del">Delete file</button><button class="btn alt" data-m="x">Close</button></div></div>`;
    m.querySelector("textarea").value = big ? value.slice(0, 20000) + "\n… (" + mb(value.length) + " in total)" : value;
    document.body.appendChild(m);
    m.addEventListener("click", async (e) => {
      const a = e.target.closest("[data-m]"); if (!a && e.target !== m) return;
      const k = a ? a.dataset.m : "x";
      try {
        if (k === "save") { await SH("sharedWrite", { kind: "config", name: key, value: m.querySelector("textarea").value }); toast("Saved.", "ok"); }
        if (k === "del") { if (!confirm("Delete this file? The game falls back to its default for this setting.")) return; await SH("sharedDelete", { kind: "config", name: key }); toast("Deleted."); }
      } catch (err) { return toast(err.message || String(err), "bad"); }
      m.remove(); if (k !== "x") { await loadShared(); render(); }
    });
  }

  const TABS = { home, mods, data: dataTab, patch, play: playTab, settings };
  function render() {
    $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab));
    $("#main").innerHTML = TABS[S.tab]();
  }
  function go(tab) { S.tab = tab; store.set("tab", tab); render(); window.scrollTo(0, 0); if (tab === "data" && native) loadShared().then(() => S.tab === "data" && render()); }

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
    if (act === "allow-files") return SH("requestSharedAccess").catch((e) => toast(e.message, "bad"));
    if (act === "reload-shared") return loadShared().then(render);
    if (act === "target") { store.set("cfg", Object.assign({}, cfg(), { dataTarget: a.dataset.t })); return loadShared().then(render); }
    if (act === "backup") return SH("sharedBackup").then((r) => toast("Backed up to " + r.path, "ok")).catch((e) => toast(e.message || String(e), "bad"));
    if (act === "packs-on" || act === "packs-off") { const on = act === "packs-on"; return setPacks((m) => S.packs.filter((p) => p.kind === "pack").forEach((p) => (m[p.id] = on))).then(render); }
    if (act === "rm-source") return setSources((l) => l.filter((x) => x.id !== a.dataset.id)).then(render);
    if (act === "del-save") return delSave(a.dataset.id);
    if (act === "import-save") return $("#savepick").click();
    if (act === "edit-file") return editFile(a.dataset.key).catch((e) => toast(e.message || String(e), "bad"));
    if (act === "add-file") return $("#filepick").click();
    if (act === "add-url") return addUrl();
    if (act === "rm-mod") return removeCustom(a.dataset.id);
    if (act === "save-settings") {
      store.set("cfg", { repo: $("#s-repo").value.trim() || DEFAULTS.repo, tag: $("#s-tag").value.trim() || DEFAULTS.tag, gameUrl: $("#s-url").value.trim() || DEFAULTS.gameUrl, catalogUrl: $("#s-cat").value.trim(), rename: cfg().rename });
      toast("Saved."); return loadCatalog().then(refresh);
    }
    if (act === "reset-settings") { store.set("cfg", {}); toast("Reset."); return loadCatalog().then(refresh); }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id !== "packfind") return;
    const q = e.target.value.toLowerCase().trim();
    $$("#packlist .it").forEach((r) => { r.hidden = !!q && !r.dataset.name.includes(q); });
  });
  document.addEventListener("change", (e) => {
    const m = e.target.closest("[data-mod]");
    if (m) { S.enabled[m.dataset.mod] = m.checked; store.set("enabled", S.enabled); const k = $("#main > p.small"); if (k) { const all = allMods(); k.innerHTML = `${enabledMods().length} of ${all.length} switched on. These are used by <b>Patch</b> and <b>Play</b>.`; } return; }
    const pk = e.target.closest("[data-pack]");
    if (pk) { const id = pk.dataset.pack, on = pk.checked; return void setPacks((m) => { m[id] = on; }); }
    const gm = e.target.closest("[data-gamemod]");
    if (gm) { const id = gm.dataset.gamemod, on = gm.checked; return void setGameMod(id, on).catch((err) => { gm.checked = !on; toast(err.message || String(err), "bad"); }); }
    const so = e.target.closest("[data-source]");
    if (so) { const id = so.dataset.source, on = so.checked; return void setSources((l) => l.map((x) => (x.id === id ? Object.assign({}, x, { on }) : x))); }
    if (e.target.id === "savepick" && e.target.files[0]) { const f = e.target.files[0], r = new FileReader(); r.onload = () => importSave(String(r.result)); r.readAsText(f); e.target.value = ""; return; }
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
