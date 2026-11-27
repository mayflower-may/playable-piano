// MIDI → virtualpiano notation.
// Reads a Standard MIDI File (e.g. MuseScore "Export → MIDI"); notes starting together become chords [..],
// bar lines | are inserted, notes outside the keyboard range (C2–C7) are octave-shifted inside.

const WHITE = "1234567890qwertyuiopasdfghjklzxcvbnm";
const BLACK = "!@$%^*(QWETYIOPSDGHJLZCVB";
const LOW = 36, HIGH = 96;   // C2 … C7

/** midi → character (must be in range) */
const CHAR_OF = (() => {
  const map = new Map();
  const steps = [0, 2, 4, 5, 7, 9, 11], hasBlack = new Set([0, 1, 3, 4, 5]);
  let b = 0;
  for (let i = 0; i < WHITE.length; i++) {
    const midi = LOW + Math.floor(i / 7) * 12 + steps[i % 7];
    map.set(midi, WHITE[i]);
    if (i < WHITE.length - 1 && hasBlack.has(i % 7)) map.set(midi + 1, BLACK[b++]);
  }
  return map;
})();

/** Raw MIDI bytes → [{tick, note, channel}] + ticks per quarter + bar length in ticks */
function readMidi(buffer) {
  const v = new DataView(buffer);
  let p = 0;
  const str = (n) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint8(p + i)); p += n; return s; };
  const u32 = () => { const x = v.getUint32(p); p += 4; return x; };
  const u16 = () => { const x = v.getUint16(p); p += 2; return x; };
  const vlq = () => { let x = 0, b; do { b = v.getUint8(p++); x = (x << 7) | (b & 0x7f); } while (b & 0x80); return x; };
  if (str(4) !== "MThd") throw new Error("not a MIDI file");
  const headerLen = u32(); u16(); const trackCount = u16(); const tpq = u16(); p += headerLen - 6;
  if (tpq & 0x8000) throw new Error("SMPTE-timed MIDI is not supported");
  const notes = [];
  let barTicks = tpq * 4;
  for (let track = 0; track < trackCount && p < v.byteLength; track++) {
    if (str(4) !== "MTrk") break;
    const trackLen = u32();
    const end = p + trackLen;
    let tick = 0, status = 0;
    while (p < end) {
      tick += vlq();
      const b = v.getUint8(p);
      if (b & 0x80) { status = b; p++; } else if (!status) break;    // running status
      const type = status & 0xf0, channel = status & 0x0f;
      if (status === 0xff) {                                          // meta event
        const meta = v.getUint8(p++); const len = vlq();
        if (meta === 0x58 && len >= 2) barTicks = tpq * 4 * v.getUint8(p) / Math.pow(2, v.getUint8(p + 1));   // time signature
        p += len; status = 0;
      } else if (status === 0xf0 || status === 0xf7) { p += vlq(); status = 0; }   // sysex
      else if (type === 0x90) { const n = v.getUint8(p), vel = v.getUint8(p + 1); p += 2; if (vel > 0 && channel !== 9) notes.push({ tick, note: n, channel, track }); }
      else if (type === 0x80 || type === 0xa0 || type === 0xb0 || type === 0xe0) p += 2;
      else if (type === 0xc0 || type === 0xd0) p += 1;
      else break;
    }
    p = end;
  }
  return { notes, tpq, barTicks };
}

/**
 * @param {ArrayBuffer} buffer
 * @param {{melody?: boolean}} o  melody: keep only the highest note at each moment (right hand)
 * @returns {{text: string, steps: number, shift: number, beats: number[]}}
 */
export function midiToSheet(buffer, { melody = false } = {}) {
  const { notes, tpq, barTicks } = readMidi(buffer);
  if (!notes.length) throw new Error("no notes in file");
  // Octave shift that fits the most notes on the keyboard; on ties, the smallest shift wins
  let shift = 0, fewestOut = Infinity;
  for (const k of [0, -12, 12, -24, 24, -36, 36]) {
    const out = notes.filter(n => n.note + k < LOW || n.note + k > HIGH).length;
    if (out < fewestOut) { fewestOut = out; shift = k; }
  }
  const fit = (n) => { let m = n + shift; while (m < LOW) m += 12; while (m > HIGH) m -= 12; return m; };
  // Notes starting together (tolerance: a 1/32 note) form one step
  const tolerance = Math.max(1, Math.round(barTicks / 32));
  const sorted = [...notes].sort((a, b) => a.tick - b.tick || b.note - a.note);
  const groups = [];
  for (const n of sorted) {
    const g = groups.at(-1);
    if (g && n.tick - g.tick <= tolerance) g.n.add(fit(n.note)); else groups.push({ tick: n.tick, n: new Set([fit(n.note)]) });
  }
  const parts = [];
  const onsets = [];      // onset tick of every emitted step (for the rhythm)
  let lastBar = 0;
  for (const g of groups) {
    const bar = Math.floor(g.tick / barTicks);
    if (bar > lastBar) { parts.push("|"); lastBar = bar; }
    let ns = [...g.n].sort((a, b) => a - b);
    if (melody) ns = [ns.at(-1)];
    const chars = ns.map(m => CHAR_OF.get(m)).filter(Boolean).join("");
    if (!chars) continue;
    parts.push(chars.length > 1 ? `[${chars}]` : chars);
    onsets.push(g.tick);
  }
  // beats to wait after each step (quarter note = 1); used by autoplay to keep the original rhythm
  const beats = onsets.map((tk, i) => i + 1 < onsets.length ? Math.round(((onsets[i + 1] - tk) / tpq) * 1000) / 1000 : 1);
  // a line break every 8 bars
  let text = "", barCount = 0;
  for (const p of parts) {
    if (p === "|") { barCount++; text += barCount % 8 === 0 ? " |\n" : " | "; continue; }
    text += (text && !/\s$/.test(text) ? " " : "") + p;
  }
  return { text: text.trim(), steps: onsets.length, shift, beats };
}
