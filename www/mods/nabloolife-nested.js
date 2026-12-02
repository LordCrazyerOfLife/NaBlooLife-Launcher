/*  NaBlooLife in NaBlooLife  —  the whole game, running in a window inside the game.
 *  Standalone: no game API, no Modding API. It only reads the game's own files (the ones your browser already loads).
 *
 *  The inner game gets its OWN save data: its localStorage and IndexedDB are redirected to separate names, so it can
 *  never read, overwrite or corrupt the real game's saves, and it starts with no mods. Its "is the game already open in
 *  another tab?" channel is separate too, so the two games never pause each other. (Cookies are still shared.)
 *  Add this mod inside the inner game (Custom Mod Sources) and you get a game in a game in a game. Each level keeps separate saves.
 *
 *  Install: Main Menu → Mods → Custom Mod Sources → add this file. A small ⧉ button appears (drag it anywhere).
 *  Its switch in Custom Mod Sources turns it fully on and off: off removes the button, the window and the inner game.
 */
(function nestedMod() {
  const ONLINE = "https://www.nabloolife.com/game.html";
  const KEY = "nabloolife-nested:";
  const DEPTH = (window.__nblDepth || 0) + 1;           // 1 for the first game-in-game, 2 for the next one, …
  const PREFIX = `nabloolife-inner-${DEPTH}:`;

  const store = {
    get(k, d) { try { const v = localStorage.getItem(KEY + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) {} },
  };
  const toast = (text) => {
    const t = document.createElement("div"); t.className = "nblToast"; t.textContent = text; document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  };

  // ---- storage isolation: this script runs first inside the inner game's page ---------------------------------------
  const isolation = (gameUrl) => `<script>(function(){try{
var P=${JSON.stringify(PREFIX)};window.__nblDepth=${DEPTH};window.__nblGameUrl=${JSON.stringify(gameUrl)};window.__nblErrors=[];window.addEventListener("error",function(e){window.__nblErrors.push(String(e.message||e.type)+(e.filename?" ("+String(e.filename).split("/").pop()+":"+e.lineno+")":""))});window.addEventListener("unhandledrejection",function(e){window.__nblErrors.push("promise: "+String(e.reason&&e.reason.message||e.reason))});window.__nblRealLS=window.localStorage;window.__nblRealIDB=window.indexedDB;
function wrap(real){
  var api={
    getItem:function(k){return real.getItem(P+k)},
    setItem:function(k,v){real.setItem(P+k,String(v))},
    removeItem:function(k){real.removeItem(P+k)},
    clear:function(){keys().forEach(function(k){real.removeItem(P+k)})},
    key:function(i){var a=keys();return i<a.length?a[i]:null}
  };
  function keys(){var o=[];for(var i=0;i<real.length;i++){var k=real.key(i);if(k&&k.indexOf(P)===0)o.push(k.slice(P.length))}return o}
  return new Proxy(api,{
    get:function(_,k){if(k==="length")return keys().length;if(typeof k==="symbol")return undefined;if(k in api)return api[k];var v=real.getItem(P+k);return v===null?undefined:v},
    set:function(_,k,v){real.setItem(P+k,String(v));return true},
    deleteProperty:function(_,k){real.removeItem(P+k);return true},
    has:function(_,k){return k in api||(typeof k==="string"&&real.getItem(P+k)!==null)},
    ownKeys:function(){return keys()},
    getOwnPropertyDescriptor:function(_,k){var v=typeof k==="string"?real.getItem(P+k):null;return v===null?undefined:{value:v,enumerable:true,configurable:true,writable:true}}
  });
}
Object.defineProperty(window,"localStorage",{value:wrap(window.localStorage),configurable:true});
try{Object.defineProperty(window,"sessionStorage",{value:wrap(window.sessionStorage),configurable:true})}catch(e){}
var r=window.indexedDB;
if(r)Object.defineProperty(window,"indexedDB",{configurable:true,value:{
  open:function(n,v){return v===undefined?r.open(P+n):r.open(P+n,v)},
  deleteDatabase:function(n){return r.deleteDatabase(P+n)},
  cmp:function(a,b){return r.cmp(a,b)},
  databases:function(){return r.databases?r.databases().then(function(l){return l.filter(function(d){return d.name.indexOf(P)===0}).map(function(d){return{name:d.name.slice(P.length),version:d.version}})}):Promise.resolve([])}
}});
var BC=window.BroadcastChannel;
if(BC){var PBC=function(n){return new BC(P+n)};PBC.prototype=BC.prototype;Object.defineProperty(window,"BroadcastChannel",{value:PBC,configurable:true,writable:true})}
window.__nblIsolated=true;
}catch(e){console.warn("[nested game] storage isolation failed, stopping",e);try{window.stop()}catch(_){}}})();<\/script>`;

  // Fetch the game's page, point its relative links at the real files, and put the isolation script first.
  async function gamePage() {
    // inside an inner game the page address is "about:srcdoc", so levels below the first use the address the first level worked out
    const url = new URL(store.get("path", "game.html"), window.__nblGameUrl || location.href).href;
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error("game page " + res.status);
    let html = await res.text();
    const base = (html.match(/<base\s+href="([^"]*)"/i) || [])[1] || "";
    const abs = new URL(base, url).href;
    html = html.replace(/<base\s+href="[^"]*"\s*\/?>/i, "");
    if (!/<head[^>]*>/i.test(html)) throw new Error("not a game page");
    html = html.replace(/<head[^>]*>/i, (m) => `${m}${isolation(url)}<base href="${abs}">`);
    // Give the inner game its own copy of this mod (always the current version, no need to add it by hand there).
    if (store.get("inject", true)) {
      const copy = `<script>(${nestedMod.toString().replace(/<\/script/gi, "<\\/script")})();<\/script>`;
      const at = html.search(/<\/body>(?![\s\S]*<\/body>)/i);
      html = at < 0 ? html + copy : html.slice(0, at) + copy + html.slice(at);
    }
    return html;
  }

  // ---- look ----------------------------------------------------------------------------------------------------------
  const style = document.createElement("style");
  style.textContent = `
.nblFab{position:fixed;z-index:99980;width:40px;height:40px;border-radius:50%;border:0;background:#3b6fd4;color:#fff;font:700 18px system-ui;box-shadow:0 3px 12px #0006;touch-action:none;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
.nblFab.on{animation:nblPulse 1.4s infinite}@keyframes nblPulse{50%{box-shadow:0 0 0 8px #3b6fd433,0 3px 12px #0006}}
.nblToast{position:fixed;left:50%;bottom:calc(80px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:99999;background:#101a30;color:#e8efff;border:1px solid #243a68;border-radius:10px;padding:8px 14px;font:13px system-ui;max-width:90vw;text-align:center}
.nblWin,.nblWin *{box-sizing:border-box;text-shadow:none;letter-spacing:normal}
.nblWin{position:fixed;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));width:min(340px,calc(100vw - 20px));height:min(620px,82vh);min-height:260px;z-index:99990;display:flex;flex-direction:column;background:#0a1020;color:#e8efff;font:12px/1.3 system-ui,sans-serif;border:1px solid #2a4278;border-radius:14px;box-shadow:0 10px 40px #000a;overflow:hidden;margin:0;padding:0}
.nblWin.nblHidden{display:none}
.nblWin.nblMax{top:0!important;left:0!important;right:0!important;bottom:0!important;width:100%!important;height:100%!important;max-width:none;border-radius:0;border:0;padding-top:env(safe-area-inset-top)}
.nblWin.nblMax .nblGrip,.nblWin.nblMax .nblGripBL,.nblWin.nblMax .nblEdgeB{display:none}.nblWin.nblMax .nblHead{cursor:default}
.nblGrip{position:absolute;top:0;left:0;width:26px;height:26px;z-index:3;cursor:nwse-resize;touch-action:none;background:linear-gradient(135deg,#3b6fd4 0 2px,transparent 2px 6px,#3b6fd4 6px 8px,transparent 8px 12px,#3b6fd4 12px 14px,transparent 14px);opacity:.75;border-top-left-radius:14px}
.nblGripBL{position:absolute;bottom:0;left:0;width:26px;height:26px;z-index:3;cursor:nesw-resize;touch-action:none;background:linear-gradient(45deg,#3b6fd4 0 2px,transparent 2px 6px,#3b6fd4 6px 8px,transparent 8px 12px,#3b6fd4 12px 14px,transparent 14px);opacity:.75;border-bottom-left-radius:14px}
.nblEdgeB{position:absolute;bottom:0;left:26px;right:0;height:14px;z-index:3;cursor:ns-resize;touch-action:none}.nblEdgeB:after{content:"";position:absolute;left:50%;bottom:4px;width:44px;height:4px;margin-left:-22px;border-radius:2px;background:#3b6fd4;opacity:.6}
.nblHead{flex:none;display:flex;align-items:center;gap:6px;padding:6px 8px 6px 10px;border-bottom:1px solid #1b2c52;cursor:grab;touch-action:none;user-select:none;background:transparent;height:auto;margin:0}
.nblHead .nblTitle{font-weight:700;font-size:13px;color:#fff}.nblHead .nblHint{padding-left:14px;color:#8fa3cf;font-size:11px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nblBody{position:relative;flex:1 1 auto;min-height:60px;margin:0;background:#000;overflow:hidden}
.nblFrame{position:absolute;top:0;left:0;width:100%;height:100%;border:0;background:#000;display:block}
.nblLoad{position:absolute;inset:0;z-index:2;background:#000;display:flex;align-items:center;justify-content:center;color:#8fa3cf;font-size:12px;pointer-events:none;text-align:center;padding:20px}
.nblBar{flex:none;display:flex;flex-wrap:wrap;gap:5px;padding:7px 8px 16px;background:transparent;height:auto;margin:0;position:static;width:auto;border:0}
.nblBtn{display:inline-block;width:auto;height:auto;margin:0;border:0;border-radius:7px;padding:6px 10px;font:600 11.5px/1.2 system-ui,sans-serif;background:#1b2c52;color:#e8efff;cursor:pointer;box-shadow:none;text-transform:none}
.nblBtn.nblX{background:#3a1f2d;padding:4px 9px}.nblHead .nblBtn{padding:4px 9px}
.nblDlg{position:fixed;inset:0;z-index:99995;background:#000a;display:flex;align-items:center;justify-content:center;padding:20px}
.nblDlg>div{width:min(380px,100%);max-height:80vh;overflow:auto;background:#0d1730;border:1px solid #2a4278;border-radius:12px;padding:12px;color:#e8efff;font:13px system-ui}
.nblDlg h4{margin:0 0 6px;font-size:.9rem}.nblDlg p{margin:0 0 8px;color:#8fa3cf;font-size:.78rem;line-height:1.35;white-space:pre-wrap;word-break:break-word}.nblDlg button{display:block;width:100%;margin:5px 0;text-align:left;border:0;border-radius:8px;padding:9px 11px;font:600 .8rem system-ui;background:#1b2c52;color:#e8efff;cursor:pointer}
`;
  const pick = (title, labels, note) => new Promise((done) => {
    const d = document.createElement("div"); d.className = "nblDlg";
    const box = document.createElement("div"); d.appendChild(box); document.body.appendChild(d);
    const end = (v) => { d.remove(); done(v); };
    d.addEventListener("click", (e) => { if (e.target === d) end(-1); });
    const h = document.createElement("h4"); h.textContent = title; box.appendChild(h);
    if (note) { const p = document.createElement("p"); p.textContent = note; box.appendChild(p); }
    labels.forEach((l, i) => { const b = document.createElement("button"); b.textContent = l; b.onclick = () => end(i); box.appendChild(b); });
    const c = document.createElement("button"); c.textContent = "Cancel"; c.onclick = () => end(-1); box.appendChild(c);
  });

  // ---- the window ------------------------------------------------------------------------------------------------------
  let ov = null, frame = null, fab = null, token = 0;
  const setLit = () => fab && fab.classList.toggle("on", !!frame);

  function build() {
    ov = document.createElement("div"); ov.className = "nblWin";
    ov.innerHTML = `<div class="nblGrip" title="Drag to resize"></div><div class="nblGripBL" title="Drag to resize"></div><div class="nblEdgeB" title="Drag to resize"></div>
<div class="nblHead"><span class="nblTitle">NaBlooLife${DEPTH > 1 ? " ×" + DEPTH : ""}</span><span class="nblHint">a game inside the game</span><button class="nblBtn" data-a="hide" title="Hide (keeps running)" aria-label="Hide">—</button><button class="nblBtn nblMaxBtn" data-a="max" title="Maximize" aria-label="Maximize">▢</button><button class="nblBtn nblX" data-a="quit" title="Close and stop" aria-label="Close">✕</button></div>
<div class="nblBody"><div class="nblLoad">Loading the game…</div></div>
<div class="nblBar"><button class="nblBtn" data-a="reload">Restart</button><button class="nblBtn" data-a="reset">Erase inner saves</button><button class="nblBtn" data-a="inj"></button><button class="nblBtn" data-a="info">Info</button><button class="nblBtn" data-a="tab">Open in browser</button></div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => { const a = e.target.closest("[data-a]"); if (a) act(a.dataset.a); });

    const setSize = (w, h) => {
      const W = Math.max(250, Math.min(innerWidth - 8, w)), H = Math.max(220, Math.min(innerHeight - 8, h));
      ov.style.width = W + "px"; ov.style.height = H + "px"; ov.style.minHeight = "0";
      return { w: W, h: H };
    };
    const sz = store.get("size", null);
    if (sz) setSize(sz.w, sz.h);
    const rectNow = () => { const r = ov.getBoundingClientRect(); return { w: r.width, h: r.height, right: innerWidth - r.right, bottom: innerHeight - r.bottom }; };
    const saveBox = () => { const r = rectNow(); store.set("size", { w: Math.round(r.w), h: Math.round(r.h) }); store.set("win", { right: Math.round(r.right), bottom: Math.round(r.bottom) }); };
    const resizer = (el, edges) => {
      let st = null;
      el.addEventListener("pointerdown", (e) => { if (ov.classList.contains("nblMax")) return; st = { x: e.clientX, y: e.clientY, ...rectNow() }; el.setPointerCapture && el.setPointerCapture(e.pointerId); e.preventDefault(); });
      el.addEventListener("pointermove", (e) => {
        if (!st || !ov) return;
        const dx = e.clientX - st.x, dy = e.clientY - st.y;
        const w = st.w - (edges.left ? dx : 0);
        let h = st.h + (edges.top ? -dy : 0) + (edges.bottom ? dy : 0);
        if (edges.bottom) h = Math.min(h, st.h + st.bottom);
        const got = setSize(w, h);
        if (edges.bottom) ov.style.bottom = Math.max(0, st.bottom - (got.h - st.h)) + "px";
      });
      const end = () => { if (st && ov) { st = null; saveBox(); } };
      el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
    };
    resizer(ov.querySelector(".nblGrip"), { left: true, top: true });
    resizer(ov.querySelector(".nblGripBL"), { left: true, bottom: true });
    resizer(ov.querySelector(".nblEdgeB"), { bottom: true });
    const box = store.get("win", null);
    if (box) { ov.style.right = box.right + "px"; ov.style.bottom = box.bottom + "px"; }
    const mover = (el, only) => {
      let dx0, dy0, r0, b0, drag = false;
      el.addEventListener("pointerdown", (e) => {
        if (ov.classList.contains("nblMax") || (only ? e.target !== el : e.target.closest("button"))) return;
        drag = true; dx0 = e.clientX; dy0 = e.clientY; const r = rectNow(); r0 = r.right; b0 = r.bottom;
        el.setPointerCapture && el.setPointerCapture(e.pointerId);
      });
      el.addEventListener("pointermove", (e) => {
        if (!drag || !ov) return; const r = rectNow();
        ov.style.right = Math.max(0, Math.min(innerWidth - r.w, r0 - (e.clientX - dx0))) + "px";
        ov.style.bottom = Math.max(0, Math.min(innerHeight - r.h, b0 - (e.clientY - dy0))) + "px";
      });
      const end = () => { if (drag && ov) { drag = false; saveBox(); } };
      el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
    };
    mover(ov.querySelector(".nblHead"), false); mover(ov.querySelector(".nblBar"), true);
    if (store.get("max", false)) act("max");
    paintInj();
  }

  async function load() {
    const my = ++token, body = ov.querySelector(".nblBody"), loadEl = ov.querySelector(".nblLoad");
    if (frame) frame.remove();
    loadEl.style.display = "flex"; loadEl.textContent = "Loading the game…";
    const f = document.createElement("iframe");
    frame = f; f.className = "nblFrame"; f.title = "NaBlooLife";
    f.setAttribute("allow", "autoplay; fullscreen; clipboard-read; clipboard-write");
    f.addEventListener("load", () => {
      if (token !== my || !ov || !f.hasAttribute("srcdoc")) return;      // ignore the empty page a new frame shows first
      let isolated = false; try { isolated = f.contentWindow.__nblIsolated === true; } catch (e) {}
      if (!isolated) {                                                  // never let the game run on the real saves
        f.remove(); frame = null; setLit();
        const l = ov.querySelector(".nblLoad"); l.style.display = "flex"; l.textContent = "This browser would not let the inner game use separate saves, so it was stopped to protect your real saves.";
        return;
      }
      ov.querySelector(".nblLoad").style.display = "none";
      setTimeout(() => { try { const w = f.contentWindow; if (token === my && ov && w.__nblErrors && w.__nblErrors.length && !w.document.querySelector(".phone")) toast("The inner game hit an error. Tap Info."); } catch (e) {} }, 4000);
    });
    body.appendChild(f);
    setLit();
    try { const html = await gamePage(); if (token === my && frame === f) f.srcdoc = html; }
    catch (e) {
      if (token !== my) return;
      loadEl.textContent = "Could not load the game files here (" + e.message + "). Use \"Open in browser\" instead.";
    }
  }

  function paintInj() { const b = ov && ov.querySelector('[data-a="inj"]'); if (b) b.textContent = "Inner ⧉: " + (store.get("inject", true) ? "on" : "off"); }
  // what the inner game says is going on (so a black window is never a mystery)
  async function info() {
    const lines = [`Mod level: ${DEPTH}`, `Game page: ${new URL(store.get("path", "game.html"), window.__nblGameUrl || location.href).href}`];
    try {
      const w = frame && frame.contentWindow, d = w && w.document;
      if (!d) lines.push("Frame: none");
      else {
        lines.push(`Frame: ${d.readyState}, ${d.scripts.length} scripts, body has ${d.body ? d.body.children.length : 0} elements`);
        lines.push(`Separate saves: ${w.__nblIsolated === true ? "yes" : "NO"}`);
        lines.push(`Game screen: ${d.querySelector(".phone") ? (d.getElementById("splash") ? "splash showing" : "running") : "not found"}`);
        const errs = w.__nblErrors || []; lines.push(errs.length ? `Errors (${errs.length}):` : "Errors: none"); errs.slice(0, 6).forEach((e) => lines.push("• " + e));
      }
    } catch (e) { lines.push("Could not read the frame: " + e.message); }
    await pick("Inner game info", ["OK"], lines.join("\n"));
  }

  function open() {
    if (!ov) build();
    ov.classList.remove("nblHidden");
    if (!frame) load();
    if (fab) fab.style.display = "none";
  }
  function hide() { if (ov) ov.classList.add("nblHidden"); if (fab) fab.style.display = ""; }
  function quit() {
    token++;
    if (ov) { ov.remove(); ov = null; }
    frame = null; setLit();
    if (fab) fab.style.display = "";
  }

  // wipe only the inner game's data (everything under this level's prefix, and its IndexedDB databases)
  async function eraseInner() {
    const LS = window.__nblRealLS || localStorage, IDB = window.__nblRealIDB || window.indexedDB;   // the real ones, even when this mod runs inside another inner game
    const keys = [];
    for (let i = 0; i < LS.length; i++) { const k = LS.key(i); if (k && k.startsWith(PREFIX)) keys.push(k); }
    keys.forEach((k) => LS.removeItem(k));
    const drop = (name) => new Promise((ok) => { try { const r = IDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => ok(); } catch (e) { ok(); } });
    try { const dbs = IDB && IDB.databases ? await IDB.databases() : null; if (dbs) await Promise.all(dbs.filter((d) => d.name && d.name.startsWith(PREFIX)).map((d) => drop(d.name))); else if (IDB) await drop(PREFIX + "bitlifepp"); } catch (e) {}
    return keys.length;
  }

  async function act(a) {
    if (a === "hide") return hide();
    if (a === "quit") return quit();
    if (a === "max") {
      const on = ov.classList.toggle("nblMax"), btn = ov.querySelector(".nblMaxBtn");
      btn.textContent = on ? "❐" : "▢"; btn.title = btn.ariaLabel = on ? "Restore" : "Maximize";
      store.set("max", on);
      return;
    }
    if (a === "reload") return load();
    if (a === "inj") { store.set("inject", !store.get("inject", true)); paintInj(); toast(store.get("inject", true) ? "The inner game gets its own ⧉" : "The inner game has no ⧉"); return load(); }
    if (a === "info") return info();
    if (a === "tab") { window.open(ONLINE, "_blank", "noopener"); return; }
    if (a === "reset") {
      const i = await pick("Erase the inner game's saves?", ["Yes, erase them"], "Only the game inside this window is erased. Your real game's saves are not touched.");
      if (i === 0) { quit(); const n = await eraseInner(); toast("Inner saves erased"); open(); }
    }
  }

  // ---- the ⧉ button (drag it anywhere; tap to open) ----------------------------------------------------------------------
  function addButton() {
    fab = document.createElement("button"); fab.className = "nblFab"; fab.type = "button"; fab.textContent = "⧉"; fab.title = "NaBlooLife in NaBlooLife";
    const pos = store.get("fab", { right: 10, bottom: 200 });
    const place = () => { fab.style.right = pos.right + "px"; fab.style.bottom = pos.bottom + "px"; };
    place(); document.body.appendChild(fab);
    let sx, sy, r0, b0, moved = false, down = false;
    fab.addEventListener("pointerdown", (e) => { down = true; moved = false; sx = e.clientX; sy = e.clientY; r0 = pos.right; b0 = pos.bottom; fab.setPointerCapture && fab.setPointerCapture(e.pointerId); });
    fab.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) + Math.abs(dy) > 8) moved = true;
      if (moved) { pos.right = Math.max(0, Math.min(innerWidth - 44, r0 - dx)); pos.bottom = Math.max(0, Math.min(innerHeight - 44, b0 - dy)); place(); }
    });
    fab.addEventListener("pointerup", () => { down = false; if (moved) store.set("fab", pos); else open(); });
    fab.addEventListener("pointercancel", () => { down = false; });
  }

  function on() { document.head.appendChild(style); addButton(); }
  function off() {
    quit();
    if (fab) { fab.remove(); fab = null; }
    style.remove();
    document.querySelectorAll(".nblDlg,.nblToast,.nblWin").forEach((n) => n.remove());
  }

  window.NaBlooNested = { open, hide, quit, off, on, erase: eraseInner, depth: DEPTH };
  // Hook into Custom Mod Sources' own switch (must be called here, at the top level of the file): switching the mod off there
  // calls off(), which removes the button, the window, the inner game and every style it added; switching on calls on() again.
  // Without that screen (the mod run on some other page) it just starts.
  if (!(document.currentScript && document.currentScript.src && window.MOD_SOURCES && window.MOD_SOURCES.register && window.MOD_SOURCES.register({ on, off }))) on();
})();
