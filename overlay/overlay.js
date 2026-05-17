/**
 * vision2agent browser overlay — mouse + hand gestures on live dev page.
 */
const CFG = window.__V2A_CONFIG__ || {
  gesture: false,
  voice: true,
  cameraLabel: '',
  cameraDeviceId: '',
  proxyOrigin: '',
  proxyPort: 9742,
};

function v2aOrigin() {
  return CFG.proxyOrigin || location.origin;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function warnIfWrongPage() {
  const port = String(CFG.proxyPort || 9742);
  const onProxy = location.port === port || location.href.includes(`:${port}/`);
  if (location.port === '3000' || !onProxy) {
    if (hint.isConnected) {
      hint.textContent = `Open ${v2aOrigin()} for annotate/gestures (not port 3000)`;
    }
    return !onProxy;
  }
  return false;
}
const PREFIX = '/__v2a__';
const MP_VER = '@mediapipe/tasks-vision@0.10.14';
const MP_CDN = `${PREFIX}/ext/cdn/${MP_VER}`;
const MP_WASM = `${location.origin}${MP_CDN}/wasm`;
const MP_MODEL = `${location.origin}${PREFIX}/ext/model/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`;

let sessionPhase = 'annotate'; // annotate | voice | sending
let capturePromise = null;
let speechRec = null;
let micStream = null;
let audioCtx = null;
let analyserLoop = null;
let transcriptFinal = '';
let transcriptInterim = '';
let silenceTimer = null;
let voiceBackdrop = null;
let voicePhaseStartedAt = 0;
const SILENCE_MS = 6000;
const MIN_VOICE_MS = 2500;

/** Virtual / avatar software cameras to deprioritize */
const VIRTUAL_CAM_RE =
  /avatar|virtual|obs|snap|manycam|nvidia broadcast|droidcam|epoccam|iriun|camo|mmhmm|xsplit|lenovo avatar/i;

let selectedCameraId = CFG.cameraDeviceId || localStorage.getItem('v2a_camera_id') || '';

const strokes = [];
let currentStroke = null;
let drawMode = false;
let gestureMode = CFG.gesture;
let color = '#ef4444';
let lineWidth = 4;
let handLandmarker = null;
let cameraStream = null;
let gestureLoop = null;
let lastGestureAction = 0;
let cameraSelectBound = false;
let startGesturesInflight = null;

const canvas = document.createElement('canvas');
canvas.id = 'v2a-canvas';
const ctx = canvas.getContext('2d');

const hint = document.createElement('div');
hint.id = 'v2a-hint';
hint.textContent = gestureMode
  ? 'Draw works without camera — click Camera, allow access, then Gestures'
  : 'Draw on page | Done → Speak when finished annotating';

const toolbar = document.createElement('div');
toolbar.id = 'v2a-toolbar';
toolbar.innerHTML = `
  <button type="button" data-action="interact" class="active">Interact</button>
  <button type="button" data-action="draw">Draw</button>
  ${CFG.gesture ? '<button type="button" data-action="start-cam">Camera</button>' : ''}
  ${CFG.gesture ? '<button type="button" data-action="gesture">Gestures</button>' : ''}
  ${CFG.gesture ? '<select id="v2a-camera" title="Webcam"><option value="">Default webcam</option></select>' : ''}
  <button type="button" data-action="undo">Undo</button>
  <button type="button" data-action="done" class="primary">Done → Speak</button>
  <button type="button" data-action="close" class="danger">Close</button>
`;

const camPip = document.createElement('video');
camPip.id = 'v2a-cam-pip';
camPip.autoplay = true;
camPip.playsInline = true;
camPip.muted = true;

const gestureVideo = document.createElement('video');
gestureVideo.autoplay = true;
gestureVideo.playsInline = true;
gestureVideo.muted = true;
gestureVideo.setAttribute('aria-hidden', 'true');
gestureVideo.style.cssText =
  'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px';

let mountObserver = null;

function getV2aRoot() {
  let root = document.getElementById('v2a-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'v2a-root';
    root.setAttribute('data-v2a-root', '1');
  }
  if (root.parentElement !== document.documentElement) {
    document.documentElement.appendChild(root);
  }
  return root;
}

function mountV2aOverlay() {
  if (document.getElementById('v2a-toolbar')) return true;

  const root = getV2aRoot();
  if (!canvas.isConnected) root.append(canvas, toolbar, hint, camPip, gestureVideo);

  if (!mountObserver) {
    mountObserver = new MutationObserver(() => {
      if (!document.getElementById('v2a-toolbar')) mountV2aOverlay();
    });
    mountObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  resize();
  return true;
}

function bootOverlay() {
  if (!mountV2aOverlay()) return;
  if (location.port === '3000') {
    hint.textContent = `Wrong URL — open ${v2aOrigin()} (vision2agent proxy, not Next dev port)`;
  }
  console.info('[vision2agent] overlay mounted', { gesture: gestureMode, origin: location.origin });
}

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  redraw();
}
window.addEventListener('resize', resize);

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootOverlay);
} else {
  bootOverlay();
}
setTimeout(bootOverlay, 400);
setTimeout(bootOverlay, 1500);

