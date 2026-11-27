// The piano window: keyboard, sustain/pedal, labels and the sheet-music guide.
import { MODULE_ID, SOCKET, setting, t, esc, myToken, localRead, localWrite, registry } from "./util.js";
import { KEYS, CODE_MIDI, noteName, parseSheet, isBlackChar, shiftBaseOf, recordingToSheet } from "./notation.js";
import { BUILTIN_SONGS } from "./songs.js";
import { midiToSheet } from "./midi.js";
import { audio } from "./audio.js";

const LABELS = ["char", "note", "none"];
/** Loudness steps for the computer keyboard / mouse (a MIDI keyboard uses its own velocity) */
const DYNAMICS = [{ label: "pp", v: 0.3 }, { label: "p", v: 0.5 }, { label: "mf", v: 0.75 }, { label: "f", v: 0.95 }, { label: "ff", v: 1.15 }];
const MY_SONGS = `${MODULE_ID}.mySongs`;    // songs a player added (this browser only)
const LAST_SONG = `${MODULE_ID}.lastSong`;

/** Every song; for players, the ones the GM hid are left out (their own sheets always stay visible) */
/** "Blank sheet": free play, no notes to follow. Kept apart from the song list (not hideable, not for self-play). */
const BLANK_ID = "__blank";
const blankSong = () => ({ id: BLANK_ID, name: t("Sheet.Blank"), sheet: "", source: "blank" });
/** What the sheet dropdown and ‹ › go through: blank sheet first, then the visible songs */
const sheetChoices = () => [blankSong(), ...allSongs()];

export function allSongs({ includeHidden = game.user.isGM } = {}) {
  const world = setting("songs") ?? [];
  const hidden = new Set(setting("hiddenSongs") ?? []);
  const list = [
    // songs added through the API / local folder replace a built-in song with the same id
    ...BUILTIN_SONGS.map(s => ({ ...(registry.songs.find(r => r.id === s.id) ?? s), source: "builtin" })),
    ...registry.songs.filter(r => !BUILTIN_SONGS.some(b => b.id === r.id)).map(s => ({ ...s, source: "builtin" })),
    ...world.map(s => ({ ...s, source: "world" })),
    ...localRead(MY_SONGS, []).map(s => ({ ...s, source: "mine" }))
  ].map(s => ({ ...s, hidden: s.source !== "mine" && hidden.has(s.id) }));
  return includeHidden ? list : list.filter(s => !s.hidden);
}

/** GM: choose which sheets players can see */
export async function chooseVisibleSongs() {
  const list = allSongs({ includeHidden: true }).filter(s => s.source !== "mine");
  const groups = { builtin: t("Sheet.Group.builtin"), world: t("Sheet.Group.world") };
  const content = `<label class="pp-visible-add"><input type="checkbox" name="__playersCanAdd" ${setting("playersCanAdd") === true ? "checked" : ""}> ${t("Settings.PlayersCanAdd")}</label>
    <p class="hint">${t("Visible.Hint")}</p>
    <div class="pp-visible-tools"><a data-all="1"><i class="fa-solid fa-square-check"></i> ${t("Visible.All")}</a>
      <a data-all="0"><i class="fa-regular fa-square"></i> ${t("Visible.None")}</a></div>
    ${Object.entries(groups).map(([k, label]) => {
      const items = list.filter(s => s.source === k);
      return items.length ? `<h4>${esc(label)}</h4><div class="pp-visible-list">${items.map(s =>
        `<label><input type="checkbox" name="${esc(s.id)}" ${s.hidden ? "" : "checked"}> ${esc(s.name)}</label>`).join("")}</div>` : "";
    }).join("")}`;
  const r = await foundry.applications.api.DialogV2.prompt({
    window: { title: t("Visible.Title"), icon: "fa-solid fa-eye" },
    position: { width: 420 },
    classes: ["playable-piano-visible"],
    content,
    ok: { label: t("Config.Save"), icon: "fa-solid fa-check", callback: (_e, b) => ({
      hidden: list.filter(s => !b.form.elements[s.id]?.checked).map(s => s.id),
      canAdd: !!b.form.elements.__playersCanAdd?.checked }) },
    rejectClose: false,
    render: (_ev, dlg) => dlg.element.querySelectorAll("[data-all]").forEach(a => a.addEventListener("click", () =>
      dlg.element.querySelectorAll('.pp-visible-list input[type="checkbox"]').forEach(c => { c.checked = a.dataset.all === "1"; })))
  }).catch(() => null);
  if (!r) return;
  await game.settings.set(MODULE_ID, "hiddenSongs", r.hidden);
  if (r.canAdd !== (setting("playersCanAdd") === true)) await game.settings.set(MODULE_ID, "playersCanAdd", r.canAdd);
}
const difficultyLabel = (d) => ["easy", "medium", "hard"].includes(d) ? t(`Sheet.Difficulty.${d}`) : (d ?? "");
const paintChars = (text) => [...text].map(c => isBlackChar(c)
  ? `<span class="pp-black-char" data-tooltip="Shift + ${esc(shiftBaseOf(c))}">${esc(c)}</span>`
  : esc(c)).join("");

