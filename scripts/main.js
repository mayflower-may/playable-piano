// Playable Piano: entry point (settings, socket, hooks, API).
import { MODULE_ID, SOCKET, setting, registry, loudness } from "./util.js";
import { syncTilePlayers } from "./player.js";
import { audio } from "./audio.js";
import { PianoApp, chooseVisibleSongs } from "./app.js";
import { addToolbarButton, openGallery, tileHudButton, makeSelectedPianos, drawIcons, onBoardClick, configurePiano } from "./tiles.js";

let app = null;

export function openPiano(source = null) {
  // Open right away; samples load/resume in the background (awaiting them made the first click feel dead)
  audio.wake().catch(err => console.warn(`${MODULE_ID} | audio`, err));
  app ??= new PianoApp();
  app.source = source;
  app.render({ force: true });
  if (app.rendered) app.bringToFront?.();
  return app;
}

async function loadLocalExtras() {
  const base = `modules/${MODULE_ID}/local`;
  try {
    const r = await fetch(`${base}/songs.json`, { cache: "no-cache" });
    if (r.ok) game.modules.get(MODULE_ID).api.registerSongs(await r.json());
  } catch (_e) { /* no local songs */ }
  if (registry.pageSound) return;
  for (const ext of ["ogg", "opus", "mp3", "wav"]) {
    try {
      const r = await fetch(`${base}/page-turn.${ext}`, { method: "HEAD", cache: "no-cache" });
      if (r.ok) { registry.localPageSound = `${base}/page-turn.${ext}`; audio.preloadPage(registry.localPageSound); return; }
    } catch (_e) { /* try next */ }
  }
}

Hooks.once("init", () => {
  const reg = (k, o) => game.settings.register(MODULE_ID, k, o);
  reg("volume", { name: "PLAYABLE_PIANO.Settings.Volume", scope: "client", config: true, type: Number, default: 0.6,
    range: { min: 0, max: 1, step: 0.05 }, onChange: v => audio.setVolume(v) });
  reg("range", { name: "PLAYABLE_PIANO.Settings.Range", hint: "PLAYABLE_PIANO.Settings.RangeHint",
    scope: "world", config: true, type: Number, default: 30 });
  reg("gmHearsAll", { name: "PLAYABLE_PIANO.Settings.GmHearsAll", scope: "world", config: true, type: Boolean, default: true });
  reg("reach", { name: "PLAYABLE_PIANO.Settings.Reach", hint: "PLAYABLE_PIANO.Settings.ReachHint",
    scope: "world", config: true, type: Number, default: 5 });
  reg("openMode", { name: "PLAYABLE_PIANO.Settings.OpenMode", hint: "PLAYABLE_PIANO.Settings.OpenModeHint",
    scope: "world", config: true, type: String, default: "tile",
    choices: { icon: "PLAYABLE_PIANO.Config.ModeIcon", tile: "PLAYABLE_PIANO.Config.ModeTile", both: "PLAYABLE_PIANO.Config.ModeBoth" } });
  reg("iconRange", { name: "PLAYABLE_PIANO.Settings.IconRange", hint: "PLAYABLE_PIANO.Settings.IconRangeHint",
    scope: "world", config: true, type: Number, default: 0 });
  reg("sampleFolder", { name: "PLAYABLE_PIANO.Settings.Samples", hint: "PLAYABLE_PIANO.Settings.SamplesHint",
    scope: "world", config: true, type: String, default: `modules/${MODULE_ID}/samples` });
  reg("autoplay", { name: "PLAYABLE_PIANO.Settings.Autoplay", hint: "PLAYABLE_PIANO.Settings.AutoplayHint",
    scope: "world", config: true, type: Boolean, default: false, requiresReload: false,
    onChange: () => { if (app?.rendered) app.render(); } });
  reg("pageSoundOn", { name: "PLAYABLE_PIANO.Settings.PageSoundOn", scope: "world", config: true, type: Boolean, default: true });
  reg("pageSound", { name: "PLAYABLE_PIANO.Settings.PageSound", hint: "PLAYABLE_PIANO.Settings.PageSoundHint",
    scope: "world", config: true, type: String, default: "", filePicker: "audio", onChange: v => audio.preloadPage(v) });
  reg("customPianos", { scope: "world", config: false, type: Array, default: [] });
  reg("playersCanAdd", { name: "PLAYABLE_PIANO.Settings.PlayersCanAdd", hint: "PLAYABLE_PIANO.Settings.PlayersCanAddHint",
    scope: "world", config: true, type: Boolean, default: false, onChange: () => { if (app?.rendered) app.render(); } });
  reg("playersCanRecord", { name: "PLAYABLE_PIANO.Settings.PlayersCanRecord", hint: "PLAYABLE_PIANO.Settings.PlayersCanRecordHint",
    scope: "world", config: true, type: Boolean, default: true, onChange: () => { if (app?.rendered) app.render(); } });
  reg("hiddenSongs", { scope: "world", config: false, type: Array, default: [], onChange: () => { if (app?.rendered) app.refreshSongs(); } });
  reg("songs", { scope: "world", config: false, type: Array, default: [], onChange: () => { if (app?.rendered) app.refreshSongs(); } });

  // API is ready from "init", so other modules can add songs in their own init/setup/ready
  game.modules.get(MODULE_ID).api = {
    open: (...a) => openPiano(...a), openGallery: (...a) => openGallery(...a), makeSelectedPianos: (...a) => makeSelectedPianos(...a),
    configurePiano: (...a) => configurePiano(...a), audio,
    /** Add songs: [{id, name, difficulty: "easy"|"medium"|"hard", sheet, beats?}] */
    registerSongs: (list) => { for (const s of list ?? []) if (s?.id && s.sheet && !registry.songs.some(x => x.id === s.id)) registry.songs.push(s); if (app?.rendered) app.refreshSongs(); },
    /** Use your own page-turn sound (file path); null = built-in synthesized one */
    setPageSound: (src) => { registry.pageSound = src || null; if (src && game.ready) audio.preloadPage(src); }
  };

  // Settings → "Sheets players can see" button (opens the same window as the eye button in the piano)
  class VisibleSongsMenu extends foundry.applications.api.ApplicationV2 {
    async render() { chooseVisibleSongs(); return this; }
  }
  game.settings.registerMenu(MODULE_ID, "visibleSongs", {
    name: "PLAYABLE_PIANO.Visible.Title", label: "PLAYABLE_PIANO.Visible.Button", hint: "PLAYABLE_PIANO.Visible.MenuHint",
    icon: "fa-solid fa-eye", type: VisibleSongsMenu, restricted: true
  });

  game.keybindings.register(MODULE_ID, "open", {
    name: "PLAYABLE_PIANO.Settings.OpenKey",
    editable: [{ key: "KeyP", modifiers: ["Control", "Shift"] }],
    restricted: false,
    onDown: () => { openPiano(); return true; }
  });
});