function redraw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (s.points.length < 2) continue;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.beginPath();
    ctx.moveTo(s.points[0].x, s.points[0].y);
    for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
    ctx.stroke();
  }
}

function setDrawMode(on) {
  drawMode = on;
  canvas.classList.toggle('draw-mode', on);
  toolbar.querySelector('[data-action="draw"]').classList.toggle('active', on);
  toolbar.querySelector('[data-action="interact"]').classList.toggle('active', !on);
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function fingerUp(lm, tip, pip) {
  return lm[tip].y < lm[pip].y;
}

function mapPoint(lm) {
  const x = (1 - lm[8].x) * canvas.width;
  const y = lm[8].y * canvas.height;
  return { x, y };
}

function pinch(lm) {
  return dist(lm[4], lm[8]) < 0.05;
}

function twoFingers(lm) {
  return (
    fingerUp(lm, 8, 6) &&
    fingerUp(lm, 12, 10) &&
    !fingerUp(lm, 16, 14) &&
    !fingerUp(lm, 20, 18)
  );
}

function openPalm(lm) {
  return [8, 12, 16, 20].every((t, i) => fingerUp(lm, t, [6, 10, 14, 18][i]));
}

function thumbsUp(lm) {
  const down = [8, 12, 16, 20].every((t, i) => !fingerUp(lm, t, [6, 10, 14, 18][i]));
  return down && lm[4].y < lm[0].y - 0.05;
}

let thumbsSince = null;
let pinchOn = false;
let smooth = null;

function gestureTick() {
  const video = camPip;
  if (!handLandmarker || !video || video.videoWidth === 0) {
    gestureLoop = requestAnimationFrame(gestureTick);
    return;
  }
  const now = performance.now();
  const result = handLandmarker.detectForVideo(video, now);
  if (result.landmarks?.length) {
    const lm = result.landmarks[0];
    let pt = mapPoint(lm);
    if (smooth) {
      pt = { x: smooth.x * 0.65 + pt.x * 0.35, y: smooth.y * 0.65 + pt.y * 0.35 };
    }
    smooth = pt;

    if (now - lastGestureAction > 900) {
      if (twoFingers(lm) && strokes.length) {
        strokes.pop();
        redraw();
        lastGestureAction = now;
        hint.textContent = 'Undo';
      } else if (openPalm(lm) && !pinch(lm)) {
        const colors = ['#ef4444', '#22c55e', '#3b82f6', '#eab308'];
        color = colors[(colors.indexOf(color) + 1) % colors.length];
        lastGestureAction = now;
        hint.textContent = `Color ${color}`;
      }
    }

    if (thumbsUp(lm)) {
      if (!thumbsSince) thumbsSince = Date.now();
      else if (Date.now() - thumbsSince > 1500) {
        enterVoicePhase();
        return;
      }
    } else {
      thumbsSince = null;
    }

    if (pinch(lm)) {
      if (!pinchOn) {
        pinchOn = true;
        currentStroke = { color, width: lineWidth, points: [pt] };
      } else {
        currentStroke.points.push(pt);
        const pts = currentStroke.points;
        if (pts.length > 1) {
          ctx.strokeStyle = color;
          ctx.lineWidth = lineWidth;
          ctx.beginPath();
          ctx.moveTo(pts[pts.length - 2].x, pts[pts.length - 2].y);
          ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
          ctx.stroke();
        }
      }
      hint.textContent = 'Pinch — drawing';
    } else if (pinchOn) {
      pinchOn = false;
      if (currentStroke?.points.length > 1) strokes.push(currentStroke);
      currentStroke = null;
      redraw();
      hint.textContent = 'Stroke saved';
    }
  } else {
    smooth = null;
    thumbsSince = null;
  }
  gestureLoop = requestAnimationFrame(gestureTick);
}

function scoreCamera(label) {
  const l = (label || '').toLowerCase();
  if (VIRTUAL_CAM_RE.test(l)) return -100;
  if (CFG.cameraLabel && l.includes(CFG.cameraLabel.toLowerCase())) return 50;
  if (/integrated|hd|usb|webcam|built-?in|fhd|720p|1080p/.test(l)) return 10;
  return 0;
}

async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

function formatMediaError(err) {
  const site = v2aOrigin();
  const name = err?.name || '';
  if (name === 'NotAllowedError') {
    return `Camera blocked — allow Camera for ${site} in the address bar (lock icon), then refresh`;
  }
  if (name === 'NotFoundError') return 'No camera found on this PC';
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera not available — close other apps using it, wait 3s, click Camera again (or use Draw / npm run gesture)';
  }
  if (name === 'OverconstrainedError') return 'Camera settings not supported — try another camera in the dropdown';
  return err?.message || String(err);
}

