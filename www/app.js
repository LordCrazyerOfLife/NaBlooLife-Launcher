/* NaBlooLife Launcher — Home only: pick a branch of the game, then install, update, open or uninstall it.
 * The heavy work (downloading and installing the APK) is done by the native "Launcher" plugin; this file only decides
 * what to ask it and shows the results.
 *
 * Where the APKs come from: the game repo's workflow builds every branch and publishes the APK to a release:
 *   main          -> the release tagged "latest"
 *   other branch  -> the release tagged "branch-<name>" (lowercase, anything but a-z 0-9 . _ - becomes "-")
 * Every build is signed with the same key, so switching branches installs over the current game (saves are kept). */
// If anything in this file throws, say so on screen instead of leaving a blank page.
window.addEventListener("error", (e) => {
  const m = document.getElementById("main");
  if (m && !m.children.length) m.innerHTML = '<div class="notice">The launcher hit an error: ' + String(e.message || e).replace(/[<&]/g, " ") + "</div>";
});
(() => {
  "use strict";
  const REPO = "LordCrazyerOfLife/NaBlooLife-Overhaul";
  const GAME_PACKAGE = "com.nabloolife.overhaul";
  const MAIN_BRANCH = "main";

  // ---- small helpers ---------------------------------------------------------------------------------------------------
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const store = {
    get(k, d) { try { const v = localStorage.getItem("nbl:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("nbl:" + k, JSON.stringify(v)); } catch (e) {} },
  };
  const mb = (n) => (n >= 1e9 ? (n / 1e9).toFixed(2) + " GB" : n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : n >= 1e3 ? Math.round(n / 1e3) + " KB" : n + " B");
  const when = (ms) => { try { return new Date(ms).toLocaleString(); } catch (e) { return ""; } };
  const toast = (text, kind) => {
    const t = document.createElement("div"); t.className = "toast " + (kind || ""); t.textContent = text; $("#toasts").appendChild(t);
    setTimeout(() => t.remove(), kind === "bad" ? 6000 : 3200);
  };
  /** The release tag that holds a branch's APK (must match the game workflow's naming). */
  const tagFor = (branch) => (branch === MAIN_BRANCH ? "latest" : "branch-" + safeName(branch));
  const safeName = (branch) => String(branch).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  /** Each branch's APK is kept under its own file name, so switching back doesn't download it again. */
  const apkFile = (branch) => "NaBlooLife-" + safeName(branch) + ".apk";

  // ---- the native plugin (a stand-in lets the screen be opened in a normal browser) ----------------------------------
  const cap = window.Capacitor;
  const native = !!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform() && typeof cap.nativePromise === "function");
  const none = () => Promise.reject(new Error("Open this in the launcher app on your phone."));
  const L = native
    ? new Proxy({}, { get: (_, method) => (method === "addListener" ? (event, cb) => cap.addListener("Launcher", event, cb) : (options) => cap.nativePromise("Launcher", method, options || {})) })
    : { getInstalled: () => Promise.resolve({ installed: false }), fileInfo: () => Promise.resolve({ exists: false }),
        freeSpace: () => Promise.resolve({ free: 5e10, total: 1e11 }), addListener: () => ({ remove() {} }),
        download: none, install: none, launch: none, uninstall: none, deleteFile: () => Promise.resolve() };

  // ---- state ---------------------------------------------------------------------------------------------------------------
  const S = {
    branch: store.get("branch", MAIN_BRANCH), // the branch you picked
    builds: [], // [{ branch, tag, size, updated, url }] branches that have an APK
    buildsErr: "",
    installed: { installed: false },
    installedBranch: store.get("installedBranch", null), // which branch the installed game came from
    busy: "", pct: 0, say: "",
  };
  const chosen = () => S.builds.find((b) => b.branch === S.branch) || null;

  // ---- data ----------------------------------------------------------------------------------------------------------------
  /** Every branch of the game that has a built APK, newest first, with main at the top. */
  async function loadBuilds() {
    S.buildsErr = "";
    try {
      const api = (path) => fetch(`https://api.github.com/repos/${REPO}/${path}`, { headers: { Accept: "application/vnd.github+json" } });
      const [branchesRes, releasesRes] = await Promise.all([api("branches?per_page=100"), api("releases?per_page=100")]);
      if (!branchesRes.ok) throw new Error("GitHub said " + branchesRes.status);
      if (!releasesRes.ok) throw new Error("GitHub said " + releasesRes.status);
      const branches = (await branchesRes.json()).map((b) => b.name);
      const releases = await releasesRes.json();
      const builds = [];
      for (const branch of branches) {
        const release = releases.find((r) => r.tag_name === tagFor(branch));
        const asset = release && ((release.assets || []).find((a) => a.name === "NaBlooLife.apk") || (release.assets || []).find((a) => /\.apk$/i.test(a.name)));
        if (asset) builds.push({ branch, tag: release.tag_name, size: asset.size, updated: Date.parse(asset.updated_at || release.published_at), url: asset.browser_download_url });
      }
      builds.sort((a, b) => (a.branch === MAIN_BRANCH ? -1 : b.branch === MAIN_BRANCH ? 1 : b.updated - a.updated));
      S.builds = builds;
      if (!chosen() && builds.length) S.branch = builds[0].branch;
    } catch (e) { S.builds = []; S.buildsErr = e.message || String(e); }
  }
  async function loadInstalled() {
    try { S.installed = await L.getInstalled({ package: GAME_PACKAGE }); } catch (e) { S.installed = { installed: false }; }
  }
  async function refresh() { await Promise.all([loadBuilds(), loadInstalled()]); render(); }

  /** An update is available when the picked branch's build is newer than the installed game, or it's another branch. */
  const updateAvailable = () => {
    const build = chosen();
    if (!S.installed.installed || !build) return false;
    if (S.installedBranch && S.installedBranch !== build.branch) return true;
    return build.updated > (S.installed.lastUpdate || 0) + 60000;
  };

  // ---- progress events from the native side ------------------------------------------------------------------------------
  L.addListener && L.addListener("progress", (e) => { S.pct = e.total > 0 ? Math.round((100 * e.done) / e.total) : 0; S.say = e.total > 0 ? `${mb(e.done)} of ${mb(e.total)}` : mb(e.done); paintProgress(); });
  function paintProgress() {
    const bar = $("#pbar > i"), txt = $("#ptxt");
    if (bar) bar.style.width = S.pct + "%";
    if (txt) txt.textContent = S.say;
  }
  const progressHtml = () => (S.busy ? `<div class="bar" id="pbar"><i style="width:${S.pct}%"></i></div><p class="small" id="ptxt">${esc(S.say)}</p>` : "");

  // ---- actions -------------------------------------------------------------------------------------------------------------
  async function run(kind, fn) {
    if (S.busy) return;
    S.busy = kind; S.pct = 0; S.say = ""; render();
    try { await fn(); } catch (e) { toast(e.message || String(e), "bad"); }
    S.busy = ""; await loadInstalled(); render();
  }
  /** Downloads the picked branch's APK, unless the same file is already on the phone. */
  async function ensureApk(build) {
    const name = apkFile(build.branch);
    const info = await L.fileInfo({ name });
    if (info.exists && info.size === build.size) return name;
    const free = (await L.freeSpace()).free;
    if (free < build.size * 1.3) throw new Error(`Not enough free space: need about ${mb(build.size * 1.3)}, have ${mb(free)}.`);
    S.say = "Downloading the game"; S.pct = 0; paintProgress();
    await L.download({ url: build.url, name });
    return name;
  }
  const install = () => run("install", async () => {
    const build = chosen();
    if (!build) throw new Error("That branch has no build to install yet.");
    const name = await ensureApk(build);
    toast("Opening the installer…");
    await L.install({ name });
    S.installedBranch = build.branch;
    store.set("installedBranch", build.branch);
  });
  const launch = () => L.launch({ package: GAME_PACKAGE }).catch((e) => toast(e.message, "bad"));
  const uninstall = () => {
    if (confirm("Uninstall the game? Its saves are erased with it.")) L.uninstall({ package: GAME_PACKAGE }).catch((e) => toast(e.message, "bad"));
  };

  // ---- the screen ----------------------------------------------------------------------------------------------------------
  const notice = () => (native ? "" : `<div class="notice">Preview in a browser: downloading and installing only work inside the launcher app on your phone.</div>`);

  function branchPicker() {
    if (!S.builds.length) return `<p>${S.buildsErr ? `Can't reach GitHub to list the builds (${esc(S.buildsErr)}).` : "Looking for builds…"}</p>`;
    const options = S.builds
      .map((b) => `<option value="${esc(b.branch)}"${b.branch === S.branch ? " selected" : ""}>${esc(b.branch)}${b.branch === MAIN_BRANCH ? " (stable)" : ""}</option>`)
      .join("");
    return `<label class="small" for="branch">Branch</label><select id="branch" ${S.busy ? "disabled" : ""}>${options}</select>`;
  }

  function home() {
    const game = S.installed, build = chosen(), update = updateAvailable();
    const state = !game.installed
      ? `<span class="tag warn">Not installed</span>`
      : update ? `<span class="tag warn">Update available</span>` : build ? `<span class="tag ok">Up to date</span>` : `<span class="tag">Installed</span>`;
    const buttonText = !game.installed ? "Download &amp; install" : update ? (S.installedBranch && build && S.installedBranch !== build.branch ? "Switch to this branch" : "Update") : "Reinstall";
    return notice() + `
    <div class="card"><div class="big"><div class="ico">🎮</div><div class="grow"><h3>NaBlooLife</h3>
      <div>${state}${game.installed && game.versionName ? `<span class="tag">v${esc(game.versionName)}</span>` : ""}${game.installed && S.installedBranch ? `<span class="tag">${esc(S.installedBranch)}</span>` : ""}</div></div></div>
      ${branchPicker()}
      ${build ? `<p>Build of <b>${esc(build.branch)}</b>: ${mb(build.size)}, published ${esc(when(build.updated))}.</p>` : ""}
      ${game.installed && game.lastUpdate ? `<p class="small">Installed ${esc(when(game.lastUpdate))}${S.installedBranch ? ` from ${esc(S.installedBranch)}` : ""}.</p>` : ""}
      ${progressHtml()}
      <div class="btns">
        <button class="btn" data-act="install" ${S.busy || !build ? "disabled" : ""}>${buttonText}</button>
        ${game.installed ? `<button class="btn alt" data-act="open">Open</button>` : ""}
        ${game.installed ? `<button class="btn bad" data-act="uninstall">Uninstall</button>` : ""}
      </div>
      <p class="small">Every branch installs as the same app, so switching branches keeps your saves.</p></div>
    <div class="btns"><button class="btn alt" data-act="refresh" ${S.busy ? "disabled" : ""}>Check for new builds</button>
      <button class="btn alt" data-act="clear-downloads" ${S.busy ? "disabled" : ""}>Delete downloaded APKs</button></div>`;
  }

  function render() { $("#main").innerHTML = home(); }

  // ---- events --------------------------------------------------------------------------------------------------------------
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-act]");
    if (!a) return;
    const act = a.dataset.act;
    if (act === "install") return install();
    if (act === "open") return launch();
    if (act === "uninstall") return uninstall();
    if (act === "refresh") return refresh().then(() => toast("Builds refreshed."));
    if (act === "clear-downloads") return L.deleteFile({}).then(() => toast("Downloaded APKs deleted."));
  });
  document.addEventListener("change", (e) => {
    if (e.target.id !== "branch") return;
    S.branch = e.target.value;
    store.set("branch", S.branch);
    render();
  });

  window.NaBlooLauncher = { S, refresh, render, install };
  render();
  refresh();
})();
