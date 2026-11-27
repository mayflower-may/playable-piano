// Piano tiles: the GM gallery (Tiles toolbar → Pianos), click-to-place, and click-a-piano-to-play.
import { MODULE_ID, setting, t, esc, isPianoTile, myToken } from "./util.js";
import { allSongs } from "./app.js";

/** Built-in art. Size = grid squares (w × h). */
export const GALLERY = [
  { file: "upright-walnut-2x1.png", key: "walnut", w: 2, h: 1 },
  { file: "upright-black-lacquer-2x1.png", key: "lacquer", w: 2, h: 1 },
  { file: "upright-northern-pine-2x1.png", key: "pine", w: 2, h: 1 },
  { file: "upright-old-tavern-2x1.png", key: "tavern", w: 2, h: 1 },
  { file: "square-mahogany-2x1.png", key: "square", w: 2, h: 1 },
  { file: "grand-black-2x3.png", key: "grandBlack", w: 2, h: 3 },
  { file: "grand-white-2x3.png", key: "grandWhite", w: 2, h: 3 },
  { file: "harpsichord-red-2x3.png", key: "harpsichord", w: 2, h: 3 },
  { file: "neon-synth-2x1.png", key: "neon", w: 2, h: 1 },
  { file: "grand-hologram-2x3.png", key: "hologram", w: 2, h: 3 },
  { file: "arcane-ring-2x2.png", key: "ring", w: 2, h: 2 }
];
const builtinSrc = (g) => `modules/${MODULE_ID}/tiles/${g.file}`;

/** Gallery entries: built-in art + the GM's own uploads (world setting "customPianos") */
function galleryItems() {
  const own = (setting("customPianos") ?? []).map(c => ({ ...c, custom: true }));
  return [
    ...GALLERY.map(g => ({ src: builtinSrc(g), name: t(`Gallery.Item.${g.key}`), w: g.w, h: g.h })),
    ...own
  ];
}

/* ---------------- Gallery window ---------------- */

const { ApplicationV2 } = foundry.applications.api;

class GalleryApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "playable-piano-gallery",
    tag: "div",
    window: { title: "PLAYABLE_PIANO.Gallery.Title", icon: "fa-solid fa-music", resizable: true },
    position: { width: 680, height: 620 }
  };

  async _renderHTML() {
    const items = galleryItems();
    return `<div class="pp-gallery-top">
        <p class="pp-gallery-hint">${t("Gallery.Hint")}</p>
        <button type="button" data-pp="make-selected"><i class="fa-solid fa-wand-magic-sparkles"></i> ${t("Gallery.MakeSelected")}</button>
      </div>
      <div class="pp-gallery">${items.map((g, i) => `
        <div class="pp-card" data-i="${i}">
          ${g.custom ? `<button type="button" class="pp-card-del" data-del="${i}" data-tooltip="${t("Gallery.RemoveCustom")}"><i class="fa-solid fa-xmark"></i></button>` : ""}
          <img src="${esc(g.src)}" alt="" loading="lazy">
          <span class="pp-card-name">${esc(g.name)}</span>
          <span class="pp-card-size">${g.w} × ${g.h}</span>
        </div>`).join("")}
        <div class="pp-card pp-card-add" data-pp="add">
          <i class="fa-solid fa-upload"></i>
          <span class="pp-card-name">${t("Gallery.AddCustom")}</span>
          <span class="pp-card-size">${t("Gallery.AddCustomHint")}</span>
        </div>
      </div>`;
  }

  _replaceHTML(html, content) {
    content.innerHTML = html;
    const items = galleryItems();
    content.querySelectorAll(".pp-card[data-i]").forEach(c => c.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-del]")) return;
      this.close();
      startPlacement(items[Number(c.dataset.i)]);
    }));
    content.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const g = items[Number(b.dataset.del)];
      const list = (setting("customPianos") ?? []).filter(c => !(c.src === g.src && c.name === g.name));
      await game.settings.set(MODULE_ID, "customPianos", list);
      this.render();
    }));
    content.querySelector('[data-pp="add"]')?.addEventListener("click", () => this.#addCustom());
    content.querySelector('[data-pp="make-selected"]')?.addEventListener("click", () => makeSelectedPianos(true));
  }

  async #addCustom() {
    const r = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("Gallery.AddCustom") },
      position: { width: 480 },
      content: `<div class="form-group"><label>${t("Gallery.Image")}</label>
          <file-picker name="src" type="image"></file-picker></div>
        <div class="form-group"><label>${t("Sheet.Name")}</label><input type="text" name="name" maxlength="60"></div>
        <div class="form-group"><label>${t("Gallery.Size")}</label>
          <input type="number" name="w" value="2" min="1" max="20" step="0.5" style="flex:0 0 60px"> ×
          <input type="number" name="h" value="1" min="1" max="20" step="0.5" style="flex:0 0 60px"></div>
        <p class="hint">${t("Gallery.SizeHint")}</p>`,
      ok: { label: t("Sheet.AddButton"), icon: "fa-solid fa-plus", callback: (_e, b) => {
        const f = b.form.elements;
        return { src: String(f.src?.value ?? "").trim(), name: f.name.value.trim(), w: Number(f.w.value) || 2, h: Number(f.h.value) || 1 };
      } },
      rejectClose: false
    }).catch(() => null);
    if (!r?.src) return;
    const name = r.name || r.src.split("/").pop().replace(/\.[^.]+$/, "");
    await game.settings.set(MODULE_ID, "customPianos", [...(setting("customPianos") ?? []), { src: r.src, name, w: r.w, h: r.h }]);
    this.render();
  }
}

