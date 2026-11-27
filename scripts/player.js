// Pianos that play by themselves: a GM option per piano tile (song, loop, volume, speed, pause).
// Only the active GM's browser runs the players; everyone hears the notes through the socket,
// fading with distance from the piano like normal play.
// Tile flags: selfPlay (song id), selfLoop, selfVolume, selfSpeed, selfPaused, selfRestart (timestamp: jump to the start)
import { MODULE_ID, SOCKET, loudness } from "./util.js";
import { parseSheet } from "./notation.js";
import { allSongs } from "./app.js";
import { audio } from "./audio.js";
import { tileSource } from "./tiles.js";

const players = new Map();   // tile uuid → state
const UNIT = 1000 / 3;        // one "space" at the default autoplay speed
const LOOP_PAUSE = 3000;      // silence between repeats

const iAmRunner = () => game.users.activeGM?.isSelf ?? game.user.isGM;

function stop(uuid) {
  const p = players.get(uuid);
  if (p?.timer) clearTimeout(p.timer);
  players.delete(uuid);
}

function pause(state) {
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
  state.paused = true;
}

function resume(state, delay = 300) {
  if (!state.paused) return;
  state.paused = false;
  state.timer = setTimeout(state.tick, delay);
}

function create(tile, song) {
  const steps = parseSheet(song.sheet).filter(s => s.type === "note");
  if (!steps.length) return null;
  const beats = Array.isArray(song.beats) && song.beats.length === steps.length ? song.beats : null;
  const f = tile.flags?.[MODULE_ID] ?? {};
  const state = { key: `${tile.uuid}:${song.id}`, timer: null, i: 0, paused: true, restart: f.selfRestart ?? 0 };
  const user = `tile-${tile.id}`;
  state.tick = () => {
    if (players.get(tile.uuid) !== state || state.paused) return;
    const live = fromUuidSync(tile.uuid);
    if (!live) return stop(tile.uuid);
    const src = tileSource(live);
    const lf = live.flags?.[MODULE_ID] ?? {};
    const vel = 0.7 * (Number(lf.selfVolume) || 1);   // self-play volume (on top of the piano's own volume)
    const speed = Number(lf.selfSpeed) || 1;          // tempo multiplier
    const s = steps[state.i];
    for (const midi of s.midis) {
      const data = { type: "note", midi, user, scene: src.scene, x: src.x, y: src.y, vel, vol: src.vol, range: src.range };
      game.socket.emit(SOCKET, data);
      const k = loudness(data);                       // the GM hears it too
      if (k > 0.01) audio.play(midi, { velocity: vel * (src.vol ?? 1) * k, key: `${user}:${midi}` });
    }
    const wait = (beats ? Math.max(0.05, beats[state.i]) * 2 * UNIT : (s.gap ?? 1) * UNIT) / Math.max(0.25, speed);
    state.i++;
    if (state.i >= steps.length) {
      if (lf.selfLoop === false) {                    // played once: rewind and wait (paused) for the GM
        state.i = 0;
        pause(state);
        live.update({ [`flags.${MODULE_ID}.selfPaused`]: true }).catch(() => {});
        return;
      }
      state.i = 0;
      state.timer = setTimeout(state.tick, wait + LOOP_PAUSE);
      return;
    }
    state.timer = setTimeout(state.tick, wait);
  };
  return state;
}

/** Start / pause / stop players so they match the tiles' settings (call after any tile change) */
let queued = false;
export function syncTilePlayers() {
  if (queued) return;
  queued = true;
  setTimeout(() => {
    queued = false;
    if (!game.ready || !iAmRunner()) { for (const k of [...players.keys()]) stop(k); return; }
    const wanted = new Map();
    const songs = allSongs({ includeHidden: true });
    for (const scene of game.scenes) {
      for (const tile of scene.tiles) {
        const f = tile.flags?.[MODULE_ID];
        if (!f?.piano || !f.selfPlay || tile.hidden) continue;
        const song = songs.find(s => s.id === f.selfPlay);
        if (song) wanted.set(tile.uuid, { tile, song, f });
      }
    }
    for (const k of [...players.keys()]) {
      const w = wanted.get(k);
      if (!w || players.get(k).key !== `${k}:${w.song.id}`) stop(k);
    }
    for (const [k, { tile, song, f }] of wanted) {
      let state = players.get(k);
      if (!state) { state = create(tile, song); if (!state) continue; players.set(k, state); }
      if ((f.selfRestart ?? 0) !== state.restart) {   // "back to start"
        state.restart = f.selfRestart ?? 0;
        state.i = 0;
        if (!state.paused) { pause(state); resume(state, 200); }
      }
      if (f.selfPaused) pause(state); else resume(state);
    }
  }, 200);
}

/** Is this piano playing right now (for the GM's buttons)? */
export const selfState = (tile) => {
  const f = tile?.flags?.[MODULE_ID] ?? {};
  return !f.selfPlay ? "off" : f.selfPaused ? "paused" : "playing";
};
