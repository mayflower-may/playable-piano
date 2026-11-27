export const MODULE_ID = "playable-piano";
export const SOCKET = `module.${MODULE_ID}`;

export const setting = (key) => {
  try { return game.settings.get(MODULE_ID, key); } catch (_e) { return undefined; }
};
export const t = (key, data) => data ? game.i18n.format(`PLAYABLE_PIANO.${key}`, data) : game.i18n.localize(`PLAYABLE_PIANO.${key}`);
export const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

/** Is this TileDocument a piano? */
export const isPianoTile = (d) => !!d?.flags?.[MODULE_ID]?.piano;

/** The token that represents me: controlled one, else my character's token on this scene */
export const myToken = () => canvas?.tokens?.controlled?.[0] ?? game.user.character?.getActiveTokens?.()?.[0] ?? null;

/** Songs other modules add through the API, and an optional page-turn sound file */
export const registry = { songs: [], pageSound: null };

/** 0..1 loudness of a note for me, by distance from its source (per-piano range, else the world setting) */
export function loudness(data) {
  const range = Number(data?.range ?? setting("range")) || 0;
  if (!range) return 1;
  if (game.user.isGM && setting("gmHearsAll")) return 1;
  if (!data?.scene || data.scene !== canvas?.scene?.id) return 0;
  const me = myToken();
  if (!me || data.x == null) return 1;
  const dist = Math.hypot(me.center.x - data.x, me.center.y - data.y) / (canvas.grid.size / canvas.grid.distance);
  if (dist >= range) return 0;
  return Math.pow(1 - dist / range, 1.6);
}

export const localRead = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch (_e) { return fallback; } };
export const localWrite = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_e) { /* private mode */ } };