/** Fail-safe: one getUserMedia attempt, returns result object (no throw). */
async function tryOpenCameraOnce(deviceId) {
  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, error: `Camera needs ${v2aOrigin()} in the browser` };
  }
  const constraints = deviceId
    ? { video: { deviceId: { ideal: deviceId } }, audio: false }
    : { video: true, audio: false };
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    return { ok: true, stream };
  } catch (e) {
    console.warn('[vision2agent] getUserMedia:', e.name, e.message);
    return { ok: false, error: formatMediaError(e) };
  }
}

function releaseHandTracking() {
  if (gestureLoop) cancelAnimationFrame(gestureLoop);
  gestureLoop = null;
  if (handLandmarker) {
    try {
      handLandmarker.close();
    } catch {
      /* ignore */
    }
    handLandmarker = null;
  }
}

function releaseCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((t) => t.stop());
    cameraStream = null;
  }
  camPip.srcObject = null;
  camPip.style.display = 'none';
}

async function attachCameraPreview(stream) {
  cameraStream = stream;
  camPip.srcObject = stream;
  await camPip.play().catch(() => {});
  camPip.style.display = 'block';
  camPip.classList.remove('v2a-cam-error');
}

async function loadHandLandmarker() {
  const { HandLandmarker, FilesetResolver } = await import(`${MP_CDN}/+esm`);
  const vision = await FilesetResolver.forVisionTasks(MP_WASM);
  const base = {
    baseOptions: { modelAssetPath: MP_MODEL },
    runningMode: 'VIDEO',
    numHands: 1,
  };
  try {
    return await HandLandmarker.createFromOptions(vision, {
      ...base,
      baseOptions: { ...base.baseOptions, delegate: 'GPU' },
    });
  } catch {
    return await HandLandmarker.createFromOptions(vision, {
      ...base,
      baseOptions: { ...base.baseOptions, delegate: 'CPU' },
    });
  }
}

function physicalCameras(cams) {
  const physical = cams.filter((c) => !VIRTUAL_CAM_RE.test(c.label || ''));
  return physical.length ? physical : cams;
}

function pickCameraId(cams) {
  const pool = physicalCameras(cams);
  if (!pool.length) return '';
  if (selectedCameraId && pool.some((c) => c.deviceId === selectedCameraId)) {
    return selectedCameraId;
  }
  const sorted = [...pool].sort((a, b) => scoreCamera(b.label) - scoreCamera(a.label));
  return sorted[0].deviceId;
}

function fillCameraSelect(cams) {
  const sel = document.getElementById('v2a-camera');
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = '<option value="">Default webcam</option>';
  const sorted = [...cams].sort((a, b) => scoreCamera(b.label) - scoreCamera(a.label));
  for (const cam of sorted) {
    const opt = document.createElement('option');
    opt.value = cam.deviceId;
    const bad = VIRTUAL_CAM_RE.test(cam.label || '');
    opt.textContent = (bad ? '⚠ skip — ' : '') + (cam.label || `Camera ${sel.length}`);
    if (bad) opt.disabled = true;
    sel.appendChild(opt);
  }
  if (prev && [...sel.options].some((o) => o.value === prev && !o.disabled)) {
    sel.value = prev;
  }
}

