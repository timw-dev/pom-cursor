# Pom Cursor

A lightweight desktop cursor companion featuring a Black & Tan Pomeranian that trots, chases toys, plays tricks, and reacts to your mouse across your desktop.

## Features

- **Two Visual Styles:** Switch between **2D Pup** (hand-illustrated sprite animations) and **3D Pup** (cel-shaded character with smooth turning and articulated motion), or return to your **Standard** cursor anytime.
- **Four Pointer Modes:**
  - **Bone** & **Ball** — toss and tease your pup with customizable toy colors and sizes (on Windows, your native system arrow seamlessly transforms into the selected toy without double-cursor overlap).
  - **Pup as Cursor** — let the Pomeranian sit directly at your pointer.
  - **System Arrow** — keep your standard OS arrow while the pup follows along.
- **16 Playful Actions & Tricks:** Sit, walk, run, spin, barrel roll, left/right/both paws, bark, pant, stretch, lie down, sleep, wake up, loading spin, and idle reactions—all inspectable in the interactive **Tricks** viewer.
- **Ambient Desktop Polish:** Optional running dust puffs, speech bubbles (`Woof!` / `Zzz`), gentle bark audio with volume control, and custom sound upload (`.mp3`, `.wav`, `.ogg`, up to 1.5 MB).
- **Quick Controls:** Global toggle shortcut (`Cmd+Shift+P` on macOS, `Ctrl+Shift+P` on Windows), system tray menu, optional launch at startup, and **English / Vietnamese** UI switching.

## Privacy & Offline Guarantee

Pom Cursor runs **100% locally and offline**:

- **Zero network access:** Enforces a strict local Content Security Policy (`default-src 'self'`) with no telemetry, analytics, cloud sync, or external requests.
- **Zero keyboard tracking:** Never installs keyboard hooks or reads keystrokes—only cursor coordinates, mouse button states, and scroll wheel events are observed to animate the companion.
- **Safe cursor restoration (Windows):** Automatically restores your standard Windows cursor on exit, mode switch, tray action, or unexpected crash.

## Building from Source

### Prerequisites

- **Node.js** (v18 or newer) and **npm**
- **Rust** toolchain (`rustup` / `cargo`)
- **macOS:** Xcode Command Line Tools (`xcode-select --install`)
- **Windows:** Visual Studio C++ Build Tools and WebView2 Runtime (preinstalled on Windows 10/11)

### Install & Build

```bash
npm install
npm run tauri build
```

For local development with hot reload:

```bash
npm run tauri dev
```

To build only the `.app` bundle on macOS:

```bash
npm run tauri build -- --bundles app
```

## License

Released under the [MIT License](LICENSE).
