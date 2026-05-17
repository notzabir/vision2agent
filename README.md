# vision2agent

**Draw on your app. Speak your intent. Your AI agent implements it.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Repository:** [github.com/notzabir/vision2agent](https://github.com/notzabir/vision2agent)

**vision2agent** is an MCP server that connects visual feedback to your coding agent:

- **Browser overlay** — proxy your local dev site, draw on the live UI, speak or type instructions
- **OpenCV screen canvas** — annotate any monitor (not only a browser tab)
- **Voice instructions** — microphone → transcript for the agent
- **Hand gestures** — webcam + MediaPipe (in-browser or desktop OpenCV)
- **Multimodal sessions** — draw + speak in one submission

Works with **Cursor** and any MCP-compatible client over **stdio**.

**Core flow:** you annotate → submit → the agent receives screenshot, DOM hints, and transcript → it edits your code.

---

## How it works (MCP)

```
┌─────────────────────────────────────────────────────────────────┐
│  Cursor / Claude Desktop / other MCP host                        │
│  "Use launch_browser_gesture_canvas on http://localhost:3000"   │
└────────────────────────────┬────────────────────────────────────┘
                             │ MCP (stdio JSON-RPC)
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│  vision2agent (Node, dist/index.js)                              │
│  • Registers tools (mcp-server.ts)                               │
│  • Blocks until you submit (state-store.ts)                      │
│  • Returns text + base64 image to the agent                      │
└──────────────┬─────────────────────────────┬────────────────────┘
               │                             │
    Browser path                            Desktop path
               │                             │
               ▼                             ▼
┌──────────────────────────┐   ┌──────────────────────────┐
│  browser-proxy :9742      │   │  http-bridge :9750        │
│  Injects overlay/         │   │  python/worker.py         │
│  • overlay.js (draw/voice)│   │  • OpenCV screen canvas   │
│  • html2canvas capture    │   │  • audio_capture.py       │
└────────────┬─────────────┘   │  • hand_gesture_canvas.py │
             │                  └────────────┬─────────────┘
             ▼                               │
   Your app at localhost:3000                ▼
   via http://127.0.0.1:9742          POST /submit → agent context
```

### Session flow (browser)

1. MCP tool starts a **reverse proxy** (`127.0.0.1:9742` → your dev server).
2. HTML responses get `<script>` / `<link>` injected for the overlay.
3. Browser opens the **proxy URL** (not port 3000 directly).
4. You **Draw** or use **Gestures**, then **Done → Speak** (optional voice).
5. Overlay POSTs to `/__v2a__/capture`; server saves `.last-session.json` + `.last-session.jpg`.
6. MCP tool unblocks and returns **instructions + screenshot + transcript** to the agent.

### Session flow (desktop / Python)

1. MCP tool starts **HTTP bridge** on port `9750`.
2. Spawns **Python worker** (OpenCV window or audio UI).
3. On submit, worker POSTs JSON to `http://127.0.0.1:9750/submit`.
4. MCP returns the same style of multimodal response.

---

## Quick start

### Prerequisites

- **Node.js 20+**
- **Python 3.10+** (for screen/audio/desktop gesture tools)
- **Cursor** (or another MCP host)
- A **microphone** (for voice features)
- **Webcam** (optional, for gesture tools)

### 1. Install

```bash
git clone https://github.com/notzabir/vision2agent.git
cd vision2agent

npm install
npm run setup:python
npm run build
```

### 2. Add to Cursor (one-time)

Copy the example config and set the path to **your** `dist/index.js`:

```bash
cp .cursor/mcp.json.example .cursor/mcp.json
# Edit .cursor/mcp.json — use forward slashes, absolute path to dist/index.js
```

Example `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "vision2agent": {
      "command": "node",
      "args": ["C:/path/to/vision2agent/dist/index.js"]
    }
  }
}
```

Restart Cursor after `npm run build`.

### 3. Try the sample app

```bash
# Terminal 1
cd sample-app
npm install
npm run dev
# → http://localhost:3000

# Terminal 2 (project root)
npm run browser-gesture
# Open ONLY http://127.0.0.1:9742 (printed in terminal)
```

In Cursor chat:

> Use vision2agent `launch_browser_canvas` on http://localhost:3000 — I'll mark what to change.

Or after a CLI session:

> Apply my vision2agent feedback from `.last-session.json` and `.last-session.jpg`

---

## MCP tools

| Tool | Description |
|------|-------------|
| `launch_browser_canvas` | Proxy dev URL + mouse draw overlay. Blocks until submit. |
| `launch_browser_gesture_canvas` | Same + in-browser hand gestures (MediaPipe). |
| `launch_screen_canvas` | Screenshot of monitor + OpenCV annotation window. |
| `launch_gesture_canvas` | Screen capture + **desktop** hand gestures (OpenCV + webcam). |
| `record_audio_instruction` | Record mic → transcript only. |
| `launch_multimodal_session` | Screen annotations + voice in one session. |
| `get_session_state` | Re-fetch last submission without opening new UI. |

Tool handlers live in [`src/mcp-server.ts`](src/mcp-server.ts). Entry point: [`src/index.ts`](src/index.ts).

---

## CLI scripts (no MCP)

Useful for testing without invoking MCP from the agent:

| Command | What it does |
|---------|----------------|
| `npm run browser` | Browser overlay (mouse draw) on `http://localhost:3000` |
| `npm run browser-gesture` | Browser overlay + gesture mode |
| `npm run gesture` | Desktop OpenCV gesture canvas (full screen) |
| `npm run check-camera` | List webcams and recommend index (Windows) |

After CLI browser sessions, prompt Cursor with:

```text
Apply my vision2agent feedback from .last-session.json and .last-session.jpg
```

---

## Browser overlay UI

Open **`http://127.0.0.1:9742`** (proxy port), **not** `localhost:3000` directly.

| Control | Action |
|---------|--------|
| **Interact** | Click links/buttons on the real page |
| **Draw** | Mouse annotations on a transparent canvas |
| **Camera** | Start webcam preview (allow permission) |
| **Gestures** | Hand tracking draw (after camera works) |
| **Done → Speak** | Capture screenshot, then voice or text instruction |
| **Close** | Cancel session |

Voice phase: speak or type in the box, then **Send to agent**.

---

## Desktop OpenCV canvas

### Screen canvas (`launch_screen_canvas`)

| Key | Action |
|-----|--------|
| `1`–`5` | freehand / rect / circle / arrow / text |
| `c` | cycle color |
| `+` / `-` | brush size |
| `u` | undo |
| `Enter` | submit |
| `Esc` | cancel |

### Desktop gestures (`launch_gesture_canvas` / `npm run gesture`)

| Gesture | Action |
|---------|--------|
| Pinch (thumb + index) | Draw |
| ✌️ Two fingers | Undo |
| 🖐 Open palm | Cycle color |
| 👍 Thumbs up (~1.5s) | Submit |
| `Enter` / `Esc` | Submit / cancel |

Default webcam: **integrated** (skips OBS/virtual cams when possible).

```bash
npm run check-camera          # see indices and names
npm run gesture               # desktop mode
npm run gesture -- --camera 0 # force index 0
```

**Only one app** should use the physical webcam at a time (close browser gesture before desktop gesture).

---

## Project layout

```
vision2agent/
├── src/                    # TypeScript MCP server + browser proxy
│   ├── index.ts            # MCP stdio entry
│   ├── mcp-server.ts       # Tool definitions
│   ├── browser-proxy.ts    # Proxy + HTML injection
│   ├── http-bridge.ts      # Python worker bridge
│   └── state-store.ts      # Session wait/notify
├── overlay/                # Browser UI (JS/CSS)
├── python/                 # OpenCV, audio, gestures
├── sample-app/             # Next.js demo site
├── vision2agent_website/   # Marketing site (deploy to Vercel)
├── scripts/                # CLI helpers
├── prompts/                # Agent instruction template
└── dist/                   # Built output (npm run build)
```

---

## Configuration

| Variable | Purpose |
|----------|---------|
| `VISION2AGENT_PYTHON` | Python executable (default `python`) |

| Port | Service |
|------|---------|
| `9742` | Browser proxy (default) |
| `9750` | Python HTTP bridge (default) |

---

## Troubleshooting

### Overlay toolbar missing

- Use **`http://127.0.0.1:9742`**, not port 3000.
- Hard refresh (`Ctrl+Shift+R`).
- In DevTools → Network, `overlay.js` must be **200** (not 404).
- Rebuild: `npm run build` and restart `npm run browser-gesture`.

### Camera fails in browser

1. Click **Camera** first, allow permission for `127.0.0.1`.
2. Close other apps using the webcam (including another `browser-gesture` tab).
3. Pick **Integrated Camera** in the dropdown (not OBS Virtual).
4. Use **Draw** mode if camera still fails — annotate + voice still works.

### Desktop shows OBS instead of face

```bash
npm run check-camera
```

Use the recommended index, or:

```bash
npm run gesture -- --camera integrated
```

### MCP tool hangs

Tools **block** until you submit or close the overlay. Click **Done → Speak** → **Send**, or **Close**.

### Python errors

```bash
npm run setup:python
python --version   # need 3.10+
```

---

## Development

```bash
npm run dev          # watch-build TypeScript
npm run build        # production build
```

---

## Roadmap

- [ ] Publish to npm (`npx vision2agent`)
- [ ] Local Whisper (offline transcription)
- [ ] iPad / tunnel remote drawing
- [ ] DOM element picking under annotations

---

## License

MIT — see [LICENSE](LICENSE).

Developed by **Md Ahnaf Al Zabir** · [GitHub](https://github.com/notzabir)