function bindCameraSelect() {
  const sel = document.getElementById('v2a-camera');
  if (!sel || cameraSelectBound) return;
  cameraSelectBound = true;
  sel.addEventListener('change', async () => {
    if (!sel.value) return;
    selectedCameraId = sel.value;
    localStorage.setItem('v2a_camera_id', selectedCameraId);
    void startCameraOnly(selectedCameraId).then((ok) => {
      if (ok) void startGesturesInner(selectedCameraId);
    });
  });
}

/** At most 2 getUserMedia attempts — never loops all devices. */
async function ensureCamera(deviceId) {
  if (cameraStream?.getVideoTracks().some((t) => t.readyState === 'live')) {
    return { ok: true, stream: cameraStream };
  }

  const hadCamera = !!cameraStream;
  releaseCamera();
  if (hadCamera) await sleep(1500);

  let result = await tryOpenCameraOnce(deviceId || '');
  if (!result.ok) {
    await sleep(2500);
    result = await tryOpenCameraOnce('');
  }

  if (result.ok) await attachCameraPreview(result.stream);
  return result;
}

async function ensureHandTracking() {
  if (handLandmarker) return { ok: true };
  if (!cameraStream) {
    return { ok: false, error: 'Click Camera first and allow access' };
  }
  try {
    handLandmarker = await loadHandLandmarker();
    gestureLoop = requestAnimationFrame(gestureTick);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function startCameraOnly(deviceId) {
  bindCameraSelect();
  const cams = await listCameras();
  fillCameraSelect(cams);
  hint.textContent = 'Opening camera… allow when the browser asks';
  const cam = await ensureCamera(deviceId || '');
  if (!cam.ok) {
    hint.textContent = `${cam.error} — Draw mode still works · desktop: npm run gesture`;
    return false;
  }
  const cams2 = await listCameras();
  fillCameraSelect(cams2);
  const label =
    cams2.find((c) => c.deviceId === cam.stream.getVideoTracks()[0]?.getSettings?.().deviceId)?.label ||
    'webcam';
  hint.textContent = `Camera on — ${label} — click Gestures for hand control`;
  return true;
}

async function startGestures(deviceId) {
  if (startGesturesInflight) return startGesturesInflight;
  startGesturesInflight = startGesturesInner(deviceId).finally(() => {
    startGesturesInflight = null;
  });
  return startGesturesInflight;
}

async function startGesturesInner(deviceId) {
  if (warnIfWrongPage()) return;

  const needNewCamera =
    deviceId &&
    cameraStream &&
    cameraStream.getVideoTracks()[0]?.getSettings?.().deviceId !== deviceId;

  if (needNewCamera) {
    releaseHandTracking();
    releaseCamera();
    await sleep(1500);
  }

  if (!cameraStream?.getVideoTracks().some((t) => t.readyState === 'live')) {
    const openId = deviceId || '';
    const camOk = await startCameraOnly(openId);
    if (!camOk) {
      gestureMode = false;
      setDrawMode(true);
      toolbar.querySelector('[data-action="gesture"]')?.classList.remove('active');
      return;
    }
  }

  releaseHandTracking();
  hint.textContent = 'Loading hand tracking…';
  const ht = await ensureHandTracking();
  if (!ht.ok) {
    hint.textContent = `${ht.error} — Draw mode still works`;
    setDrawMode(true);
    return;
  }

  gestureMode = true;
  setDrawMode(false);
  toolbar.querySelector('[data-action="gesture"]')?.classList.add('active');
  hint.textContent = 'Gesture mode — pinch to draw (camera preview top-right)';
}

function stopGestures() {
  releaseHandTracking();
  releaseCamera();
}

canvas.addEventListener('pointerdown', (e) => {
  if (!drawMode || gestureMode) return;
  currentStroke = { color, width: lineWidth, points: [{ x: e.clientX, y: e.clientY }] };
});
canvas.addEventListener('pointermove', (e) => {
  if (!drawMode || !currentStroke || gestureMode) return;
  currentStroke.points.push({ x: e.clientX, y: e.clientY });
  redraw();
  const pts = currentStroke.points;
  if (pts.length > 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(pts[pts.length - 2].x, pts[pts.length - 2].y);
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();
  }
});
canvas.addEventListener('pointerup', () => {
  if (!currentStroke || gestureMode) return;
  if (currentStroke.points.length > 1) strokes.push(currentStroke);
  currentStroke = null;
  redraw();
});

function collectDomNodes() {
  const sel = 'a, button, input, textarea, select, [role="button"], h1, h2, h3, nav, header, footer';
  return [...document.querySelectorAll(sel)].slice(0, 80).map((el) => {
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      text: (el.textContent || '').trim().slice(0, 80),
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
    };
  });
}

function isV2aElement(el) {
  if (!el?.id) return el?.closest?.('[id^="v2a-"]');
  return el.id.startsWith('v2a-') || el.closest?.('[id^="v2a-"]');
}

function captureCanvasOnly() {
  const out = document.createElement('canvas');
  out.width = window.innerWidth;
  out.height = window.innerHeight;
  const octx = out.getContext('2d');
  octx.fillStyle = '#f1f5f9';
  octx.fillRect(0, 0, out.width, out.height);
  for (const s of strokes) {
    if (s.points.length < 2) continue;
    octx.strokeStyle = s.color;
    octx.lineWidth = s.width;
    octx.lineCap = 'round';
    octx.beginPath();
    octx.moveTo(s.points[0].x, s.points[0].y);
    for (let i = 1; i < s.points.length; i++) octx.lineTo(s.points[i].x, s.points[i].y);
    octx.stroke();
  }
  return out.toDataURL('image/jpeg', 0.82);
}

async function captureScreenshot() {
  const timeoutMs = 12000;
  try {
    const { default: html2canvas } = await import('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/+esm');
    const shot = await Promise.race([
      html2canvas(document.body, {
        useCORS: true,
        allowTaint: true,
        logging: false,
        scale: 0.75,
        width: window.innerWidth,
        height: window.innerHeight,
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight,
        ignoreElements: (el) => isV2aElement(el),
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('capture timeout')), timeoutMs)),
    ]);

    const out = document.createElement('canvas');
    out.width = shot.width;
    out.height = shot.height;
    const octx = out.getContext('2d');
    octx.drawImage(shot, 0, 0);
    const scaleX = shot.width / canvas.width;
    const scaleY = shot.height / canvas.height;
    octx.save();
    octx.scale(scaleX, scaleY);
    for (const s of strokes) {
      if (s.points.length < 2) continue;
      octx.strokeStyle = s.color;
      octx.lineWidth = s.width;
      octx.lineCap = 'round';
      octx.beginPath();
      octx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) octx.lineTo(s.points[i].x, s.points[i].y);
      octx.stroke();
    }
    octx.restore();
    return out.toDataURL('image/jpeg', 0.82);
  } catch (err) {
    console.warn('[vision2agent] Fast capture fallback:', err);
    return captureCanvasOnly();
  }
}

