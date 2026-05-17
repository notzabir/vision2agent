"""Screen annotation controlled by hand gestures (MediaPipe Hands + webcam)."""

from __future__ import annotations

import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np

from camera_pick import resolve_camera_index
from screen_canvas import (
    Annotation,
    CanvasState,
    capture_monitor,
    export_annotated,
    fit_to_window,
    redraw,
    render_hud,
)

# Landmark indices (MediaPipe Hands)
WRIST = 0
THUMB_TIP, THUMB_IP = 4, 3
INDEX_TIP, INDEX_PIP = 8, 6
MIDDLE_TIP, MIDDLE_PIP = 12, 10
RING_TIP, RING_PIP = 16, 14
PINKY_TIP, PINKY_PIP = 20, 18

PINCH_ON = 0.045
PINCH_OFF = 0.065
GESTURE_COOLDOWN = 0.9


HELP = """
vision2agent — Hand Gesture Canvas
  Pinch (thumb + index)     — draw on screen capture
  Point (index only)        — move cursor without drawing
  ✌️ 2 fingers (index+middle) — undo last stroke
  🖐 Open palm (4 fingers)   — cycle draw color
  👍 Thumbs up (hold ~1.5s)  — submit to agent
  Enter / Esc               — submit / cancel (keyboard fallback)

Point at the screen capture with your index finger; use a webcam that sees your hand.
"""


@dataclass
class GestureState:
    cursor: tuple[int, int] | None = None
    smoothed: tuple[float, float] | None = None
    drawing_stroke: list[tuple[int, int]] = field(default_factory=list)
    pinch_active: bool = False
    thumbs_up_since: float | None = None
    last_gesture_at: float = 0.0
    status: str = "Show hand to camera"


def _lm(landmarks, idx: int) -> tuple[float, float, float]:
    p = landmarks[idx]
    return p.x, p.y, p.z


def _dist(a: tuple[float, ...], b: tuple[float, ...]) -> float:
    return float(np.hypot(a[0] - b[0], a[1] - b[1]))


def _finger_extended(landmarks, tip: int, pip: int) -> bool:
    return _lm(landmarks, tip)[1] < _lm(landmarks, pip)[1]


def _pinching(landmarks) -> bool:
    return _dist(_lm(landmarks, THUMB_TIP), _lm(landmarks, INDEX_TIP)) < PINCH_ON


def _pinch_released(landmarks) -> bool:
    return _dist(_lm(landmarks, THUMB_TIP), _lm(landmarks, INDEX_TIP)) > PINCH_OFF


def _two_fingers_up(landmarks) -> bool:
    return (
        _finger_extended(landmarks, INDEX_TIP, INDEX_PIP)
        and _finger_extended(landmarks, MIDDLE_TIP, MIDDLE_PIP)
        and not _finger_extended(landmarks, RING_TIP, RING_PIP)
        and not _finger_extended(landmarks, PINKY_TIP, PINKY_PIP)
    )


def _open_palm(landmarks) -> bool:
    return all(
        _finger_extended(landmarks, tip, pip)
        for tip, pip in ((INDEX_TIP, INDEX_PIP), (MIDDLE_TIP, MIDDLE_PIP), (RING_TIP, RING_PIP), (PINKY_TIP, PINKY_PIP))
    )


def _thumbs_up(landmarks) -> bool:
    thumb_tip = _lm(landmarks, THUMB_TIP)
    wrist = _lm(landmarks, WRIST)
    fingers_down = all(
        not _finger_extended(landmarks, tip, pip)
        for tip, pip in ((INDEX_TIP, INDEX_PIP), (MIDDLE_TIP, MIDDLE_PIP), (RING_TIP, RING_PIP), (PINKY_TIP, PINKY_PIP))
    )
    return fingers_down and thumb_tip[1] < wrist[1] - 0.05


def _map_to_canvas(landmarks, width: int, height: int) -> tuple[int, int]:
    x, y, _ = _lm(landmarks, INDEX_TIP)
    # Mirror horizontal so moving hand right moves cursor right (selfie-style webcam).
    px = int(np.clip((1.0 - x) * width, 0, width - 1))
    py = int(np.clip(y * height, 0, height - 1))
    return px, py


def _smooth_point(gs: GestureState, pt: tuple[int, int], alpha: float = 0.35) -> tuple[int, int]:
    if gs.smoothed is None:
        gs.smoothed = (float(pt[0]), float(pt[1]))
    else:
        gs.smoothed = (
            gs.smoothed[0] * (1 - alpha) + pt[0] * alpha,
            gs.smoothed[1] * (1 - alpha) + pt[1] * alpha,
        )
    return int(gs.smoothed[0]), int(gs.smoothed[1])


def _commit_stroke(canvas: CanvasState, pts: list[tuple[int, int]]) -> None:
    if len(pts) < 2:
        return
    from screen_canvas import display_to_image

    img_pts = [list(display_to_image(p, canvas)) for p in pts]
    canvas.annotations.append(Annotation("freehand", img_pts, list(canvas.color)))


def _draw_hand_preview(frame: np.ndarray, results) -> np.ndarray:
    mp_draw = mp.solutions.drawing_utils
    mp_hands = mp.solutions.hands
    if results.multi_hand_landmarks:
        for hand_lms in results.multi_hand_landmarks:
            mp_draw.draw_landmarks(
                frame,
                hand_lms,
                mp_hands.HAND_CONNECTIONS,
                mp_draw.DrawingSpec(color=(0, 255, 120), thickness=2, circle_radius=2),
                mp_draw.DrawingSpec(color=(0, 180, 255), thickness=2),
            )
    return frame