let gallery = null;
export function openGallery() {
  if (!game.user.isGM) return;
  gallery ??= new GalleryApp();
  gallery.render(true);
}

/** Mark (or unmark) the selected tiles as pianos */
export async function makeSelectedPianos(value = true) {
  const sel = canvas?.tiles?.controlled ?? [];
  if (!sel.length) return ui.notifications.warn(t("Gallery.SelectFirst"));
  for (const tile of sel) await tile.document.update({ [`flags.${MODULE_ID}.piano`]: value });
  ui.notifications.info(t(value ? "Gallery.MadePiano" : "Gallery.Unmade", { n: sel.length }));
}

/** Tile HUD: piano on/off button */
export function tileHudButton(hud, html) {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const col = root?.querySelector(".col.right");
  const doc = hud.document ?? hud.object?.document;
  if (!col || !doc || col.querySelector(".pp-hud")) return;
  const on = isPianoTile(doc);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `control-icon pp-hud${on ? " active" : ""}`;
  btn.dataset.tooltip = t(on ? "Gallery.HudOff" : "Gallery.HudOn");
  btn.innerHTML = `<i class="fa-solid fa-music"></i>`;
  btn.addEventListener("click", async (e) => {
    e.preventDefault(); e.stopPropagation();
    const upd = { [`flags.${MODULE_ID}.piano`]: !on };
    await doc.update(upd);
    hud.render?.();
  });
  col.append(btn);
  if (on && doc.flags?.[MODULE_ID]?.selfPlay) {
    const paused = !!doc.flags[MODULE_ID].selfPaused;
    const pp = document.createElement("button");
    pp.type = "button";
    pp.className = `control-icon pp-hud-play${paused ? "" : " active"}`;
    pp.dataset.tooltip = t(paused ? "Leave.Resume" : "Leave.Pause");
    pp.innerHTML = `<i class="fa-solid ${paused ? "fa-play" : "fa-pause"}"></i>`;
    pp.addEventListener("click", async (e) => { e.preventDefault(); e.stopPropagation(); await doc.update({ [`flags.${MODULE_ID}.selfPaused`]: !paused }); hud.render?.(); });
    col.append(pp);
  }
  if (on) {
    const cfg = document.createElement("button");
    cfg.type = "button";
    cfg.className = "control-icon pp-hud-cfg";
    cfg.dataset.tooltip = t("Config.Title");
    cfg.innerHTML = `<i class="fa-solid fa-sliders"></i>`;
    cfg.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); configurePiano(doc); });
    col.append(cfg);
  }
}

