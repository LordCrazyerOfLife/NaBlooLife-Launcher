/*  NaBlooLife × Scratch  —  a full Scratch editor in a window inside NaBlooLife.
 *  Standalone: no game API, no Modding API, never reads or changes game data.
 *
 *  It opens TurboWarp (https://turbowarp.org), the open-source Scratch editor (GPL-3.0 / MPL-2.0 by the TurboWarp team, based on
 *  Scratch by the MIT Media Lab). It runs the same projects as Scratch 3, with the real block editor, costumes, sounds and extensions.
 *  scratch.mit.edu itself refuses to be shown inside another page, which is why TurboWarp is used. This mod does not copy or change either.
 *  It needs the internet.
 *
 *  Install: Main Menu → Mods → Custom Mod Sources → add this file. A small 🐱 button appears (drag it anywhere).
 *  Its switch there turns it fully on and off.
 */
(function scratchMod() {
  const SITE = "https://turbowarp.org/";
  const KEY = "nabloolife-scratch:";

  const store = {
    get(k, d) { try { const v = localStorage.getItem(KEY + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) {} },
  };
  const toast = (text) => {
    const t = document.createElement("div"); t.className = "scrToast"; t.textContent = text; document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  };
  // "123456", scratch.mit.edu/projects/123456/ or a turbowarp.org link all work
  const projectId = (text) => { const m = String(text || "").match(/(?:projects\/|turbowarp\.org\/|^\s*#?)(\d{4,})/); return m ? m[1] : null; };
  const editorUrl = (id) => SITE + (id ? id + "/" : "") + "editor";

  const style = document.createElement("style");
  style.textContent = `
.scrFab{position:fixed;z-index:99980;width:40px;height:40px;border-radius:50%;border:0;background:#ff8c1a;color:#fff;font:700 20px system-ui;box-shadow:0 3px 12px #0006;touch-action:none;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
.scrFab.on{animation:scrPulse 1.4s infinite}@keyframes scrPulse{50%{box-shadow:0 0 0 8px #ff8c1a33,0 3px 12px #0006}}
.scrToast{position:fixed;left:50%;bottom:calc(80px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:99999;background:#2a1c10;color:#fff3e6;border:1px solid #5a3a1a;border-radius:10px;padding:8px 14px;font:13px system-ui;max-width:90vw;text-align:center}
.scrWin,.scrWin *{box-sizing:border-box;text-shadow:none;letter-spacing:normal}
.scrWin{position:fixed;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));width:min(420px,calc(100vw - 20px));height:min(520px,76vh);min-height:240px;z-index:99990;display:flex;flex-direction:column;background:#16110c;color:#fff3e6;font:12px/1.3 system-ui,sans-serif;border:1px solid #5a3a1a;border-radius:14px;box-shadow:0 10px 40px #000a;overflow:hidden;margin:0;padding:0}
.scrWin.scrHidden{display:none}
.scrWin.scrMax{top:0!important;left:0!important;right:0!important;bottom:0!important;width:100%!important;height:100%!important;max-width:none;border-radius:0;border:0;padding-top:env(safe-area-inset-top)}
.scrWin.scrMax .scrGrip,.scrWin.scrMax .scrGripBL,.scrWin.scrMax .scrEdgeB{display:none}.scrWin.scrMax .scrHead{cursor:default}
.scrGrip{position:absolute;top:0;left:0;width:26px;height:26px;z-index:3;cursor:nwse-resize;touch-action:none;background:linear-gradient(135deg,#ff8c1a 0 2px,transparent 2px 6px,#ff8c1a 6px 8px,transparent 8px 12px,#ff8c1a 12px 14px,transparent 14px);opacity:.75;border-top-left-radius:14px}
.scrGripBL{position:absolute;bottom:0;left:0;width:26px;height:26px;z-index:3;cursor:nesw-resize;touch-action:none;background:linear-gradient(45deg,#ff8c1a 0 2px,transparent 2px 6px,#ff8c1a 6px 8px,transparent 8px 12px,#ff8c1a 12px 14px,transparent 14px);opacity:.75;border-bottom-left-radius:14px}
.scrEdgeB{position:absolute;bottom:0;left:26px;right:0;height:14px;z-index:3;cursor:ns-resize;touch-action:none}.scrEdgeB:after{content:"";position:absolute;left:50%;bottom:4px;width:44px;height:4px;margin-left:-22px;border-radius:2px;background:#ff8c1a;opacity:.6}
.scrHead{flex:none;display:flex;align-items:center;gap:6px;padding:6px 8px 6px 10px;border-bottom:1px solid #3a2a18;cursor:grab;touch-action:none;user-select:none;background:transparent;height:auto;margin:0}
.scrHead .scrTitle{font-weight:700;font-size:13px;color:#fff}.scrHead .scrHint{padding-left:14px;color:#c4a584;font-size:11px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.scrBody{position:relative;flex:1 1 auto;min-height:60px;margin:0;background:#fff;overflow:hidden}
.scrFrame{position:absolute;top:0;left:0;width:100%;height:100%;border:0;background:#fff;display:block}
.scrLoad{position:absolute;inset:0;z-index:2;background:#16110c;display:flex;align-items:center;justify-content:center;color:#c4a584;font-size:12px;pointer-events:none;text-align:center;padding:20px}
.scrBar{flex:none;display:flex;flex-wrap:wrap;gap:5px;padding:7px 8px 16px;background:transparent;height:auto;margin:0;position:static;width:auto;border:0}
.scrBtn{display:inline-block;width:auto;height:auto;margin:0;border:0;border-radius:7px;padding:6px 10px;font:600 11.5px/1.2 system-ui,sans-serif;background:#3a2a18;color:#fff3e6;cursor:pointer;box-shadow:none;text-transform:none}
.scrBtn.scrX{background:#3a1f2d;padding:4px 9px}.scrHead .scrBtn{padding:4px 9px}
.scrDlg{position:fixed;inset:0;z-index:99995;background:#000a;display:flex;align-items:center;justify-content:center;padding:20px}
.scrDlg>div{width:min(380px,100%);max-height:80vh;overflow:auto;background:#21170e;border:1px solid #5a3a1a;border-radius:12px;padding:12px;color:#fff3e6;font:13px system-ui}
.scrDlg h4{margin:0 0 6px;font-size:.9rem}.scrDlg p{margin:0 0 8px;color:#c4a584;font-size:.78rem;line-height:1.35;white-space:pre-wrap}
.scrDlg button{display:block;width:100%;margin:5px 0;text-align:left;border:0;border-radius:8px;padding:9px 11px;font:600 .8rem system-ui;background:#3a2a18;color:#fff3e6;cursor:pointer}
.scrDlg input{width:100%;box-sizing:border-box;padding:9px;border-radius:8px;border:1px solid #5a3a1a;background:#16110c;color:#fff3e6;font:13px system-ui;margin-bottom:6px}
`;
  const dialog = (build) => new Promise((done) => {
    const d = document.createElement("div"); d.className = "scrDlg";
    const box = document.createElement("div"); d.appendChild(box); document.body.appendChild(d);
    const end = (v) => { d.remove(); done(v); };
    d.addEventListener("click", (e) => { if (e.target === d) end(null); });
    build(box, end);
  });
  const pick = (title, labels, note) => dialog((box, end) => {
    const h = document.createElement("h4"); h.textContent = title; box.appendChild(h);
    if (note) { const p = document.createElement("p"); p.textContent = note; box.appendChild(p); }
    labels.forEach((l, i) => { const b = document.createElement("button"); b.textContent = l; b.onclick = () => end(i); box.appendChild(b); });
    const c = document.createElement("button"); c.textContent = "Cancel"; c.onclick = () => end(-1); box.appendChild(c);
  }).then((v) => (v == null ? -1 : v));
  const askText = (title, note, placeholder) => dialog((box, end) => {
    const h = document.createElement("h4"); h.textContent = title; box.appendChild(h);
    if (note) { const p = document.createElement("p"); p.textContent = note; box.appendChild(p); }
    const i = document.createElement("input"); i.placeholder = placeholder || ""; i.autocapitalize = "off"; box.appendChild(i); setTimeout(() => i.focus(), 30);
    const ok = document.createElement("button"); ok.textContent = "Open"; ok.onclick = () => end(i.value); box.appendChild(ok);
    i.addEventListener("keydown", (e) => { if (e.key === "Enter") end(i.value); });
  });

  // ---- the window ---------------------------------------------------------------------------------------------------------
  let ov = null, frame = null, fab = null, current = "";
  const setLit = () => fab && fab.classList.toggle("on", !!frame);

  function build() {
    ov = document.createElement("div"); ov.className = "scrWin";
    ov.innerHTML = `<div class="scrGrip" title="Drag to resize"></div><div class="scrGripBL" title="Drag to resize"></div><div class="scrEdgeB" title="Drag to resize"></div>
<div class="scrHead"><span class="scrTitle">Scratch</span><span class="scrHint">TurboWarp editor · needs internet</span><button class="scrBtn" data-a="hide" title="Hide (keeps running)" aria-label="Hide">—</button><button class="scrBtn scrMaxBtn" data-a="max" title="Maximize" aria-label="Maximize">▢</button><button class="scrBtn scrX" data-a="quit" title="Close and stop" aria-label="Close">✕</button></div>
<div class="scrBody"><div class="scrLoad">Loading Scratch…</div></div>
<div class="scrBar"><button class="scrBtn" data-a="new">New project</button><button class="scrBtn" data-a="open">Open project…</button><button class="scrBtn" data-a="play">Play only</button><button class="scrBtn" data-a="reload">Reload</button><button class="scrBtn" data-a="tab">Open in browser</button></div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => { const a = e.target.closest("[data-a]"); if (a) act(a.dataset.a); });

    const setSize = (w, h) => {
      const W = Math.max(250, Math.min(innerWidth - 8, w)), H = Math.max(200, Math.min(innerHeight - 8, h));
      ov.style.width = W + "px"; ov.style.height = H + "px"; ov.style.minHeight = "0";
      return { w: W, h: H };
    };
    const sz = store.get("size", null);
    if (sz) setSize(sz.w, sz.h);
    const rectNow = () => { const r = ov.getBoundingClientRect(); return { w: r.width, h: r.height, right: innerWidth - r.right, bottom: innerHeight - r.bottom }; };
    const saveBox = () => { const r = rectNow(); store.set("size", { w: Math.round(r.w), h: Math.round(r.h) }); store.set("win", { right: Math.round(r.right), bottom: Math.round(r.bottom) }); };
    const resizer = (el, edges) => {
      let st = null;
      el.addEventListener("pointerdown", (e) => { if (ov.classList.contains("scrMax")) return; st = { x: e.clientX, y: e.clientY, ...rectNow() }; el.setPointerCapture && el.setPointerCapture(e.pointerId); e.preventDefault(); });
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
    resizer(ov.querySelector(".scrGrip"), { left: true, top: true });
    resizer(ov.querySelector(".scrGripBL"), { left: true, bottom: true });
    resizer(ov.querySelector(".scrEdgeB"), { bottom: true });
    const box = store.get("win", null);
    if (box) { ov.style.right = box.right + "px"; ov.style.bottom = box.bottom + "px"; }
    const mover = (el, only) => {
      let dx0, dy0, r0, b0, drag = false;
      el.addEventListener("pointerdown", (e) => {
        if (ov.classList.contains("scrMax") || (only ? e.target !== el : e.target.closest("button"))) return;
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
    mover(ov.querySelector(".scrHead"), false); mover(ov.querySelector(".scrBar"), true);
    if (store.get("max", false)) act("max");
  }

  function load(url) {
    current = url;
    const body = ov.querySelector(".scrBody"), note = ov.querySelector(".scrLoad");
    if (frame) frame.remove();
    note.style.display = "flex"; note.textContent = "Loading Scratch…";
    const f = document.createElement("iframe");
    frame = f; f.className = "scrFrame"; f.title = "Scratch";
    f.setAttribute("allow", "camera; microphone; autoplay; fullscreen; clipboard-read; clipboard-write; display-capture");
    f.setAttribute("allowfullscreen", "");
    f.setAttribute("referrerpolicy", "no-referrer");
    f.addEventListener("load", () => { if (ov && frame === f) ov.querySelector(".scrLoad").style.display = "none"; });
    // if the page never answers (offline, blocked), say so instead of leaving a blank window
    setTimeout(() => { if (ov && frame === f && ov.querySelector(".scrLoad").style.display !== "none") note.textContent = "Still loading… If nothing appears, check your internet, or use “Open in browser”."; }, 12000);
    f.src = url;
    body.appendChild(f);
    setLit();
  }

  function open() {
    if (!ov) build();
    ov.classList.remove("scrHidden");
    if (!frame) load(store.get("url", editorUrl("")));
    if (fab) fab.style.display = "none";
  }
  function hide() { if (ov) ov.classList.add("scrHidden"); if (fab) fab.style.display = ""; }
  function quit() {
    if (ov) { ov.remove(); ov = null; }
    frame = null; setLit();
    if (fab) fab.style.display = "";
  }

  async function act(a) {
    if (a === "hide") return hide();
    if (a === "quit") {
      if ((await pick("Close Scratch?", ["Yes, close it"], "Anything not saved is lost. In the editor use File → Save to your computer first.")) === 0) quit();
      return;
    }
    if (a === "max") {
      const on = ov.classList.toggle("scrMax"), btn = ov.querySelector(".scrMaxBtn");
      btn.textContent = on ? "❐" : "▢"; btn.title = btn.ariaLabel = on ? "Restore" : "Maximize";
      store.set("max", on);
      return;
    }
    if (a === "reload") return load(current || editorUrl(""));
    if (a === "tab") { window.open(current || editorUrl(""), "_blank", "noopener"); return; }
    if (a === "new") { if ((await pick("Start a new project?", ["Yes, replace the current one"], "Unsaved work in the editor is lost.")) === 0) { store.set("url", editorUrl("")); load(editorUrl("")); } return; }
    if (a === "open" || a === "play") {
      const play = a === "play";
      const text = await askText(play ? "Play a project" : "Open a project", "Paste a Scratch project link or its number, e.g. https://scratch.mit.edu/projects/10128407/ . Scratch projects are public to anyone.", "link or number");
      if (text == null) return;
      const id = projectId(text);
      if (!id) return toast("That doesn't look like a project link or number.");
      const url = play ? `${SITE}${id}/embed` : editorUrl(id);
      if (!play) store.set("url", url);
      load(url);
    }
  }

  // ---- the 🐱 button (drag it anywhere; tap to open) --------------------------------------------------------------------
  function addButton() {
    fab = document.createElement("button"); fab.className = "scrFab"; fab.type = "button"; fab.textContent = "🐱"; fab.title = "Scratch";
    const pos = store.get("fab", { right: 10, bottom: 252 });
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
    document.querySelectorAll(".scrDlg,.scrToast,.scrWin").forEach((n) => n.remove());
  }

  window.NaBlooScratch = { open, hide, quit, off, on, project: (id) => { const p = projectId(id); open(); load(p ? editorUrl(p) : editorUrl("")); } };
  // hook into Custom Mod Sources' own switch when loaded as a file mod (must be called here at the top level); otherwise just start
  if (!(document.currentScript && document.currentScript.src && window.MOD_SOURCES && window.MOD_SOURCES.register && window.MOD_SOURCES.register({ on, off }))) on();
})();