def _open_webcam(index: int) -> cv2.VideoCapture:
    """Open webcam; on Windows prefer DirectShow for reliable preview."""
    import sys

    backends: list[int | None] = []
    if sys.platform == "win32":
        backends.extend([cv2.CAP_DSHOW, cv2.CAP_MSMF, None])
    else:
        backends.append(None)

    for backend in backends:
        cap = cv2.VideoCapture(index, backend) if backend is not None else cv2.VideoCapture(index)
        if cap.isOpened():
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
            return cap
        cap.release()
    return cv2.VideoCapture(index)


def run_gesture_canvas(
    monitor_index: int = 0, camera_index: int | str = 0
) -> tuple[Path, list[dict], dict] | None:
    print(HELP)
    base, screen_size = capture_monitor(monitor_index)
    display, scale = fit_to_window(base)
    canvas = CanvasState(base=base, display=display.copy(), scale=scale)
    gs = GestureState()

    try:
        cam_idx, cam_label = resolve_camera_index(camera_index)
    except RuntimeError as e:
        raise RuntimeError(str(e)) from e
    print(f"[vision2agent] Webcam: {cam_label} (index {cam_idx})")

    cap = _open_webcam(cam_idx)
    if not cap.isOpened():
        raise RuntimeError(
            f"Cannot open webcam index {cam_idx}. Run: python scripts/check-camera.py"
        )

    hands = mp.solutions.hands.Hands(
        static_image_mode=False,
        max_num_hands=1,
        model_complexity=1,
        min_detection_confidence=0.6,
        min_tracking_confidence=0.5,
    )

    colors = [(0, 0, 255), (0, 200, 0), (255, 120, 0), (0, 220, 255)]
    color_idx = 0
    window = "vision2agent — Hand Gesture Canvas"
    cam_window = f"vision2agent - {cam_label}"

    cv2.namedWindow(window, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(window, display.shape[1], display.shape[0])

    submitted = False
    cancelled = False

    while True:
        ok, frame = cap.read()
        if not ok:
            gs.status = "Webcam read failed"
            continue

        frame = cv2.flip(frame, 1)
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        results = hands.process(rgb)
        h, w = canvas.display.shape[:2]
        now = time.time()

        if results.multi_hand_landmarks:
            landmarks = results.multi_hand_landmarks[0].landmark
            pt = _smooth_point(gs, _map_to_canvas(landmarks, w, h))
            gs.cursor = pt

            if _thumbs_up(landmarks):
                if gs.thumbs_up_since is None:
                    gs.thumbs_up_since = now
                elif now - gs.thumbs_up_since >= 1.5:
                    submitted = True
                    gs.status = "Submitting (thumbs up)..."
                    break
            else:
                gs.thumbs_up_since = None

            if now - gs.last_gesture_at > GESTURE_COOLDOWN:
                if _two_fingers_up(landmarks):
                    if canvas.annotations:
                        canvas.annotations.pop()
                        redraw(canvas)
                    gs.last_gesture_at = now
                    gs.status = "Undo"
                elif _open_palm(landmarks) and not _pinching(landmarks):
                    color_idx = (color_idx + 1) % len(colors)
                    canvas.color = colors[color_idx]
                    gs.last_gesture_at = now
                    gs.status = f"Color -> {canvas.color}"

            if _pinching(landmarks):
                if not gs.pinch_active:
                    gs.pinch_active = True
                    gs.drawing_stroke = [pt]
                else:
                    gs.drawing_stroke.append(pt)
                    if len(gs.drawing_stroke) > 1:
                        cv2.line(canvas.display, gs.drawing_stroke[-2], gs.drawing_stroke[-1], canvas.color, canvas.thickness)
                gs.status = "Drawing (pinch)"
            elif gs.pinch_active and _pinch_released(landmarks):
                gs.pinch_active = False
                _commit_stroke(canvas, gs.drawing_stroke)
                gs.drawing_stroke = []
                redraw(canvas)
                gs.status = "Stroke saved"
            else:
                gs.status = "Pointing — pinch to draw"
        else:
            gs.cursor = None
            gs.smoothed = None
            gs.status = "No hand detected"

        hud = render_hud(canvas)
        if gs.cursor:
            cv2.circle(hud, gs.cursor, 10, (255, 255, 255), 2)
            cv2.circle(hud, gs.cursor, 6, canvas.color, -1)
        cv2.putText(
            hud,
            gs.status,
            (10, hud.shape[0] - 12),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            (30, 30, 30),
            3,
            cv2.LINE_AA,
        )
        cv2.putText(
            hud,
            gs.status,
            (10, hud.shape[0] - 12),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            (240, 240, 240),
            1,
            cv2.LINE_AA,
        )
        cv2.imshow(window, hud)

        preview = _draw_hand_preview(frame, results)
        cv2.imshow(cam_window, preview)

        key = cv2.waitKey(1) & 0xFF
        if key == 27:
            cancelled = True
            break
        if key in (13, 10):
            submitted = True
            break

    cap.release()
    hands.close()
    cv2.destroyAllWindows()

    if cancelled:
        return None

    if gs.pinch_active and gs.drawing_stroke:
        _commit_stroke(canvas, gs.drawing_stroke)

    tmp = Path(tempfile.gettempdir()) / f"vision2agent-gesture-{int(cv2.getTickCount())}.png"
    export_annotated(canvas, tmp)
    return tmp, [a.to_dict() for a in canvas.annotations], screen_size