/** Per-piano options: how it opens, icon size and direction */
export async function configurePiano(doc) {
  const o = iconOpts(doc);
  const cur = doc.flags?.[MODULE_ID]?.mode ?? "";
  const opt = (v, label) => `<option value="${v}" ${cur === v ? "selected" : ""}>${label}</option>`;
  const r = await foundry.applications.api.DialogV2.prompt({
    window: { title: t("Config.Title"), icon: "fa-solid fa-sliders" },
    position: { width: 420 },
    content: `
      <div class="form-group"><label>${t("Config.Mode")}</label><select name="mode">
        ${opt("", t("Config.ModeDefault"))}${opt("icon", t("Config.ModeIcon"))}${opt("tile", t("Config.ModeTile"))}${opt("both", t("Config.ModeBoth"))}</select></div>
      <div class="form-group"><label>${t("Config.Size")}</label>
        <range-picker name="scale" value="${o.scale}" min="0.3" max="3" step="0.1"></range-picker></div>
      <div class="form-group"><label>${t("Config.Rotation")}</label>
        <range-picker name="rot" value="${o.rot}" min="-180" max="180" step="15"></range-picker></div>
      <div class="form-group"><label>${t("Config.Volume")}</label>
        <range-picker name="volume" value="${doc.flags?.[MODULE_ID]?.volume ?? 1}" min="0.1" max="2" step="0.1"></range-picker></div>
      <div class="form-group"><label>${t("Config.Range")}</label>
        <input type="number" name="range" min="0" step="1" value="${doc.flags?.[MODULE_ID]?.range ?? ""}" placeholder="${t("Config.RangeDefault")} (${setting("range")})"></div>
      <div class="form-group"><label>${t("Config.SelfPlay")}</label><select name="selfPlay">
        <option value="">${t("Config.SelfPlayOff")}</option>
        ${allSongs({ includeHidden: true }).filter(s => s.source !== "mine").map(s => `<option value="${esc(s.id)}" ${doc.flags?.[MODULE_ID]?.selfPlay === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
      </select></div>
      <div class="form-group"><label><input type="checkbox" name="selfLoop" ${doc.flags?.[MODULE_ID]?.selfLoop !== false ? "checked" : ""}> ${t("Config.SelfLoop")}</label></div>
      <div class="form-group"><label>${t("Config.SelfVolume")}</label>
        <range-picker name="selfVolume" value="${doc.flags?.[MODULE_ID]?.selfVolume ?? 1}" min="0.1" max="2" step="0.1"></range-picker></div>
      <div class="form-group"><label>${t("Config.SelfSpeed")}</label>
        <range-picker name="selfSpeed" value="${doc.flags?.[MODULE_ID]?.selfSpeed ?? 1}" min="0.25" max="3" step="0.05"></range-picker></div>
      <div class="form-group"><label><input type="checkbox" name="reset"> ${t("Config.Reset")}</label></div>
      <p class="hint">${t("Config.Hint")}</p>`,
    ok: { label: t("Config.Save"), icon: "fa-solid fa-check", callback: (_e, b) => {
      const f = b.form.elements;
      return { mode: f.mode.value, scale: Number(f.scale.value) || 1, rot: Number(f.rot.value) || 0, reset: f.reset.checked,
        volume: Number(f.volume.value) || 1, range: f.range.value === "" ? null : Math.max(0, Number(f.range.value) || 0),
        selfPlay: f.selfPlay.value || null, selfLoop: f.selfLoop.checked,
        selfVolume: Number(f.selfVolume.value) || 1, selfSpeed: Number(f.selfSpeed.value) || 1 };
    } },
    rejectClose: false
  }).catch(() => null);
  if (!r) return;
  const icon = r.reset ? { x: 0, y: 0, scale: 1, rot: 0 } : { ...o, scale: r.scale, rot: r.rot };
  await doc.update({ [`flags.${MODULE_ID}.mode`]: r.mode || null, [`flags.${MODULE_ID}.icon`]: icon,
    [`flags.${MODULE_ID}.volume`]: r.volume, [`flags.${MODULE_ID}.range`]: r.range,
    [`flags.${MODULE_ID}.selfPlay`]: r.selfPlay, [`flags.${MODULE_ID}.selfLoop`]: r.selfLoop,
    [`flags.${MODULE_ID}.selfVolume`]: r.selfVolume, [`flags.${MODULE_ID}.selfSpeed`]: r.selfSpeed });
}

/* ---------------- Placement ---------------- */

let placing = null;

function startPlacement(g) {
  if (!canvas?.ready || !canvas.scene) return;
  stopPlacement();
  const ghost = Object.assign(document.createElement("img"), { src: g.src, className: "pp-ghost" });
  const label = Object.assign(document.createElement("div"), { className: "pp-ghost-label", textContent: t("Gallery.Placing") });
  document.body.append(ghost, label);
  const size = () => {
    const s = canvas.stage.scale.x;
    ghost.style.width = `${g.w * canvas.grid.size * s}px`;
    ghost.style.height = `${g.h * canvas.grid.size * s}px`;
  };
  size();
  const move = (ev) => {
    size();
    ghost.style.left = `${ev.clientX}px`; ghost.style.top = `${ev.clientY}px`;
    label.style.left = `${ev.clientX}px`; label.style.top = `${ev.clientY + g.h * canvas.grid.size * canvas.stage.scale.x / 2 + 8}px`;
  };
  const down = async (ev) => {
    if (ev.target?.id !== "board") return;          // only clicks on the map
    ev.preventDefault(); ev.stopPropagation();
    if (ev.button !== 0) return stopPlacement();      // right click cancels
    const p = canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
    const w = g.w * canvas.grid.size, h = g.h * canvas.grid.size;
    let x = p.x - w / 2, y = p.y - h / 2;
    if (!ev.shiftKey) {                               // snap to grid unless Shift is held
      x = Math.round(x / canvas.grid.size) * canvas.grid.size;
      y = Math.round(y / canvas.grid.size) * canvas.grid.size;
    }
    stopPlacement();
    if (V14()) { x += w / 2; y += h / 2; }          // v14: x/y is the centre (anchor 0.5)
    await canvas.scene.createEmbeddedDocuments("Tile", [{
      texture: { src: g.src }, x, y, width: w, height: h,
      flags: { [MODULE_ID]: { piano: true } }
    }]);
    ui.notifications.info(t("Gallery.Placed"));
  };
  const key = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); stopPlacement(); } };
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("keydown", key, true);
  placing = { ghost, label, move, down, key };
}

function stopPlacement() {
  if (!placing) return;
  window.removeEventListener("pointermove", placing.move, true);
  window.removeEventListener("pointerdown", placing.down, true);
  window.removeEventListener("keydown", placing.key, true);
  placing.ghost.remove(); placing.label.remove();
  placing = null;
}

/* ---------------- Toolbar button (Tiles layer) ---------------- */

export function addToolbarButton(controls) {
  if (!game.user.isGM) return;
  const tiles = controls?.tiles ?? (Array.isArray(controls) ? controls.find(c => c.name === "tiles") : null);
  if (!tiles) return;
  const tool = {
    name: "playablePiano", title: "PLAYABLE_PIANO.Gallery.Title", icon: "fa-solid fa-music",
    button: true, visible: true, order: 99, onChange: () => openGallery()
  };
  if (Array.isArray(tiles.tools)) tiles.tools.push(tool);
  else tiles.tools[tool.name] = tool;
}

/* ---------------- Click a piano tile to play ---------------- */

/** Tile rectangle (unrotated) and centre. v14 stores x/y at the texture anchor (default: centre); v13 at top-left. */
const V14 = () => (game.release?.generation ?? 13) >= 14;
export function tileRect(d) {
  const ax = V14() ? (d.texture?.anchorX ?? 0.5) : 0, ay = V14() ? (d.texture?.anchorY ?? 0.5) : 0;
  const left = d.x - ax * d.width, top = d.y - ay * d.height;
  return { left, top, width: d.width, height: d.height, cx: left + d.width / 2, cy: top + d.height / 2 };
}

/** How a piano opens: "icon", "tile" (click the piano itself) or "both". Per tile, else the world default. */
export const openMode = (d) => d.flags?.[MODULE_ID]?.mode || setting("openMode") || "tile";
const iconOpts = (d) => ({ x: 0, y: 0, scale: 1, rot: 0, ...(d.flags?.[MODULE_ID]?.icon ?? {}) });

const pianosHere = () => (canvas?.scene?.tiles?.contents ?? []).filter(d => isPianoTile(d) && !d.hidden);

/** Smallest piano tile containing point p (rotation-aware) */
function pianoAt(p) {
  return pianosHere().filter(d => {
    const { cx, cy } = tileRect(d);
    const r = -Math.toRadians(d.rotation ?? 0);
    const dx = p.x - cx, dy = p.y - cy;
    const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
    return Math.abs(lx) <= d.width / 2 && Math.abs(ly) <= d.height / 2;
  }).sort((a, b) => a.width * a.height - b.width * b.height)[0];
}

/** Nearest piano tile within reach of my token (null if none) */
export function pianoInReach() {
  if (!canvas?.ready) return null;
  const token = myToken();
  if (!token) return null;
  const reach = setting("reach") || 5;
  let best = null, bestD = Infinity;
  for (const d of pianosHere()) {
    const dist = distanceToTile(d, token);
    if (dist <= reach && dist < bestD) { best = d; bestD = dist; }
  }
  return best;
}

export const tileSource = (d) => {
  const r = tileRect(d), f = d.flags?.[MODULE_ID] ?? {};
  return { scene: d.parent?.id ?? canvas.scene.id, x: r.cx, y: r.cy, vol: f.volume ?? 1, range: f.range ?? null, tile: d.uuid };
};

/** Distance (scene units) from the token's edge to the tile rectangle; 0 if touching. */
function distanceToTile(d, token) {
  const b = token.bounds ?? { x: token.center.x, y: token.center.y, width: 0, height: 0 };
  const r = tileRect(d);
  const dx = Math.max(0, r.left - (b.x + b.width), b.x - (r.left + r.width));
  const dy = Math.max(0, r.top - (b.y + b.height), b.y - (r.top + r.height));
  return Math.hypot(dx, dy) / (canvas.grid.size / canvas.grid.distance);
}

/* ---------------- Click the piano itself (mode "tile" or "both") ---------------- */

function hitsVisiblePart(d, p) {
  const mesh = d.object?.mesh;
  try { if (mesh?.containsCanvasPoint) return mesh.containsCanvasPoint(p, 0.5); } catch (_e) { /* fall back to rectangle */ }
  return pianoAt(p) === d;
}

export function onBoardClick(ev, openPiano) {
  if (placing || !canvas?.ready || ev.button !== 0) return;
  if (canvas.activeLayer === canvas.tiles && ev.detail < 2) return;   // Tiles layer: single click selects
  const p = canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
  const tile = pianosHere()
    .filter(d => openMode(d) !== "icon" && hitsVisiblePart(d, p))
    .sort((a, b) => a.width * a.height - b.width * b.height)[0];
  if (!tile) return;
  const reach = Number(setting("reach")) || 0;
  if (reach && !game.user.isGM) {
    if (!myToken()) return ui.notifications.warn(t("NeedToken"));
    const dist = tokenDistance(tile);
    if (dist > reach) return ui.notifications.warn(t("TooFar", { dist: Math.round(dist), reach }));
  }
  openPiano(tileSource(tile));
}

/* ---------------- Piano key icon next to each piano ----------------
 * A small keyboard icon is drawn in the #hud layer (it follows pan and zoom) at the bottom edge of every piano tile.
 * Clicking it opens the piano. Settings: "iconRange" (who sees it: 0 = always) and "reach" (who may play: 0 = anyone). */

const tokenDistance = (d) => { const tok = myToken(); return tok ? distanceToTile(d, tok) : Infinity; };

/** Icon position: tile centre by default; the GM can drag it (offset saved on the tile as fractions of its size). */
function iconPoint(d) {
  const { cx, cy } = tileRect(d);
  const off = iconOpts(d);
  const r = Math.toRadians(d.rotation ?? 0);
  const ox = (off.x ?? 0) * d.width, oy = (off.y ?? 0) * d.height;
  return { x: cx + ox * Math.cos(r) - oy * Math.sin(r), y: cy + ox * Math.sin(r) + oy * Math.cos(r) };
}

/** Scene point → icon offset (fractions, tile-local) */
function offsetFor(d, p) {
  const { cx, cy } = tileRect(d);
  const r = -Math.toRadians(d.rotation ?? 0);
  const dx = p.x - cx, dy = p.y - cy;
  const lx = dx * Math.cos(r) - dy * Math.sin(r), ly = dx * Math.sin(r) + dy * Math.cos(r);
  const clamp = (v) => Math.max(-1.5, Math.min(1.5, v));
  return { x: clamp(lx / d.width), y: clamp(ly / d.height) };
}

let layer = null, queued = false;

/* Mouse wheel on an icon. While the GM keeps turning the wheel, every wheel event goes to the same icon
 * (the icon shrinks or turns under the cursor; without this the map would start zooming = "jumping"). */
let wheelLock = null;   // { el, until }
window.addEventListener("wheel", (ev) => {
  if (!wheelLock || Date.now() > wheelLock.until || !wheelLock.el.isConnected) { wheelLock = null; return; }
  if (ev.target === wheelLock.el || wheelLock.el.contains(ev.target)) return;   // the icon's own listener handles it
  iconWheel(wheelLock.el, ev, wheelLock.open);
}, { capture: true, passive: false });

function iconWheel(el, ev, openPiano) {
  ev.preventDefault(); ev.stopPropagation();
  const tile = canvas.scene?.tiles?.get(el.dataset.tile);
  if (!tile) return;
  // Shift + wheel is turned into a horizontal scroll by browsers on Windows: deltaY is 0 there, deltaX carries it
  const delta = ev.deltaY || ev.deltaX;
  if (!delta) return;
  const dir = delta > 0 ? -1 : 1;
  wheelLock = { el, until: Date.now() + 600, open: openPiano };
  el._live ??= iconOpts(tile);
  el._busy = true;
  game.tooltip?.deactivate?.();
  const live = el._live;
  if (ev.shiftKey) live.rot = (((Math.round((live.rot || 0) + dir * 15) + 180) % 360) + 360) % 360 - 180;
  else live.scale = Math.round(Math.max(0.3, Math.min(3, (live.scale || 1) + dir * 0.1)) * 10) / 10;
  const size = canvas.grid.size * 0.5 * live.scale;
  const p = iconPoint(tile);
  Object.assign(el.style, { left: `${p.x - size / 2}px`, top: `${p.y - size * 0.3}px`, width: `${size}px`, height: `${size * 0.6}px` });
  el.style.setProperty("--pp-rot", `${(live.rot || 0) + (tile.rotation ?? 0)}deg`);
  clearTimeout(el._wheelSave);
  el._wheelSave = setTimeout(async () => {
    const v = el._live; el._live = null;
    try { await tile.update({ [`flags.${MODULE_ID}.icon`]: v }); }
    finally { el._busy = false; drawIcons(openPiano); }
  }, 500);
}
export function drawIcons(openPiano) {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    const hud = document.getElementById("hud");
    if (!hud || !canvas?.ready) return;
    if (!layer || !hud.contains(layer)) { layer = Object.assign(document.createElement("div"), { id: "pp-icons" }); hud.append(layer); }
    const range = Number(setting("iconRange")) || 0;
    const reach = Number(setting("reach")) || 0;
    const seen = new Set();
    for (const d of pianosHere()) {
      const dist = tokenDistance(d);
      const visible = openMode(d) !== "tile" && (game.user.isGM || !range || dist <= range);
      let el = layer.querySelector(`[data-tile="${d.id}"]`);
      if (!visible) { el?.remove(); continue; }
      seen.add(d.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "pp-icon";
        el.dataset.tile = d.id;
        el.innerHTML = `<span class="w"></span><span class="w"></span><span class="w"></span><span class="w"></span><span class="w"></span>
          <span class="b" style="left:14%"></span><span class="b" style="left:34%"></span><span class="b" style="left:74%"></span>`;
        let drag = null;
        el.addEventListener("pointerdown", (ev) => {
          ev.stopPropagation(); ev.preventDefault();
          if (ev.button !== 0) return;
          drag = { x: ev.clientX, y: ev.clientY, moved: false };
          if (game.user.isGM) el.setPointerCapture(ev.pointerId);
        });
        el.addEventListener("pointermove", (ev) => {
          if (!drag || !game.user.isGM) return;
          if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 5) return;
          if (!drag.moved) game.tooltip?.deactivate?.();
          drag.moved = true;
          el._busy = true;
          el.classList.add("dragging");
          const p = canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
          const size = canvas.grid.size * 0.5 * (iconOpts(canvas.scene.tiles.get(el.dataset.tile) ?? {}).scale || 1);
          el.style.left = `${p.x - size / 2}px`; el.style.top = `${p.y - size * 0.3}px`;
        });
        el.addEventListener("pointerup", async (ev) => {
          ev.stopPropagation();
          const d0 = drag; drag = null;
          el.classList.remove("dragging");
          const tile = canvas.scene?.tiles?.get(el.dataset.tile);
          if (!tile || !d0) return;
          if (d0.moved) {     // GM moved the icon: save the new spot on the tile
            const p = canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
            try { await tile.update({ [`flags.${MODULE_ID}.icon`]: { ...iconOpts(tile), ...offsetFor(tile, p) } }); }
            finally { el._busy = false; drawIcons(openPiano); }
            return;
          }
          openFor(tile);
        });
        // GM: mouse wheel = size, Shift + wheel = direction (see iconWheel)
        el.addEventListener("wheel", (ev) => { if (game.user.isGM) iconWheel(el, ev, openPiano); }, { passive: false });
        const openFor = (tile) => {
          if (!tile) return;
          const r = Number(setting("reach")) || 0;
          if (r && !game.user.isGM) {
            if (!myToken()) return ui.notifications.warn(t("NeedToken"));
            const dd = tokenDistance(tile);
            if (dd > r) return ui.notifications.warn(t("TooFar", { dist: Math.round(dd), reach: r }));
          }
          openPiano(tileSource(tile));
        };
        layer.append(el);
      }
      if (!el._busy) {
        const p = iconPoint(d);
        const o = iconOpts(d);
        const size = canvas.grid.size * 0.5 * (o.scale || 1);
        Object.assign(el.style, { left: `${p.x - size / 2}px`, top: `${p.y - size * 0.3}px`, width: `${size}px`, height: `${size * 0.6}px` });
        el.style.setProperty("--pp-rot", `${(o.rot || 0) + (d.rotation ?? 0)}deg`);
      }
      el.classList.toggle("far", !game.user.isGM && !!reach && dist > reach);
      const tip = el.classList.contains("far") ? t("TooFarShort") : (game.user.isGM ? t("PromptGM") : t("Prompt"));
      if (el.dataset.tooltip !== tip) el.dataset.tooltip = tip;
    }
    layer.querySelectorAll(".pp-icon").forEach(el => { if (!seen.has(el.dataset.tile)) el.remove(); });
  });
}
