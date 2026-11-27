// Keyboard layout (virtualpiano.net): 36 white + 25 black keys, C2..C7.
// A black key is always Shift + the white key to its left.

export const WHITE_CHARS = "1234567890qwertyuiopasdfghjklzxcvbnm";
export const BLACK_CHARS = "!@$%^*(QWETYIOPSDGHJLZCVB";
const BASE = 36; // C2

const WHITE_STEPS = [0, 2, 4, 5, 7, 9, 11];
const HAS_BLACK = new Set([0, 1, 3, 4, 5]); // C D F G A
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const noteName = (m) => `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;

export const KEYS = (() => {
  const white = [];
  const black = [];
  for (let i = 0; i < WHITE_CHARS.length; i++) {
    const midi = BASE + Math.floor(i / 7) * 12 + WHITE_STEPS[i % 7];
    white.push({ midi, char: WHITE_CHARS[i], index: i });
    if (i < WHITE_CHARS.length - 1 && HAS_BLACK.has(i % 7)) {
      black.push({ midi: midi + 1, char: BLACK_CHARS[black.length], after: i });
    }
  }
  return { white, black };
})();

/** Sheet character → midi */
export const CHAR_MIDI = new Map([...KEYS.white, ...KEYS.black].map(k => [k.char, k.midi]));

/** Physical key (KeyboardEvent.code) + shift → midi. Layout independent (works on QWERTZ, Turkish Q, …). */
const codeOf = (c) => /[0-9]/.test(c) ? `Digit${c}` : `Key${c.toUpperCase()}`;
export const CODE_MIDI = new Map();
for (const k of KEYS.white) CODE_MIDI.set(`0:${codeOf(k.char)}`, k.midi);
for (const k of KEYS.black) CODE_MIDI.set(`1:${codeOf(WHITE_CHARS[k.after])}`, k.midi);

const BLACK_SET = new Set(BLACK_CHARS);
export const isBlackChar = (c) => BLACK_SET.has(c);
/** The white key you hold Shift with to get this black-key character */
export const shiftBaseOf = (c) => WHITE_CHARS[KEYS.black.find(k => k.char === c)?.after] ?? c;

const MIDI_CHAR = new Map([...KEYS.white, ...KEYS.black].map(k => [k.midi, k.char]));

/**
 * A recording → sheet text + beats (so autoplay replays it with the same timing at the default speed).
 * events: [{ t: ms, midi }]. Notes within 45 ms are one chord; notes outside C2–C7 are folded in by octaves.
 */
export function recordingToSheet(events) {
  const fold = (m) => { while (m < 36) m += 12; while (m > 96) m -= 12; return m; };
  const groups = [];
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    const g = groups.at(-1);
    if (g && e.t - g.t <= 45) g.m.add(fold(e.midi)); else groups.push({ t: e.t, m: new Set([fold(e.midi)]) });
  }
  const steps = groups.map(g => { const c = [...g.m].sort((a, b) => a - b).map(m => MIDI_CHAR.get(m)).join(""); return c.length > 1 ? `[${c}]` : c; });
  const MS_PER_BEAT = 2000 / 3;       // autoplay at the default speed (3) waits beats × 2 × 333 ms
  const beats = groups.map((g, i) => i + 1 < groups.length ? Math.round(((groups[i + 1].t - g.t) / MS_PER_BEAT) * 1000) / 1000 : 1);
  let text = "";
  steps.forEach((s, i) => { text += s + (i % 12 === 11 ? "\n" : " "); });
  return { text: text.trim(), beats, steps: steps.length };
}

/**
 * Parse virtualpiano notation.
 * "t t o [tu] | p" → [{type:"note", text, midis:[..], gap}, {type:"bar"}, …]
 * Space separates steps, [..] is a chord, | is a bar line, unknown characters are skipped.
 * gap = how long to wait after the step, in "spaces": letters written together (oop) = 0.5,
 * one space = 1, two spaces / " | " = 2 … (max 4). Line breaks count as one space.
 */
export function parseSheet(text) {
  const out = [];
  const tokens = String(text ?? "").match(/\[[^\]]*\]|\||\s+|[^\s[\]|]/g) ?? [];
  let lastNote = null, ws = 0;
  const closeGap = () => { if (lastNote) lastNote.gap = Math.min(4, ws || 0.5); };
  for (const tk of tokens) {
    if (/^\s+$/.test(tk)) { ws += tk.replace(/[^ \t\n]/g, "").length; continue; }
    if (tk === "|") { out.push({ type: "bar" }); continue; }
    let midis;
    if (tk.startsWith("[")) midis = [...new Set([...tk.slice(1, -1)].map(c => CHAR_MIDI.get(c)).filter(m => m !== undefined))];
    else { const m = CHAR_MIDI.get(tk); midis = m === undefined ? [] : [m]; }
    if (!midis.length) continue;
    closeGap();
    ws = 0;
    lastNote = { type: "note", text: tk, midis, gap: 1 };
    out.push(lastNote);
  }
  closeGap();
  return out;
}