function ensureVoicePanel() {
  if (voiceBackdrop) return voiceBackdrop;
  voiceBackdrop = document.createElement('div');
  voiceBackdrop.id = 'v2a-voice-backdrop';
  voiceBackdrop.innerHTML = `
    <motion id="v2a-voice-card">
      <motion id="v2a-voice-orb">
        <motion class="ring"></motion><motion class="ring"></motion><motion class="ring"></motion>
        <motion id="v2a-voice-core">
          <svg viewBox="0 0 24 24"><path d="M12 14a3 3 0 003-3V5a3 3 0 00-6 0v6a3 3 0 003 3zm5-3a5 5 0 00-10 0H5a7 7 0 006 6.92V21h2v-3.08A7 7 0 0019 11h-2z"/></svg>
        </motion>
      </motion>
      <motion id="v2a-voice-bars"><span></span><span></span><span></span><span></span><span></span></motion>
      <motion id="v2a-voice-title">Listening</motion>
      <p id="v2a-voice-sub">Speak or type what to change</p>
      <motion id="v2a-voice-transcript" class="empty">Heard: (waiting…)</motion>
      <textarea id="v2a-voice-type" rows="2" placeholder="Or type here: e.g. make the navbar dark"></textarea>
      <motion id="v2a-voice-actions">
        <button type="button" id="v2a-voice-send">Send to agent</button>
        <button type="button" id="v2a-voice-skip">Skip voice</button>
      </motion>
    </motion>`;
  document.body.appendChild(voiceBackdrop);
  voiceBackdrop.querySelector('#v2a-voice-send').addEventListener('click', () => completeSession());
  voiceBackdrop.querySelector('#v2a-voice-skip').addEventListener('click', () => completeSession(true));
  return voiceBackdrop;
}