/** "How to play" window */
function showHelp() {
  const row = (k, v) => `<tr><td class="pp-help-k">${k}</td><td>${v}</td></tr>`;
  const kbd = (x) => `<kbd>${esc(x)}</kbd>`;
  const content = `<div class="pp-help">
    <h3>${t("Help.KeysTitle")}</h3>
    <table>
      ${row(`${kbd("1")} … ${kbd("0")} ${kbd("q")} … ${kbd("m")}`, t("Help.White"))}
      ${row(`${kbd("Shift")} + ${t("Help.SameKey")}`, t("Help.Black"))}
      ${row(kbd(t("Help.SpaceKey")), t("Help.PedalText"))}
      ${row(t("Help.Mouse"), t("Help.MouseText"))}
    </table>
    <p class="pp-help-note">${t("Help.Layout")}</p>
    <h3>${t("Help.SheetTitle")}</h3>
    <table>
      ${row("<code>t y u</code>", t("Help.Seq"))}
      ${row("<code>[tu]</code>", t("Help.Chord"))}
      ${row(`<code><span class="pp-black-char">P</span> E @</code>`, t("Help.Upper"))}
      ${row("<code>|</code>", t("Help.Bar"))}
    </table>
    <p class="pp-help-note">${t("Help.Follow")}</p>
    <h3>${t("Help.MixTitle")}</h3>
    <p class="pp-help-note">${t("Help.MixIntro")}</p>
    <table class="pp-help-ex">
      ${row(`<code>[${paintChars("oP")}]</code>`, t("Help.Ex1"))}
      ${row(`<code>[${paintChars("hJz")}]</code>`, t("Help.Ex2"))}
      ${row(`<code>[${paintChars("sDhl")}]</code>`, t("Help.Ex3"))}
    </table>
    <p class="pp-help-note">${t("Help.MixTip")}</p>
    <h3>${t("Help.ButtonsTitle")}</h3>
    <ul>
      <li><b>${t("Labels.Title")}</b>: ${t("Help.LabelsText")}</li>
      <li><b>${t("Sustain")}</b>: ${t("Help.SustainText")}</li>
      <li><b>${t("Sheet.Title")}</b>: ${t("Help.SheetText")}</li>
      <li><i class="fa-solid fa-plus"></i> ${t("Help.AddText")}</li>
    </ul>
    <p class="pp-help-note">${t("Help.Others")}</p>
  </div>`;
  foundry.applications.api.DialogV2.prompt({
    window: { title: t("Help.Title"), icon: "fa-solid fa-circle-question" },
    position: { width: 560 },
    classes: ["playable-piano-help"],
    content,
    ok: { label: t("Help.Ok"), icon: "fa-solid fa-check" },
    rejectClose: false
  }).catch(() => {});
}

const { ApplicationV2 } = foundry.applications.api;

