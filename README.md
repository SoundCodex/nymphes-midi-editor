# Nymphes MIDI Editor

![Nymphes MIDI Editor Front Panel](./docs/Nymphes-Web-MIDI-Editor-Front-Panel.jpg)

A browser-based bidirectional Web MIDI patch editor, modulation matrix controller, and piano roll sequencer for the **Dreadbox Nymphes** 6-voice analog synthesizer.

> **Live app:** `https://soundcodex.github.io/nymphes-midi-editor/`

## Features

- **Front Panel:** full visual control over oscillator, filter, filter/amp envelopes, LFO 1, LFO 2, and digital reverb, synced with hardware MIDI CC changes.
- **Mod Matrix:** edit modulation depths for LFO 2, Mod Wheel, Velocity, and Aftertouch.
- **Hardware & Local Patches:** send Bank Select / Program Change (A1–G7), store patches locally in the browser, and back up or share banks via JSON export/import.
- **16-Step Sequencer:** built-in piano roll with pitch bend, mod wheel, sustain, scale randomization, and panic controls.
- **SysEx Sync & MIDI Log:** live MIDI traffic monitor and SysEx preset decoding for Nymphes firmware v2+.
- **Themes:** Nymphes Blue (default) and Dark Studio.

## Browser Requirements

This editor uses the **Web MIDI API**, supported in **Google Chrome**, **Microsoft Edge**, and other Chromium-based browsers over HTTPS (or `localhost`). Connect your Dreadbox Nymphes via USB and allow MIDI / SysEx permission when prompted.

## Privacy

Everything runs locally in your browser. Patches, sequences, MIDI preferences, and theme settings are stored only in `localStorage` with no backend server, accounts, or external font requests.

## Local Development

```bash
npm install
npm run dev
```

To build for production:

```bash
npm run build
```

## Disclaimer

This is an unofficial community project and is not affiliated with or endorsed by **Dreadbox**.

## License

Licensed under the **GNU General Public License v3.0 (GPL-3.0)**. See the `LICENSE` file for details.