function fixVoicePanelTags(root) {
  root.querySelectorAll('motion').forEach((el) => {
    const div = document.createElement('div');
    div.id = el.id;
    div.className = el.className;
    div.innerHTML = el.innerHTML;
    el.replaceWith(div);
  });
}

function updateTranscriptUI() {
  const el = document.getElementById('v2a-voice-transcript');
  if (!el) return;
  const text = (transcriptFinal + ' ' + transcriptInterim).trim();
  el.textContent = text ? `Heard: ${text}` : 'Heard: (waiting…)';
  el.classList.toggle('empty', !text);
}

function resetSilenceTimer() {
  if (silenceTimer) clearTimeout(silenceTimer);
  const spoken = (transcriptFinal + transcriptInterim).trim();
  if (!spoken) return;
  silenceTimer = setTimeout(() => {
    if (sessionPhase !== 'voice') return;
    if (Date.now() - voicePhaseStartedAt < MIN_VOICE_MS) return;
    completeSession();
  }, SILENCE_MS);
}

function stopVoiceCapture() {
  if (silenceTimer) clearTimeout(silenceTimer);
  silenceTimer = null;
  if (speechRec) {
    try {
      speechRec.stop();
    } catch {
      /* ignore */
    }
    speechRec = null;
  }
  if (analyserLoop) cancelAnimationFrame(analyserLoop);
  analyserLoop = null;
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
}

async function ensureMicStream() {
  if (micStream) return micStream;
  micStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: false,
  });
  return micStream;
}

function startMicVisualizer() {
  if (!micStream || !audioCtx) return;
  const source = audioCtx.createMediaStreamSource(micStream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  source.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  const core = document.getElementById('v2a-voice-core');

  const tick = () => {
    if (sessionPhase !== 'voice') return;
    analyser.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < 24; i++) sum += data[i];
    const level = sum / 24 / 255;
    if (core) core.style.transform = `scale(${1 + level * 0.35})`;
    analyserLoop = requestAnimationFrame(tick);
  };
  tick();
}

function startSpeech() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const sub = document.getElementById('v2a-voice-sub');
  if (!SR) {
    if (sub) sub.textContent = 'Type your instruction below, then Send to agent';
    return;
  }

  speechRec = new SR();
  speechRec.continuous = true;
  speechRec.interimResults = true;
  speechRec.maxAlternatives = 1;
  speechRec.lang = navigator.language || 'en-US';

  speechRec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) transcriptFinal += t + ' ';
      else interim += t;
    }
    transcriptInterim = interim;
    updateTranscriptUI();
    if ((transcriptFinal + interim).trim()) resetSilenceTimer();
  };

  speechRec.onerror = (e) => {
    const code = e.error || 'unknown';
    if (code === 'no-speech') {
      if (sub) sub.textContent = 'Didn’t catch that — speak louder or type below, then Send';
      return;
    }
    if (code === 'aborted') return;
    if (sub) sub.textContent = `Speech error (${code}) — type below or click Send`;
  };

  speechRec.onend = () => {
    if (sessionPhase === 'voice' && speechRec) {
      try {
        speechRec.start();
      } catch {
        /* already started */
      }
    }
  };

  try {
    speechRec.start();
    if (sub) sub.textContent = 'Speak clearly — or type below. Click Send when done (no rush).';
  } catch (err) {
    if (sub) sub.textContent = 'Mic busy — type your instruction below, then Send';
    console.warn('[vision2agent] speech start:', err);
  }
}

async function startVoiceInput() {
  try {
    await ensureMicStream();
    audioCtx = new AudioContext();
    await audioCtx.resume();
    startMicVisualizer();
    startSpeech();
  } catch (err) {
    document.getElementById('v2a-voice-sub').textContent =
      'Mic blocked — allow microphone, or type your instruction below';
    console.warn('[vision2agent] mic:', err);
  }
}

function getVoiceTranscript() {
  const typed = document.getElementById('v2a-voice-type')?.value?.trim() || '';
  const spoken = (transcriptFinal + transcriptInterim).trim();
  return typed || spoken;
}