Hooks.on("getSceneControlButtons", addToolbarButton);
Hooks.on("renderTileHUD", tileHudButton);
// GM: pianos that play by themselves (tile option) start / stop with tile changes
for (const h of ["createTile", "updateTile", "deleteTile", "updateScene", "deleteScene"]) Hooks.on(h, () => syncTilePlayers());

// Piano key icons: redraw as tokens move and pianos change
for (const h of ["canvasReady", "controlToken", "refreshToken", "createTile", "updateTile", "deleteTile", "updateSetting"]) {
  Hooks.on(h, () => drawIcons(openPiano));
}

// "/piano" in chat opens the piano
Hooks.on("chatMessage", (_log, message) => {
  if (!/^\/piano\b/i.test(String(message).trim())) return;
  openPiano();
  return false;
});

Hooks.once("ready", () => {
  game.socket.on(SOCKET, (data) => {
    if (!data || data.user === game.user.id) return;
    if (data.type === "release") return audio.release(`${data.user}:${data.midi}`);
    if (data.type !== "note") return;
    const k = loudness(data);
    if (k <= 0.01) return;
    audio.play(data.midi, { velocity: (data.vel ?? 0.75) * (data.vol ?? 1) * k, key: `${data.user}:${data.midi}` });
  });
  // Optional local extras (NOT part of the release; the local/ folder is git-ignored):
  //   local/songs.json      → extra songs for this server only (e.g. copyrighted pieces you may not redistribute)
  //   local/page-turn.ogg|opus|mp3 → page-turn sound, used when the "Page-turn sound" setting is empty
  loadLocalExtras();
  if (setting("pageSound")) audio.preloadPage(setting("pageSound"));

  // Pre-load samples in the background so the first note does not stall
  audio.wake().catch(err => console.warn(`${MODULE_ID} | sample preload skipped`, err));

  drawIcons(openPiano);
  syncTilePlayers();
  // Clicking the piano itself (open mode "tile"/"both"): taken from #board directly, attached at "ready"
  document.getElementById("board")?.addEventListener("pointerdown", (ev) => {
    try { onBoardClick(ev, openPiano); } catch (err) { console.warn(`${MODULE_ID} | tile click`, err); }
  });

});


