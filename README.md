# scrcpy hub

A lightweight, zero-dependency local web dashboard for mirroring Android phones and tablets to your PC with **[scrcpy](https://github.com/Genymobile/scrcpy)** — built specifically for clean, repeatable **OBS Studio** setups.

Runs locally on `http://127.0.0.1:3456` using Node.js with no `npm install` step required.

---

## Features

- **Live USB & Wi-Fi device detection** — Automatically detects plugged-in or wireless Android devices via ADB using Server-Sent Events (SSE).
- **Per-device OBS profiles** — Saves a custom nickname, locked OBS Window Title, and stream settings for each device in local `data/config.json`.
- **One-click OBS Presets**:
  - **OBS Stream** — `1920 px (1080p) · 60 FPS · 16 Mbps · Audio ON`
  - **OBS Native** — `Full Resolution · 60 FPS · 24 Mbps · Audio ON`
  - **Low Latency** — `1280 px (720p) · 120 FPS · 12 Mbps · Audio ON`
  - **Silent Capture** — `1920 px · 60 FPS · Audio OFF · View Only`
- **Full stream configuration** — Control resolution cap, max FPS (30/60/90/120), video bitrate (4–32 Mbps), codec (`H.264`, `H.265`, `AV1`), internal audio forwarding (Android 11+), stay awake, turn screen off, view-only mode, borderless window, and always-on-top.
- **One-click USB → Wi-Fi switching** — Runs `adb tcpip 5555`, detects your device's IP, and connects wirelessly so you can unplug the cable.
- **OBS Capture Target helper** — Displays the exact Window Capture and Application Audio Capture names plus a live copyable `scrcpy` CLI command.
- **Live session logs** — Streams real-time `scrcpy` output and PID status directly in the browser.
- **Local-only security** — Binds strictly to `127.0.0.1` and spawns `scrcpy`/`adb` directly without a shell.

---

## Prerequisites

Before starting, make sure you have these two tools installed:

1. **Node.js (v20 or newer)**
   - Download from [nodejs.org](https://nodejs.org/), or install on Windows via PowerShell:
     ```powershell
     winget install OpenJS.NodeJS.LTS
     ```
2. **scrcpy** *(includes `adb`)*
   - **Windows (PowerShell):**
     ```powershell
     winget install Genymobile.scrcpy
     ```
     *(On Windows, `scrcpy hub` automatically detects `scrcpy.exe` and `adb.exe` from your `PATH` or your WinGet Packages folder.)*
   - **macOS (Homebrew):**
     ```bash
     brew install scrcpy
     ```
   - **Linux (Ubuntu/Debian):**
     ```bash
     sudo apt install scrcpy adb
     ```

---

## Step-by-Step Installation & Setup

### Step 1: Clone the repository

Open a terminal (PowerShell, Command Prompt, or Bash) and run:

```bash
git clone https://github.com/ashrafsyhmie/scrpy-hub.git
```

### Step 2: Enter the project folder

```bash
cd scrpy-hub
```

*(There are no external npm dependencies to install — it uses Node's built-in modules only.)*

### Step 3: Start the local server

**Option A — From any terminal (Windows / macOS / Linux):**
```bash
npm start
```
*(Or run `node server.mjs` directly.)*

**Option B — One-click on Windows:**
Double-click **`start.bat`** inside the `scrpy-hub` folder. It starts the server and opens the dashboard automatically.

### Step 4: Open the dashboard

Open your browser and go to:

```text
http://127.0.0.1:3456
```

You should see **`ADB ready`** and your detected **`scrcpy`** version in the top bar.

---

## Preparing Your Android Device (USB Debugging)

Enable **USB debugging** once on each phone or tablet you want to mirror:

### Samsung Galaxy (One UI)
1. Open **Settings → About phone → Software information**.
2. Tap **Build number** **7 times** and enter your PIN to unlock Developer Mode.
3. Go back to **Settings → Developer options**.
4. Turn on **USB debugging**.
5. Connect your phone to your PC using a **data-capable USB cable**.
6. On the popup *"Allow USB debugging?"*, check **Always allow from this computer** and tap **Allow**.

### Xiaomi / Redmi / Xiaomi Pad (HyperOS / MIUI)
1. Open **Settings → About tablet** (or **About phone**).
2. Tap **OS version** (HyperOS) or **MIUI version** **7 times**.
3. Go to **Settings → Additional settings → Developer options**.
4. Turn on **USB debugging** and accept the warning prompt.
   - *Optional:* If you also want to control the device using your PC mouse/keyboard, turn on **USB debugging (Security settings)** as well (not needed for view-only OBS capture).
5. Plug in via USB and tap **Allow** on the debugging popup.

Once authorized, your device appears automatically in the **Devices** sidebar. Click **Start Mirroring** to launch the `scrcpy` window.

---

## Connecting to OBS Studio

1. Click **Start Mirroring** for your device in `scrcpy hub`.
2. In **OBS Studio**, under **Sources**, click **`+` → Window Capture**.
3. Select the window matching the **OBS Window Title** shown in the dashboard (for example: `[scrcpy.exe]: Samsung A34` or `[scrcpy.exe]: Xiaomi Pad 7`).
4. Set **Capture Method** to **Windows 10 (1903 and up)** and uncheck **Capture Cursor** if you don't want your PC mouse shown over the screen.
5. **Audio (Android 11+):**
   - Phone audio streams to your PC automatically, so **Desktop Audio** will capture it right away.
   - To give your phone/tablet its own volume slider in OBS (separate from Discord/PC sounds), add **`+` → Application Audio Capture (BETA)** and select **`scrcpy.exe`**.
6. **Tip for portrait ↔ landscape games:** Right-click the OBS source → **Transform → Edit Transform** → set **Bounding Box Type** to **Scale to inner bounds** so the framing stays clean when your device rotates.

---

## Wireless (Wi-Fi) Mirroring

1. Make sure your PC and Android device are on the **same Wi-Fi network**.
2. Plug the device in over USB first.
3. Select the device in `scrcpy hub` and click **Switch to Wi-Fi**.
4. Once connected, you can unplug the USB cable and mirror wirelessly.

You can also connect manually anytime using **Connect Wi-Fi** in the top bar (e.g., `192.168.1.42:5555`).

---

## Configuration & Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3456` | Local HTTP port for the web dashboard |
| `SCRCPY_DIR` | *(auto-detected)* | Custom folder path containing `scrcpy` and `adb` binaries |

Example with a custom port (PowerShell):
```powershell
$env:PORT = 4000
node server.mjs
```

---

## Project Structure

```text
scrpy-hub/
├── server.mjs          # Zero-dependency Node HTTP/SSE server, ADB poller & scrcpy process manager
├── package.json        # Project metadata and start script
├── start.bat           # Windows double-click launcher
├── public/
│   ├── index.html      # Dashboard markup
│   ├── styles.css      # Dark studio UI styles
│   └── app.js          # Frontend SSE client, presets & controls
└── data/
    └── config.json     # Auto-created locally (gitignored) to store device nicknames & presets
```

---

## Troubleshooting

- **Device not showing up?**
  - Make sure you are using a **data USB cable** (some cables are charge-only).
  - Switch the USB notification on Android to **File transfer (MTP)**.
  - On Windows with Samsung devices, install the [Samsung Android USB Driver](https://developer.samsung.com/android-usb-driver) if Windows doesn't recognize the phone.
- **Shows `Unauthorized`?**
  - Unlock your Android screen and tap **Allow** on the *"Allow USB debugging?"* prompt.
- **Black screen on certain apps?**
  - Banking apps and DRM-protected streaming apps (e.g., Netflix) block screen capture at the Android OS level (`FLAG_SECURE`).
- **High-resolution tablets feel heavy in OBS?**
  - Switch the preset to **OBS Stream (1080p 60fps)** or lower **Max Resolution** to `1920` or `1600`.

---

## License

MIT