export class PianoApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "playable-piano-app",
    tag: "div",
    window: { title: "PLAYABLE_PIANO.Title", icon: "fa-solid fa-music", resizable: true },
    position: { width: 1020, height: "auto" }
  };

  label = 0;
  pedal = false;
  sustain = true;
  source = null;          // {scene, x, y}: where the sound comes from (the piano tile); null = my token
  sheetOpen = true;
  songId = localRead(LAST_SONG, "turkish-march");
  step = 0;
  follow = true;
  #steps = [];
  #beats = null;           // rhythm from a MIDI import (beats after each note step), if it still matches the sheet
  #hit = new Set();
  #down = new Set();
  #codes = new Map();     // pressed physical key → midi (to release the same note even if Shift changed)
  #onPointerUp = null;
  #onHidden = null;
  #releaseAll = null;
  #keyboard = null;
  #sheet = null;
  #fillList = null;
  #rec = null;             // { start, events: [{t, midi}] } while recording
  octave = 0;              // ↑/↓ shift for the computer keyboard (−2 … +2)
  dynamic = Math.max(0, Math.min(4, Number(localRead(`${MODULE_ID}.dynamic`, 2)) || 0));   // index in DYNAMICS (computer keyboard / mouse); a MIDI keyboard sends its own velocity
  #midiAccess = null;
  #midiOn = false;
  #auto = null;            // autoplay timer
  #press = null;
  #release = null;

  async _renderHTML() {
    const key = (k, kind) => `
      <div class="pp-key ${kind}" data-midi="${k.midi}" title="${noteName(k.midi)}"
           ${kind === "black" ? `style="left: calc(var(--bg) * ${k.after + 1} - var(--sg) / 2)"` : ""}>
        <span class="char">${esc(k.char)}</span><span class="note-label">${noteName(k.midi)}</span>
      </div>`;
    return `
      <div class="pp-body" tabindex="0">
        <div class="pp-focus-hint"><i class="fa-solid fa-keyboard"></i> ${t("FocusHint")}</div>
        <div class="pp-toolbar">
          <button type="button" data-action-pp="label"></button>
          <button type="button" data-action-pp="sheet"></button>
          <button type="button" data-action-pp="advanced"><i class="fa-solid fa-sliders"></i> ${t("Advanced")} <i class="fa-solid fa-caret-down pp-caret"></i></button>
          <button type="button" class="pp-help-btn" data-action-pp="help" data-tooltip="${t("Help.Title")}"><i class="fa-solid fa-circle-question"></i> ${t("Help.Button")}</button>
        </div>
        <div class="pp-toolbar pp-advanced" hidden>
          <button type="button" data-action-pp="sustain"></button>
          <button type="button" data-action-pp="dynamic" data-tooltip="${t("Dynamic.Hint")}"></button>
          <span class="pp-octave" data-tooltip="${t("Octave.Hint")}"></span>
          <button type="button" data-action-pp="midi" data-tooltip="${t("Midi.Hint")}"><i class="fa-solid fa-plug"></i> MIDI</button>
          <span class="pp-pedal">${t("Pedal")}</span>
        </div>
        <div class="pp-sheet">
          <div class="pp-sheet-top">
            <button type="button" data-sheet="prevSong" data-tooltip="${t("Sheet.PrevSong")}"><i class="fa-solid fa-chevron-left"></i></button>
            <select data-sheet="song" aria-label="${t("Sheet.Song")}"></select>
            <button type="button" data-sheet="nextSong" data-tooltip="${t("Sheet.NextSong")}"><i class="fa-solid fa-chevron-right"></i></button>
            <span class="pp-difficulty"></span>
            ${game.user.isGM ? `<button type="button" data-sheet="visible" data-tooltip="${t("Visible.Title")}"><i class="fa-solid fa-eye"></i></button>` : ""}
            ${(game.user.isGM || setting("playersCanAdd") === true) ? `<button type="button" data-sheet="add" data-tooltip="${t("Sheet.Add")}"><i class="fa-solid fa-plus"></i></button>` : ""}
            <button type="button" data-sheet="delete" data-tooltip="${t("Sheet.Delete")}"><i class="fa-solid fa-trash"></i></button>
          </div>
          <div class="pp-paper"><div class="pp-title"></div><div class="pp-line"></div></div>
          <div class="pp-sheet-bottom">
            <button type="button" data-sheet="prev"><i class="fa-solid fa-backward-step"></i></button>
            <span class="pp-counter"></span>
            <button type="button" data-sheet="next"><i class="fa-solid fa-forward-step"></i></button>
            <button type="button" data-sheet="restart"><i class="fa-solid fa-rotate-left"></i> ${t("Sheet.Restart")}</button>
            ${game.user.isGM ? `<button type="button" data-sheet="leave" data-tooltip="${t("Leave.Hint")}"><i class="fa-solid fa-person-walking-arrow-right"></i> ${t("Leave.Button")}</button>` : ""}
            ${(game.user.isGM || setting("playersCanRecord") !== false) ? `<button type="button" data-sheet="record" data-tooltip="${t("Record.Hint")}"><i class="fa-solid fa-circle"></i> ${t("Record.Start")}</button>` : ""}
            ${(setting("autoplay") || game.user.isGM) ? `<span class="pp-auto">
              <button type="button" data-sheet="auto"><i class="fa-solid fa-play"></i> ${t("Auto.Play")}</button>
              <label data-tooltip="${t("Auto.Speed")}"><i class="fa-solid fa-gauge-high"></i>
                <input type="range" data-sheet="speed" min="1" max="8" step="0.5" value="${localRead(`${MODULE_ID}.autoSpeed`, 3)}"></label>
            </span>` : ""}
            <label class="pp-follow"><input type="checkbox" data-sheet="follow" checked> ${t("Sheet.Follow")}</label>
          </div>
        </div>
        <div class="pp-case">
          <div class="pp-keyboard labels-char" style="--white-count: ${KEYS.white.length}">
            ${KEYS.white.map(k => key(k, "white")).join("")}
            ${KEYS.black.map(k => key(k, "black")).join("")}
          </div>
        </div>
      </div>`;
  }

  _replaceHTML(html, content) {
    content.innerHTML = html;
    this.#bind(content);
  }

  /** Focus after the window is in the DOM, so the keyboard works right away. */
  _onRender(context, options) {
    super._onRender?.(context, options);
    const focus = () => this.element?.querySelector(".pp-body")?.focus({ preventScroll: true });
    focus();
    requestAnimationFrame(focus);
    setTimeout(focus, 50);
  }

  async _preClose(options) {
    if (this.#onPointerUp) window.removeEventListener("pointerup", this.#onPointerUp);
    if (this.#onHidden) document.removeEventListener("visibilitychange", this.#onHidden);
    this.stopAuto();
    if (this.#rec) this.#stopRecording();
    if (this.#midiOn) { this.#midiOn = false; this.#midiInputs(false); }
    this.#releaseAll?.();
    return super._preClose?.(options);
  }

  #bind(root) {
    const body = root.querySelector(".pp-body");
    const keyboard = root.querySelector(".pp-keyboard");
    const pedalBadge = root.querySelector(".pp-pedal");
    this.#keyboard = keyboard;
    const focus = () => body.focus({ preventScroll: true });
    const isForm = (el) => !!el?.closest?.("select, input, textarea");
    body.addEventListener("focus", () => body.classList.remove("unfocused"));
    root.addEventListener("pointerup", (ev) => { if (!isForm(ev.target)) setTimeout(focus, 0); });

    const keyEl = (midi) => keyboard.querySelector(`.pp-key[data-midi="${midi}"]`);
    const press = (midi, velocity = DYNAMICS[this.dynamic].v) => {
      if (this.#down.has(midi)) return;
      this.#down.add(midi);
      keyEl(midi)?.classList.add("down");
      this.playAndBroadcast(midi, velocity);
      if (this.#rec) this.#rec.events.push({ t: performance.now() - this.#rec.start, midi });
      this.#sheetHit(midi);
    };
    const release = (midi) => {
      if (!this.#down.delete(midi)) return;
      keyEl(midi)?.classList.remove("down");
      if (this.pedal || this.sustain) return;
      audio.release(`${game.user.id}:${midi}`);
      game.socket.emit(SOCKET, { type: "release", midi, user: game.user.id });
    };
    this.#press = press;
    this.#release = release;
    const releaseUnheld = () => keyboard.querySelectorAll(".pp-key:not(.down)").forEach(k => {
      const m = Number(k.dataset.midi);
      audio.release(`${game.user.id}:${m}`);
      game.socket.emit(SOCKET, { type: "release", midi: m, user: game.user.id });
    });

    // Mouse: press and slide for glissando
    let mouseDown = false;
    keyboard.addEventListener("pointerdown", ev => {
      const k = ev.target.closest(".pp-key");
      if (!k) return;
      ev.preventDefault();
      focus();
      mouseDown = true;
      press(Number(k.dataset.midi));
    });
    keyboard.addEventListener("pointerover", ev => {
      if (!mouseDown) return;
      const k = ev.target.closest(".pp-key");
      if (k) press(Number(k.dataset.midi));
    });
    keyboard.addEventListener("pointerout", ev => {
      if (!mouseDown) return;
      const k = ev.target.closest(".pp-key");
      if (k) release(Number(k.dataset.midi));
    });
    if (this.#onPointerUp) window.removeEventListener("pointerup", this.#onPointerUp);
    this.#onPointerUp = () => { mouseDown = false; [...this.#down].forEach(release); };
    window.addEventListener("pointerup", this.#onPointerUp);

    // Toolbar
    const labelBtn = root.querySelector('[data-action-pp="label"]');
    const sustainBtn = root.querySelector('[data-action-pp="sustain"]');
    const showLabel = () => {
      LABELS.forEach(l => keyboard.classList.remove(`labels-${l}`));
      keyboard.classList.add(`labels-${LABELS[this.label]}`);
      labelBtn.textContent = `${t("Labels.Title")}: ${t(`Labels.${LABELS[this.label]}`)}`;
    };
    const showSustain = () => { sustainBtn.textContent = `${t("Sustain")}: ${t(this.sustain ? "On" : "Off")}`; };
    showLabel(); showSustain();
    root.querySelector('[data-action-pp="help"]').addEventListener("click", () => showHelp());
    labelBtn.addEventListener("click", () => { this.label = (this.label + 1) % LABELS.length; showLabel(); focus(); });
    sustainBtn.addEventListener("click", () => {
      this.sustain = !this.sustain;
      showSustain();
      if (!this.sustain) releaseUnheld();
      focus();
    });

    // Computer keyboard (physical key positions; Ctrl/Alt/Meta pass through to the browser)
    body.addEventListener("keydown", ev => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || isForm(ev.target)) return;
      ev.stopPropagation();
      if (ev.code === "ArrowLeft" || ev.code === "ArrowRight") {
        ev.preventDefault();
        if (!ev.repeat && this.sheetOpen) this.flipSong(ev.code === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (ev.code === "Space") {
        ev.preventDefault();
        if (ev.repeat) return;
        this.pedal = true;
        pedalBadge.classList.add("on");
        return;
      }
      if (ev.code === "ArrowUp" || ev.code === "ArrowDown") {
        ev.preventDefault();
        if (!ev.repeat) this.setOctave(this.octave + (ev.code === "ArrowUp" ? 1 : -1));
        return;
      }
      const base = CODE_MIDI.get(`${ev.shiftKey ? 1 : 0}:${ev.code}`);
      if (base === undefined) return;
      const midi = Math.max(21, Math.min(108, base + 12 * this.octave));
      ev.preventDefault();
      if (ev.repeat || this.#codes.has(ev.code)) return;
      this.#codes.set(ev.code, midi);
      press(midi);
    });
    body.addEventListener("keyup", ev => {
      if (isForm(ev.target)) return;
      ev.stopPropagation();
      if (ev.code === "Space") {
        this.pedal = false;
        pedalBadge.classList.remove("on");
        releaseUnheld();
        return;
      }
      const midi = this.#codes.get(ev.code);
      if (midi === undefined) return;
      this.#codes.delete(ev.code);
      if (![...this.#codes.values()].includes(midi)) release(midi);
    });

    this.#bindSheet(root, focus);

    // "Advanced" row: sustain, dynamics, octave, MIDI, pedal (open state remembered in this browser)
    const adv = root.querySelector(".pp-advanced"), advBtn = root.querySelector('[data-action-pp="advanced"]');
    const showAdv = (open) => { adv.hidden = !open; advBtn.classList.toggle("on", open); };
    showAdv(!!localRead(`${MODULE_ID}.advanced`, false));
    advBtn.addEventListener("click", () => { const open = adv.hidden; showAdv(open); localWrite(`${MODULE_ID}.advanced`, open); focus(); });

    // Dynamics (loudness) for the computer keyboard and mouse
    const dynBtn = root.querySelector('[data-action-pp="dynamic"]');
    const showDyn = () => { dynBtn.textContent = `${t("Dynamic.Title")}: ${DYNAMICS[this.dynamic].label}`; };
    showDyn();
    dynBtn.addEventListener("click", (ev) => { this.dynamic = (this.dynamic + (ev.shiftKey ? DYNAMICS.length - 1 : 1)) % DYNAMICS.length; localWrite(`${MODULE_ID}.dynamic`, this.dynamic); showDyn(); focus(); });
    this._showOctave = () => {
      const o = root.querySelector(".pp-octave");
      o.textContent = `${t("Octave.Title")}: ${this.octave > 0 ? "+" : ""}${this.octave}`;
      o.classList.toggle("on", this.octave !== 0);
    };
    this._showOctave();
    // MIDI keyboard
    const midiBtn = root.querySelector('[data-action-pp="midi"]');
    midiBtn.classList.toggle("on", this.#midiOn);
    midiBtn.addEventListener("click", async () => { await this.toggleMidi(); midiBtn.classList.toggle("on", this.#midiOn); focus(); });

    const releaseAll = () => {
      this.pedal = false;
      pedalBadge.classList.remove("on");
      this.#codes.clear();
      [...this.#down].forEach(release);
    };
    this.#releaseAll = releaseAll;
    body.addEventListener("blur", () => {
      releaseAll();
      if (!root.contains(document.activeElement)) body.classList.add("unfocused");
    });
    if (this.#onHidden) document.removeEventListener("visibilitychange", this.#onHidden);
    this.#onHidden = () => { if (document.hidden) releaseAll(); };
    document.addEventListener("visibilitychange", this.#onHidden);
  }

  /* ---------------- Sheet music ---------------- */

  #bindSheet(root, focus) {
    const panel = root.querySelector(".pp-sheet");
    const select = panel.querySelector('[data-sheet="song"]');
    this.#sheet = panel;
    panel.hidden = !this.sheetOpen;
    const sheetBtn = root.querySelector('[data-action-pp="sheet"]');
    const showSheetBtn = () => { sheetBtn.textContent = `${t("Sheet.Title")}: ${t(this.sheetOpen ? "On" : "Off")}`; };
    showSheetBtn();
    sheetBtn.addEventListener("click", () => {
      this.sheetOpen = !this.sheetOpen;
      panel.hidden = !this.sheetOpen;
      showSheetBtn();
      this.#drawTargets();
      focus();
    });
    const fill = () => {
      const list = allSongs();
      if (this.songId !== BLANK_ID && !list.some(s => s.id === this.songId)) this.songId = (list.find(s => s.id === "turkish-march") ?? list[0])?.id;
      const groups = { builtin: t("Sheet.Group.builtin"), world: t("Sheet.Group.world"), mine: t("Sheet.Group.mine") };
      select.innerHTML = `<option value="${BLANK_ID}" ${this.songId === BLANK_ID ? "selected" : ""}>📄 ${esc(t("Sheet.Blank"))}</option>` + Object.entries(groups).map(([k, label]) => {
        const items = list.filter(s => s.source === k);
        return items.length ? `<optgroup label="${esc(label)}">${items.map(s =>
          `<option value="${esc(s.id)}" ${s.id === this.songId ? "selected" : ""}>${s.hidden ? "🚫 " : ""}${esc(s.name)}${s.hidden ? ` (${esc(t("Visible.HiddenTag"))})` : ""}</option>`).join("")}</optgroup>` : "";
      }).join("");
    };
    this.#fillList = fill;
    fill();
    select.addEventListener("change", () => { this.stopAuto(); this.songId = select.value; localWrite(LAST_SONG, this.songId); this.#loadSong(); (setting("pageSoundOn") !== false && audio.pageTurn(registry.pageSound || setting("pageSound") || registry.localPageSound || null)); select.blur(); focus(); });
    panel.querySelector('[data-sheet="prevSong"]').addEventListener("click", () => { this.flipSong(-1); focus(); });
    panel.querySelector('[data-sheet="nextSong"]').addEventListener("click", () => { this.flipSong(1); focus(); });
    panel.querySelector('[data-sheet="prev"]').addEventListener("click", () => { this.#goTo(this.#prevNote(this.step)); focus(); });
    panel.querySelector('[data-sheet="next"]').addEventListener("click", () => { this.#goTo(this.#nextNote(this.step)); focus(); });
    panel.querySelector('[data-sheet="restart"]').addEventListener("click", () => { this.#goTo(this.#nextNote(-1)); focus(); });
    panel.querySelector('[data-sheet="leave"]')?.addEventListener("click", () => this.#leaveToPiano());
    const recBtn = panel.querySelector('[data-sheet="record"]');
    this._recBtn = recBtn;
    recBtn?.addEventListener("click", () => { this.#rec ? this.#stopRecording() : this.#startRecording(); focus(); });
    const autoBtn = panel.querySelector('[data-sheet="auto"]');
    const speed = panel.querySelector('[data-sheet="speed"]');
    this._autoBtn = autoBtn;
    autoBtn?.addEventListener("click", () => { this.#auto ? this.stopAuto() : this.#startAuto(() => Number(speed?.value) || 3); focus(); });
    speed?.addEventListener("change", () => { localWrite(`${MODULE_ID}.autoSpeed`, Number(speed.value)); focus(); });
    const follow = panel.querySelector('[data-sheet="follow"]');
    follow.checked = this.follow;
    follow.addEventListener("change", () => { this.follow = follow.checked; focus(); });
    panel.querySelector('[data-sheet="add"]')?.addEventListener("click", () => this.#addSong());
    panel.querySelector('[data-sheet="visible"]')?.addEventListener("click", () => chooseVisibleSongs());
    panel.querySelector('[data-sheet="delete"]').addEventListener("click", () => this.#deleteSong());
    panel.querySelector(".pp-line").addEventListener("click", (ev) => {
      const i = Number(ev.target.closest("[data-i]")?.dataset.i);
      if (Number.isFinite(i)) { this.#goTo(i); focus(); }
    });
    this.#loadSong();
  }

  /* ---------------- GM: leave the song to this piano ---------------- */

  /** The piano tile this window was opened from (null when opened with /piano or the shortcut) */
  #tileDoc() {
    const uuid = this.source?.tile;
    const d = uuid ? fromUuidSync(uuid) : null;
    if (d) return d;
    // opened without a tile: use the selected piano tile, else the only piano on this scene
    const pianos = (canvas?.scene?.tiles?.contents ?? []).filter(x => x.flags?.[MODULE_ID]?.piano);
    return canvas?.tiles?.controlled?.find(x => x.document.flags?.[MODULE_ID]?.piano)?.document ?? (pianos.length === 1 ? pianos[0] : null);
  }

  async #leaveToPiano() {
    const doc = this.#tileDoc();
    if (!doc) return ui.notifications.warn(t("Leave.NoPiano"));
    const f = doc.flags?.[MODULE_ID] ?? {};
    const songs = allSongs({ includeHidden: true }).filter(s => s.source !== "mine");
    const pick = this.songId !== BLANK_ID && songs.some(s => s.id === this.songId) ? this.songId : (f.selfPlay ?? songs[0]?.id);
    const playing = !!f.selfPlay, paused = !!f.selfPaused;
    const r = await foundry.applications.api.DialogV2.wait({
      window: { title: t("Leave.Title"), icon: "fa-solid fa-person-walking-arrow-right" },
      position: { width: 440 },
      content: `<p class="hint">${playing ? t(paused ? "Leave.PausedNow" : "Leave.Playing", { name: esc(songs.find(s => s.id === f.selfPlay)?.name ?? "?") }) : t("Leave.Intro")}</p>
        <div class="form-group"><label>${t("Sheet.Song")}</label><select name="song">
          ${songs.map(s => `<option value="${esc(s.id)}" ${s.id === pick ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
        <div class="form-group"><label>${t("Config.SelfVolume")}</label>
          <range-picker name="vol" value="${f.selfVolume ?? 1}" min="0.1" max="2" step="0.1"></range-picker></div>
        <div class="form-group"><label>${t("Config.SelfSpeed")}</label>
          <range-picker name="speed" value="${f.selfSpeed ?? 1}" min="0.25" max="3" step="0.05"></range-picker></div>
        <div class="form-group"><label><input type="checkbox" name="loop" ${f.selfLoop !== false ? "checked" : ""}> ${t("Config.SelfLoop")}</label></div>
        ${playing ? "" : `<div class="form-group"><label><input type="checkbox" name="ready"> ${t("Leave.Ready")}</label></div>`}`,
      buttons: [
        { action: "play", label: t(playing ? "Leave.Update" : "Leave.Start"), icon: playing ? "fa-solid fa-check" : "fa-solid fa-play", default: true,
          callback: (_e, b) => ({ act: "play", song: b.form.elements.song.value, vol: Number(b.form.elements.vol.value) || 1,
            speed: Number(b.form.elements.speed.value) || 1, loop: b.form.elements.loop.checked, ready: !!b.form.elements.ready?.checked }) },
        ...(playing ? [
          { action: "pause", label: t(paused ? "Leave.Resume" : "Leave.Pause"), icon: paused ? "fa-solid fa-play" : "fa-solid fa-pause", callback: () => ({ act: "pause" }) },
          { action: "rewind", label: t("Leave.Rewind"), icon: "fa-solid fa-backward-fast", callback: () => ({ act: "rewind" }) },
          { action: "stop", label: t("Leave.Stop"), icon: "fa-solid fa-stop", callback: () => ({ act: "stop" }) }
        ] : []),
        { action: "cancel", label: t("Leave.Cancel"), icon: "fa-solid fa-xmark", callback: () => null }
      ],
      rejectClose: false
    }).catch(() => null);
    if (!r) return;
    if (r.act === "stop") { await doc.update({ [`flags.${MODULE_ID}.selfPlay`]: null, [`flags.${MODULE_ID}.selfPaused`]: false }); return ui.notifications.info(t("Leave.Stopped")); }
    if (r.act === "pause") { await doc.update({ [`flags.${MODULE_ID}.selfPaused`]: !paused }); return ui.notifications.info(t(paused ? "Leave.Resumed" : "Leave.PausedMsg")); }
    if (r.act === "rewind") { await doc.update({ [`flags.${MODULE_ID}.selfRestart`]: Date.now() }); return ui.notifications.info(t("Leave.Rewound")); }
    const upd = { [`flags.${MODULE_ID}.selfPlay`]: r.song, [`flags.${MODULE_ID}.selfVolume`]: r.vol,
      [`flags.${MODULE_ID}.selfSpeed`]: r.speed, [`flags.${MODULE_ID}.selfLoop`]: r.loop };
    if (!playing) upd[`flags.${MODULE_ID}.selfPaused`] = r.ready;     // "ready": waits paused for the GM's start
    else if (f.selfPlay !== r.song) upd[`flags.${MODULE_ID}.selfRestart`] = Date.now();
    await doc.update(upd);
    ui.notifications.info(t(!playing && r.ready ? "Leave.ReadyMsg" : "Leave.Started"));
  }

  /* ---------------- Record & play back ---------------- */

  #startRecording() {
    this.stopAuto();
    this.#rec = { start: performance.now(), events: [] };
    const b = this._recBtn;
    if (b) { b.classList.add("recording"); b.innerHTML = `<i class="fa-solid fa-stop"></i> ${t("Record.Stop")}`; }
    ui.notifications.info(t("Record.Started"));
  }

  async #stopRecording() {
    const rec = this.#rec;
    this.#rec = null;
    const b = this._recBtn;
    if (b) { b.classList.remove("recording"); b.innerHTML = `<i class="fa-solid fa-circle"></i> ${t("Record.Start")}`; }
    if (!rec?.events.length) return ui.notifications.warn(t("Record.Empty"));
    const conv = recordingToSheet(rec.events);
    const gm = game.user.isGM;
    const r = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("Record.SaveTitle"), icon: "fa-solid fa-microphone" },
      position: { width: 420 },
      content: `<p>${t("Record.Summary", { n: conv.steps, s: Math.round(rec.events.at(-1).t / 1000) })}</p>
        <div class="form-group"><label>${t("Sheet.Name")}</label>
          <input type="text" name="name" maxlength="80" value="${esc(t("Record.DefaultName", { name: game.user.name }))}"></div>
        ${gm ? `<div class="form-group"><label><input type="checkbox" name="world" checked> ${t("Sheet.ShareWorld")}</label></div>` : ""}
        <p class="hint">${t("Record.SaveHint")}</p>`,
      ok: { label: t("Record.Save"), icon: "fa-solid fa-floppy-disk", callback: (_e, b2) => ({ name: b2.form.elements.name.value.trim(), world: !!b2.form.elements.world?.checked }) },
      rejectClose: false
    }).catch(() => null);
    if (!r) return;
    const song = { id: foundry.utils.randomID(), name: r.name || t("Record.DefaultName", { name: game.user.name }), difficulty: "medium",
      sheet: conv.text, beats: conv.beats, recordedBy: game.user.name };
    if (r.world && gm) await game.settings.set(MODULE_ID, "songs", [...(setting("songs") ?? []), song]);
    else localWrite(MY_SONGS, [...localRead(MY_SONGS, []), song]);
    this.songId = song.id;
    localWrite(LAST_SONG, song.id);
    this.refreshSongs();
    ui.notifications.info(t("Record.Saved"));
  }

  /* ---------------- Autoplay ---------------- */

  /** Plays the sheet from the current step; speed() = steps per second. Everyone nearby hears it like normal play. */
  #startAuto(speed) {
    if (!this.#steps.some(a => a.type === "note")) return;
    if (this.step >= this.#steps.length) this.#goTo(this.#nextNote(-1));
    const btn = this._autoBtn;
    if (btn) btn.innerHTML = `<i class="fa-solid fa-stop"></i> ${t("Auto.Stop")}`;
    const tick = () => {
      const a = this.#steps[this.step];
      if (!a) return this.stopAuto();
      const unit = 1000 / Math.max(0.5, speed());           // one "space" (≈ an eighth note)
      // MIDI imports carry the real rhythm (beats); hand-written sheets use the spacing (gap)
      const beats = this.#beats;
      const idx = this.#steps.slice(0, this.step).filter(x => x.type === "note").length;
      const wait = beats ? Math.max(0.05, beats[idx] ?? 1) * 2 * unit : (a.gap ?? 1) * unit;
      for (const m of a.midis) this.#press?.(m);
      const held = a.midis.slice();
      setTimeout(() => held.forEach(m => this.#release?.(m)), Math.max(60, Math.min(wait * 0.85, 900)));
      this.#goTo(this.#nextNote(this.step));
      if (!this.#steps[this.step]) { this.#auto = setTimeout(() => this.stopAuto(), wait); return; }
      this.#auto = setTimeout(tick, wait);
    };
    this.#auto = setTimeout(tick, 0);
  }

  stopAuto() {
    if (this.#auto) clearTimeout(this.#auto);
    this.#auto = null;
    const btn = this._autoBtn;
    if (btn?.isConnected) btn.innerHTML = `<i class="fa-solid fa-play"></i> ${t("Auto.Play")}`;
  }

  /** Previous / next sheet (buttons, arrow keys) with a page-turn sound */
  flipSong(dir) {
    const list = sheetChoices();
    if (list.length < 2) return;
    const i = list.findIndex(s => s.id === this.songId);
    const next = list[(i + dir + list.length) % list.length];
    this.stopAuto();
    this.songId = next.id;
    localWrite(LAST_SONG, this.songId);
    this.#fillList?.();
    this.#loadSong();
    (setting("pageSoundOn") !== false && audio.pageTurn(registry.pageSound || setting("pageSound") || registry.localPageSound || null));
  }

  /** Called when the world song list changes */
  refreshSongs() { this.#fillList?.(); this.#loadSong(); }

  #current() { return sheetChoices().find(s => s.id === this.songId) ?? null; }

  #loadSong() {
    const s = this.#current();
    this.#steps = parseSheet(s?.sheet);
    const n = this.#steps.filter(x => x.type === "note").length;
    this.#beats = Array.isArray(s?.beats) && s.beats.length === n ? s.beats : null;
    const p = this.#sheet;
    if (!p) return;
    p.querySelector(".pp-title").textContent = s?.name ?? t("Sheet.None");
    p.querySelector(".pp-difficulty").textContent = difficultyLabel(s?.difficulty);
    p.querySelector('[data-sheet="delete"]').hidden = !(s && (s.source === "mine" || (s.source === "world" && game.user.isGM)));
    p.querySelector(".pp-line").innerHTML = s?.id === BLANK_ID ? `<span class="pp-blank-hint">${esc(t("Sheet.BlankHint"))}</span>` : this.#steps.map((a, i) => a.type === "bar"
      ? `<span class="pp-bar">|</span>`
      : `<span class="pp-step${a.gap === 0.5 ? " tight" : ""}" data-i="${i}">${paintChars(a.text)}</span>`).join("");
    this.#goTo(this.#nextNote(-1));
  }

  #nextNote(i) { for (let k = i + 1; k < this.#steps.length; k++) if (this.#steps[k].type === "note") return k; return this.#steps.length; }
  #prevNote(i) { for (let k = i - 1; k >= 0; k--) if (this.#steps[k].type === "note") return k; return this.#nextNote(-1); }

  #goTo(i) {
    this.step = i;
    this.#hit.clear();
    const p = this.#sheet;
    if (!p) return;
    const total = this.#steps.filter(a => a.type === "note").length;
    const n = this.#steps.slice(0, i).filter(a => a.type === "note").length;
    p.querySelectorAll(".pp-step").forEach(el => {
      const k = Number(el.dataset.i);
      el.classList.toggle("done", k < i);
      el.classList.toggle("current", k === i);
    });
    p.querySelector(".pp-counter").textContent = !total ? t("Sheet.FreePlay") : i >= this.#steps.length
      ? t("Sheet.Finished", { total }) : t("Sheet.Step", { n: n + 1, total });
    p.classList.toggle("blank", !total);
    p.querySelector(".pp-step.current")?.scrollIntoView({ block: "nearest", inline: "center" });
    this.#drawTargets();
  }

  #drawTargets() {
    const k = this.#keyboard;
    if (!k) return;
    k.querySelectorAll(".pp-key.target").forEach(e => e.classList.remove("target"));
    if (!this.sheetOpen) return;
    for (const m of this.#steps[this.step]?.midis ?? []) k.querySelector(`.pp-key[data-midi="${m}"]`)?.classList.add("target");
  }

  #sheetHit(midi) {
    if (this.#auto || !this.sheetOpen || !this.follow) return;
    const a = this.#steps[this.step];
    if (!a?.midis?.includes(midi)) return;
    this.#hit.add(midi);
    if (a.midis.every(m => this.#hit.has(m))) this.#goTo(this.#nextNote(this.step));
  }

  async #addSong() {
    const gm = game.user.isGM;
    let lastBeats = null;
    const result = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("Sheet.AddTitle") },
      position: { width: 540 },
      content: `<div class="pp-add">
        <div class="form-group"><label>${t("Sheet.Name")}</label><input name="name" type="text" maxlength="80" required></div>
        <div class="form-group"><label>${t("Sheet.DifficultyLabel")}</label><select name="difficulty">
          <option value="easy">${t("Sheet.Difficulty.easy")}</option><option value="medium" selected>${t("Sheet.Difficulty.medium")}</option><option value="hard">${t("Sheet.Difficulty.hard")}</option></select></div>
        <div class="form-group stacked"><label>${t("Sheet.Notes")} <small>${t("Sheet.NotesHint")}</small></label>
          <textarea name="sheet" rows="8" placeholder="t t o o p p o | i i u u y y t"></textarea></div>
        <div class="form-group"><label>${t("Sheet.FromMidi")}</label><input type="file" name="midi" accept=".mid,.midi,audio/midi">
          <label style="flex:0 0 auto"><input type="checkbox" name="melody"> ${t("Sheet.MelodyOnly")}</label></div>
        <p class="hint">${t("Sheet.MidiHint")}</p>
        ${gm ? `<div class="form-group"><label><input type="checkbox" name="world" checked> ${t("Sheet.ShareWorld")}</label></div>` : ""}
      </div>`,
      ok: { label: t("Sheet.AddButton"), icon: "fa-solid fa-plus", callback: (_e, b) => {
        const f = b.form.elements;
        return { name: f.name.value.trim(), difficulty: f.difficulty.value, sheet: f.sheet.value.trim(), world: !!f.world?.checked, beats: lastBeats };
      } },
      rejectClose: false,
      render: (_ev, dlg) => {
        const f = dlg.element.querySelector("form") ?? dlg.element;
        const file = f.querySelector('input[name="midi"]'), melody = f.querySelector('input[name="melody"]');
        const convert = async () => {
          const d = file.files?.[0];
          if (!d) return;
          try {
            const r = midiToSheet(await d.arrayBuffer(), { melody: melody.checked });
            f.querySelector('textarea[name="sheet"]').value = r.text;
            lastBeats = r.beats;
            const name = f.querySelector('input[name="name"]');
            if (!name.value) name.value = d.name.replace(/\.midi?$/i, "");
            ui.notifications.info(t("Sheet.MidiDone", { steps: r.steps, shift: r.shift ? ` (${r.shift > 0 ? "+" : ""}${r.shift / 12} oct)` : "" }));
          } catch (err) { ui.notifications.error(t("Sheet.MidiError", { error: err.message })); }
        };
        file?.addEventListener("change", convert);
        melody?.addEventListener("change", convert);
      }
    }).catch(() => null);
    if (!result?.name || !result.sheet) return;
    if (!parseSheet(result.sheet).some(a => a.type === "note")) return ui.notifications.warn(t("Sheet.NoNotes"));
    const song = { id: foundry.utils.randomID(), name: result.name, difficulty: result.difficulty, sheet: result.sheet };
    // keep the MIDI rhythm only if the notes were not edited into a different number of steps
    if (result.beats && result.beats.length === parseSheet(result.sheet).filter(x => x.type === "note").length) song.beats = result.beats;
    if (result.world && gm) await game.settings.set(MODULE_ID, "songs", [...(setting("songs") ?? []), song]);
    else localWrite(MY_SONGS, [...localRead(MY_SONGS, []), song]);
    this.songId = song.id;
    localWrite(LAST_SONG, song.id);
    this.refreshSongs();
  }

  async #deleteSong() {
    const s = this.#current();
    if (!s) return;
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("Sheet.DeleteTitle") },
      content: `<p>${t("Sheet.DeleteConfirm", { name: esc(s.name) })}</p>`, rejectClose: false }).catch(() => false);
    if (!ok) return;
    if (s.source === "mine") localWrite(MY_SONGS, localRead(MY_SONGS, []).filter(x => x.id !== s.id));
    else if (s.source === "world" && game.user.isGM) await game.settings.set(MODULE_ID, "songs", (setting("songs") ?? []).filter(x => x.id !== s.id));
    this.songId = null;
    this.refreshSongs();
  }

  setOctave(n) {
    this.octave = Math.max(-2, Math.min(2, n));
    this.#releaseAll?.();
    this._showOctave?.();
  }

  /** Connect / disconnect a MIDI keyboard (Web MIDI; the browser asks for permission the first time) */
  async toggleMidi() {
    if (this.#midiOn) { this.#midiOn = false; this.#midiInputs(false); return ui.notifications.info(t("Midi.Off")); }
    if (!navigator.requestMIDIAccess) return ui.notifications.warn(t("Midi.Unsupported"));
    try { this.#midiAccess ??= await navigator.requestMIDIAccess(); }
    catch (_e) { return ui.notifications.warn(t("Midi.Denied")); }
    this.#midiOn = true;
    this.#midiInputs(true);
    this.#midiAccess.onstatechange = () => { if (this.#midiOn) this.#midiInputs(true); };
    const n = [...this.#midiAccess.inputs.values()].length;
    ui.notifications.info(n ? t("Midi.On", { n }) : t("Midi.NoDevice"));
  }

  #midiInputs(on) {
    for (const input of this.#midiAccess?.inputs.values() ?? []) input.onmidimessage = on ? (e) => this.#onMidi(e) : null;
  }

  #onMidi(e) {
    const [st, d1, d2] = e.data;
    const type = st & 0xf0;
    if (type === 0x90 && d2 > 0) this.#press?.(d1, 0.25 + 0.85 * (d2 / 127));
    else if (type === 0x80 || (type === 0x90 && d2 === 0)) this.#release?.(d1);
    else if (type === 0xb0 && d1 === 64) {          // sustain pedal
      const pedal = this.element?.querySelector(".pp-pedal");
      this.pedal = d2 >= 64;
      pedal?.classList.toggle("on", this.pedal);
      if (!this.pedal) this.element?.querySelectorAll(".pp-key:not(.down)").forEach(k => {
        const m = Number(k.dataset.midi);
        audio.release(`${game.user.id}:${m}`);
        game.socket.emit(SOCKET, { type: "release", midi: m, user: game.user.id });
      });
    }
  }

  playAndBroadcast(midi, velocity = 0.75) {
    Hooks.callAll("playablePiano.notePlayed", { midi, user: game.user.id });
    const token = myToken();
    const src = this.source ?? { scene: canvas?.scene?.id ?? null, x: token?.center?.x ?? null, y: token?.center?.y ?? null };
    const vol = src.vol ?? 1;           // per-piano volume
    audio.play(midi, { velocity: velocity * vol, key: `${game.user.id}:${midi}` });
    game.socket.emit(SOCKET, { type: "note", midi, user: game.user.id, scene: src.scene, x: src.x, y: src.y, vel: velocity, vol, range: src.range ?? null });
  }
}
