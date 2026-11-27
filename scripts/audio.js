// Audio engine: real piano samples (pitch-shifted from the nearest root), additive synth as fallback.
import { MODULE_ID, setting } from "./util.js";
import { midiToHz } from "./notation.js";

const VOICE_LIMIT = 40;    // above this the oldest voice is stopped (prevents crackle with sustain + fast play)
const VOICE_TTL = 15000;   // sustained voices are forgotten after this

export class AudioEngine {
  #ctx = null;
  #master = null;
  #noise = null;
  #samples = new Map();
  #voices = new Map();     // key → stop()
  #active = [];            // all playing voices, oldest first
  #loaded = false;

  get ctx() {
    if (this.#ctx) return this.#ctx;
    let ctx = game.audio?.interface ?? game.audio?.context ?? null;
    if (!ctx || typeof ctx.createGain !== "function") ctx = new (window.AudioContext ?? window.webkitAudioContext)();
    this.#ctx = ctx;
    this.#master = ctx.createGain();
    this.#master.gain.value = setting("volume");
    this.#master.connect(ctx.destination);
    return ctx;
  }

  get hasSamples() { return this.#samples.size > 0; }

  async wake() {
    const ctx = this.ctx;
    if (ctx.state === "suspended") await ctx.resume();
    if (!this.#loaded) await this.#loadSamples();
  }

  setVolume(v) { if (this.#master) this.#master.gain.value = v; }

  /** Loads <folder>/C4.ogg, E4.ogg, Gs4.ogg … (C, E, G# per octave = at most 2 semitones of pitch-shift). */
  async #loadSamples() {
    this.#loaded = true;
    const folder = String(setting("sampleFolder") ?? "").trim().replace(/\/$/, "");
    if (!folder) return;
    const candidates = [];
    for (let o = 2; o <= 7; o++) {
      for (const [n, off] of [["C", 0], ["E", 4], ["Gs", 8]]) {
        const midi = 12 * (o + 1) + off;
        if (midi > 96) continue;
        candidates.push([`${n}${o}`, midi]);
      }
    }
    await Promise.all(candidates.map(async ([n, midi]) => {
      for (const ext of ["ogg", "mp3", "wav"]) {
        try {
          const res = await fetch(`${folder}/${n}.${ext}`);
          if (!res.ok) continue;
          this.#samples.set(midi, await this.ctx.decodeAudioData(await res.arrayBuffer()));
          return;
        } catch (_e) { /* try next extension */ }
      }
    }));
    console.log(`${MODULE_ID} | ${this.#samples.size} samples loaded`);
  }

  #noiseBuffer() {
    if (this.#noise) return this.#noise;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 0.05);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return (this.#noise = buf);
  }

  play(midi, { velocity = 0.75, key = null } = {}) {
    const ctx = this.ctx;
    if (ctx.state === "suspended") ctx.resume();
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = velocity;
    out.connect(this.#master);
    const rawStop = this.hasSamples ? this.#playSample(midi, out, now) : this.#synth(midi, out, now);

    let done = false;
    const forget = () => { const i = this.#active.indexOf(stop); if (i >= 0) this.#active.splice(i, 1); };
    const stop = () => { if (done) return; done = true; forget(); rawStop(); };
    this.#active.push(stop);
    while (this.#active.length > VOICE_LIMIT) this.#active[0]();
    setTimeout(() => { if (!done) { done = true; forget(); } }, VOICE_TTL);

    if (key) {
      this.#voices.get(key)?.();
      this.#voices.set(key, stop);
      setTimeout(() => { if (this.#voices.get(key) === stop) this.#voices.delete(key); }, VOICE_TTL);
    }
  }

  #playSample(midi, out, now) {
    const ctx = this.ctx;
    let root = 60, diff = 999;
    for (const k of this.#samples.keys()) { const d = Math.abs(midi - k); if (d < diff) { diff = d; root = k; } }
    const src = ctx.createBufferSource();
    src.buffer = this.#samples.get(root);
    src.playbackRate.value = Math.pow(2, (midi - root) / 12);
    src.connect(out);
    src.start(now);
    return () => {
      const t = ctx.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setValueAtTime(Math.max(out.gain.value, 0.0001), t);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      try { src.stop(t + 0.33); } catch (_e) { /* already stopped */ }
    };
  }

  /** Additive synthesis with slight inharmonicity and a hammer click. */
  #synth(midi, out, now) {
    const ctx = this.ctx;
    const hz = midiToHz(midi);
    const B = 0.0006;
    const amps = [1, 0.42, 0.2, 0.11, 0.06, 0.035, 0.02];
    const baseDur = Math.max(0.7, 9 * Math.pow(0.5, (midi - 24) / 30));
    const body = ctx.createGain();
    body.gain.value = 1;
    body.connect(out);
    const oscs = [];
    amps.forEach((amp, i) => {
      const n = i + 1;
      const f = hz * n * Math.sqrt(1 + B * n * n);
      if (f > 17000) return;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = ctx.createGain();
      const dur = baseDur / (1 + i * 0.6);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(amp, now + 0.004 + i * 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(g).connect(body);
      o.start(now);
      o.stop(now + dur + 0.05);
      oscs.push(o);
    });
    const click = ctx.createBufferSource();
    click.buffer = this.#noiseBuffer();
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = Math.min(hz * 5, 6000);
    band.Q.value = 1.2;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.12, now);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    click.connect(band).connect(cg).connect(body);
    click.start(now);
    return () => {
      const t = ctx.currentTime;
      body.gain.cancelScheduledValues(t);
      body.gain.setValueAtTime(Math.max(body.gain.value, 0.0001), t);
      body.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      oscs.forEach(o => { try { o.stop(t + 0.27); } catch (_e) { /* */ } });
    };
  }

  /** Page-turn sound when switching sheets. Files are decoded once and kept in memory, and any silence at the
   *  start of the file is skipped, so the sound starts the moment the page turns. */
  #pages = new Map();   // src → Promise<{buffer, offset}>
  preloadPage(src) {
    if (!src) return null;
    if (!this.#pages.has(src)) {
      this.#pages.set(src, (async () => {
        const buffer = await this.ctx.decodeAudioData(await (await fetch(src)).arrayBuffer());
        const d = buffer.getChannelData(0);
        let i = 0;
        while (i < d.length && Math.abs(d[i]) < 0.02) i++;      // first audible sample
        return { buffer, offset: Math.max(0, i / buffer.sampleRate - 0.01) };
      })().catch(err => { console.warn(`${MODULE_ID} | page sound`, err); this.#pages.delete(src); return null; }));
    }
    return this.#pages.get(src);
  }

  async pageTurn(src = null) {
    const ctx = this.ctx;
    if (ctx.state === "suspended") ctx.resume();
    const out = ctx.createGain();
    out.gain.value = 0.9;
    out.connect(this.#master);
    if (src) {
      const p = await this.preloadPage(src);
      if (p) {
        const s = ctx.createBufferSource();
        s.buffer = p.buffer;
        s.connect(out);
        s.start(ctx.currentTime, p.offset);   // plays to the end of the file
        return;
      }
    }
    // synthesized: a short band of noise sweeping up, like paper flipping
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.35);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (0.6 + 0.4 * Math.sin(i / len * Math.PI * 9));
    const src2 = ctx.createBufferSource(); src2.buffer = buf;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(900, now); bp.frequency.exponentialRampToValueAtTime(4200, now + 0.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.5, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    src2.connect(bp).connect(g).connect(out); src2.start(now);
  }

  release(key) {
    const stop = this.#voices.get(key);
    if (!stop) return;
    this.#voices.delete(key);
    stop();
  }

  releaseAll(prefix) {
    for (const k of [...this.#voices.keys()]) if (k.startsWith(prefix)) this.release(k);
  }
}

export const audio = new AudioEngine();
