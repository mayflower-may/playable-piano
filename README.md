# Playable Piano

A shared, playable piano for Foundry VTT (v13–v14, system independent).

- **Place a piano:** Tiles toolbar → **Pianos** (music icon). Pick one of 11 top-down pianos and click on the map.
- **Play:** players click the piano when their token is close (or type `/piano`, or press Ctrl+Shift+P).
  White keys `1234567890qwerty…`, black keys are the same key with Shift, Space is the sustain pedal.
  Keys are read by physical position, so any keyboard layout works.
- **Everyone nearby hears it**, fading with distance from the piano.
- **Sheet music guide:** pick a song and follow the highlighted keys (virtualpiano.net notation).
  Add your own sheets, or import a MIDI file (e.g. MuseScore → Export → MIDI).
- Real piano samples, with a synthesized fallback.

## Local extras (not distributed)
Put files in `modules/playable-piano/local/` to add things only on your own server:
- `local/songs.json`: an array of songs `[{ "id", "name", "difficulty": "easy|medium|hard", "sheet", "beats"? }]` (a song with the same id as a built-in one replaces it)
- `local/page-turn.ogg` (or `.opus`/`.mp3`): your own page-turn sound

This folder is not part of the release. Updating the module from the package list may remove it, so keep a copy.

## API
```js
game.modules.get("playable-piano").api.open();         // open the piano
game.modules.get("playable-piano").api.openGallery();  // GM: piano gallery
Hooks.on("playablePiano.notePlayed", ({ midi, user }) => { /* … */ });
```

## Credits
- Piano samples: **VSCO-2 Community Edition** by Versilian Studios (CC0), via
  [tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments) by N. Brosowsky.
- Built-in songs are public domain. Für Elise (WoO 59) and Rondo alla Turca (K. 331) are converted from public-domain MIDI files of the [Mutopia Project](https://www.mutopiaproject.org/).
- Piano tile art: made for this module, released under the module license.
- Sheet parchment texture: Foundry VTT's own core `ui/parchment.jpg` (not bundled with this module).
