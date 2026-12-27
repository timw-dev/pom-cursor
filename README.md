# Pom Cursor

A lightweight desktop companion featuring a Black & Tan Pomeranian that follows your cursor or roams freely across your desktop—perching on windows, playing with toys, and reacting to your interactions.

## Features

- **Two Visual Styles:** Switch between **2D Pup** (hand-illustrated sprite animations) and **3D Pup** (cel-shaded character with smooth turning and articulated motion), or return to your **Standard** cursor anytime.
- **Dual Companion Modes:**
  - **Follow Cursor:** Chase your pointer or toss **Bone** / **Ball** toys (on Windows, your native system arrow seamlessly transforms into the selected toy without double-cursor overlap), sit directly as **Pet Cursor**, or trail behind your **OS Cursor**.
  - **Desktop Wander:** Let your pup roam autonomously across the desktop with **Ghost Fade** (fades transparent near the pointer so you can click underneath uninterrupted), **Run Away**, or **Just Watch** near-cursor behavior.
- **Desktop & Window Interactions:**
  - **Window Perching & Side-Edge Climbing:** Your pup hops onto active window titlebars, climbs along window side edges, and tumbles down with gravity when you shake a window.
  - **SideHide Bezel Peek:** Gently tucks against screen edges and peeks back out when resting at the side of your display.
  - **Glove Drag & Petting:** Switch to the **Glove** tool to pick up and carry your pup or pet its head and body for happy reactions.
  - **On-Pet Right-Click Menu:** Right-click directly on your pup in Glove mode to pet, bark, switch tools, toggle modes, open Settings, or hide the pet.
  - **Break & Water Reminder:** Optional periodic desktop nudge reminding you to take a water and eye break.
- **Multi-Pet Squad (1–5 Pets):** Run up to 5 companions on screen at once in **2D Pup** mode, each with its own pet pack, size, and **Wander** / **Follow Cursor** behavior.
- **Unified 2-Tab Interface (`Settings` & `Pet Studio`):** Configure your companion in **Settings** with a live interactive preview, and inspect or customize every 2D/3D pose, 8-direction angle, and action in **Pet Studio**.
- **Custom Pet Studio & Managed Pet Packs:** Create, switch, rename, and delete local **Pet Packs** stored on disk (or click **Open Folder** to browse pack files directly), customize poses with a **Built-in AI Prompt** and pure-JS **`1×3` / `1×2` Sprite Sheet Auto-Slicer** (transparent background removal + auto-centering), attach custom audio (`.mp3`, `.wav`, `.ogg`, up to 1.5 MB), and import/export zero-dependency **`.petpack` ZIP** archives offline.
- **Sound Frequency & Per-Action Audio:** Adjust overall bark/sfx frequency (**Off / Low / Normal / High**) and toggle individual action sounds independently.
- **Playful Actions & Tricks:** Sit, walk, run, spin, barrel roll, left/right/both paws, bark, pant, stretch, lie down, sleep, wake up, loading spin, window perch/climb, and idle reactions—all inspectable across 8 angles in **Pet Studio**.
- **Global Hotkeys & Controls:**
  - `Cmd/Ctrl + Shift + P` — Toggle pet on/off
  - `Cmd/Ctrl + Shift + M` — Switch between Follow Cursor and Desktop Wander
  - `Cmd/Ctrl + Shift + T` — Cycle interaction tool (Normal → Toy Lure → Glove)
  - `Cmd/Ctrl + Shift + C` — Call pet to your cursor
  - `Cmd/Ctrl + Shift + O` — Open Settings window
  - Plus system tray menu, optional launch at startup, and **English / Vietnamese** UI switching.

## Privacy & Offline Guarantee

Pom Cursor runs **100% locally and offline**:

- **Zero network access:** Runs strictly offline with no telemetry, analytics, cloud sync, or external requests.
- **Zero keyboard tracking:** Never logs or captures keystrokes—only cursor coordinates, mouse button states, and scroll wheel events are observed to animate the companion.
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