async function enterVoicePhase() {
  if (sessionPhase !== 'annotate') return;
  sessionPhase = 'voice';
  stopGestures();
  canvas.classList.remove('draw-mode');
  toolbar.style.display = 'none';
  hint.style.display = 'block';
  hint.textContent = 'Saving your annotations…';

  try {
    capturePromise = captureScreenshot();
    await capturePromise;
  } catch {
    capturePromise = Promise.resolve(captureCanvasOnly());
    await capturePromise;
  }

  hint.style.display = 'none';

  const panel = ensureVoicePanel();
  fixVoicePanelTags(panel);
  panel.classList.add('active');
  document.getElementById('v2a-voice-title').textContent = 'Listening';
  document.getElementById('v2a-voice-sub').textContent = 'Speak or type — click Send when ready';
  voicePhaseStartedAt = Date.now();
  transcriptFinal = '';
  transcriptInterim = '';

  if (CFG.voice !== false) {
    await startVoiceInput();
  } else {
    void completeSession(true);
  }
}

async function completeSession(skipVoice = false) {
  if (sessionPhase === 'sending') return;
  sessionPhase = 'sending';
  stopVoiceCapture();

  const panel = document.getElementById('v2a-voice-backdrop');
  if (panel) {
    panel.classList.add('sending');
    document.getElementById('v2a-voice-title').textContent = 'Sending to agent';
    document.getElementById('v2a-voice-sub').textContent = 'Uploading screenshot + voice…';
  }

  try {
    let annotatedScreenshot = await capturePromise;
    if (!annotatedScreenshot) {
      annotatedScreenshot = captureCanvasOnly();
    }

    const transcript = skipVoice ? '' : getVoiceTranscript();

    const payload = {
      mode: 'browser_multimodal',
      annotatedScreenshot,
      transcript: transcript || '(no speech detected)',
      annotations: strokes.map((s) => ({
        type: 'freehand',
        points: s.points.map((p) => [p.x, p.y]),
        color: hexToRgb(s.color),
      })),
      viewportSize: { width: window.innerWidth, height: window.innerHeight },
      domNodes: collectDomNodes(),
    };

    const resp = await fetch(`${PREFIX}/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(errText || `Server error ${resp.status}`);
    }

    if (panel) {
      document.getElementById('v2a-voice-title').textContent = 'Sent!';
      document.getElementById('v2a-voice-sub').innerHTML =
        'Go to <b>Cursor chat</b> and say:<br><i>“Apply my vision2agent feedback”</i><br><small>Check terminal for “Session saved”</small>';
    }
    hint.style.display = 'block';
    hint.textContent = 'Sent — switch to Cursor chat and ask agent to apply feedback';
  } catch (err) {
    console.error('[vision2agent] Send failed:', err);
    if (panel) {
      document.getElementById('v2a-voice-title').textContent = 'Send failed';
      document.getElementById('v2a-voice-sub').textContent =
        err instanceof Error ? err.message : String(err);
    }
    sessionPhase = 'voice';
  }
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

async function closeSession() {
  stopGestures();
  await fetch(`${PREFIX}/close`, { method: 'POST' });
}

toolbar.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'interact') {
    gestureMode = false;
    stopGestures();
    setDrawMode(false);
    toolbar.querySelector('[data-action="gesture"]')?.classList.remove('active');
  }
  if (action === 'draw') {
    gestureMode = false;
    stopGestures();
    setDrawMode(true);
    toolbar.querySelector('[data-action="gesture"]')?.classList.remove('active');
  }
  if (action === 'start-cam') {
    const sel = document.getElementById('v2a-camera');
    await startCameraOnly(sel?.value || undefined);
  }
  if (action === 'gesture') {
    const sel = document.getElementById('v2a-camera');
    const picked = sel?.value || undefined;
    await startGestures(picked);
  }
  if (action === 'undo' && strokes.length) {
    strokes.pop();
    redraw();
  }
  if (action === 'done') {
    if (CFG.voice !== false) void enterVoicePhase();
    else void completeSession(true);
  }
  if (action === 'close') await closeSession();
});

window.addEventListener('pagehide', () => stopGestures());

if (gestureMode) {
  bindCameraSelect();
  listCameras()
    .then((cams) => fillCameraSelect(cams))
    .catch(() => {});
}
