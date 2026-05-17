"""OpenCV screen capture + annotation UI."""

from __future__ import annotations

import tempfile
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from typing import Callable

import cv2
import mss
import numpy as np


class DrawTool(str, Enum):
    FREEHAND = "freehand"
    RECT = "rect"
    CIRCLE = "circle"
    ARROW = "arrow"
    TEXT = "text"


@dataclass
class Annotation:
    type: str
    points: list[list[int]]
    color: list[int]
    label: str | None = None

    def to_dict(self) -> dict:
        return {
            "type": self.type,
            "points": self.points,
            "color": self.color,
            "label": self.label,
        }


@dataclass
class CanvasState:
    base: np.ndarray
    display: np.ndarray
    scale: float
    offset: tuple[int, int] = (0, 0)
    tool: DrawTool = DrawTool.FREEHAND
    color: tuple[int, int, int] = (0, 0, 255)
    thickness: int = 3
    drawing: bool = False
    start_pt: tuple[int, int] | None = None
    current_pts: list[tuple[int, int]] = field(default_factory=list)
    annotations: list[Annotation] = field(default_factory=list)
    cancelled: bool = False
    submitted: bool = False


HELP = """
vision2agent — Screen Canvas
  1/2/3/4/5  — freehand / rect / circle / arrow / text
  c          — cycle color (red, green, blue, yellow)
  +/-        — brush thickness
  u          — undo last annotation
  Enter      — submit to agent
  Esc        — cancel session
"""


def capture_monitor(monitor_index: int) -> tuple[np.ndarray, dict]:
    with mss.mss() as sct:
        monitors = sct.monitors
        # monitors[0] is virtual full desktop; 1+ are physical
        idx = monitor_index + 1
        if idx >= len(monitors):
            idx = 1
        mon = monitors[idx]
        shot = sct.grab(mon)
        frame = np.array(shot)
        frame = cv2.cvtColor(frame, cv2.COLOR_BGRA2BGR)
        size = {"width": mon["width"], "height": mon["height"]}
        return frame, size


def fit_to_window(frame: np.ndarray, max_w: int = 1600, max_h: int = 900) -> tuple[np.ndarray, float]:
    h, w = frame.shape[:2]
    scale = min(max_w / w, max_h / h, 1.0)
    if scale < 1.0:
        new_w, new_h = int(w * scale), int(h * scale)
        display = cv2.resize(frame, (new_w, new_h), interpolation=cv2.INTER_AREA)
    else:
        display = frame.copy()
        scale = 1.0
    return display, scale


def display_to_image(pt: tuple[int, int], state: CanvasState) -> tuple[int, int]:
    x = int(pt[0] / state.scale)
    y = int(pt[1] / state.scale)
    return x, y


def redraw(state: CanvasState) -> None:
    state.display = cv2.resize(
        state.base,
        (state.display.shape[1], state.display.shape[0]),
        interpolation=cv2.INTER_AREA if state.scale < 1 else cv2.INTER_LINEAR,
    )
    for ann in state.annotations:
        _draw_annotation(state.display, ann, state.scale)


def _draw_annotation(canvas: np.ndarray, ann: Annotation, scale: float) -> None:
    color = tuple(ann.color)
    pts = [(int(p[0] * scale), int(p[1] * scale)) for p in ann.points]
    t = max(2, int(3 * scale))
    if ann.type == "freehand" and len(pts) > 1:
        for i in range(1, len(pts)):
            cv2.line(canvas, pts[i - 1], pts[i], color, t)
    elif ann.type == "rect" and len(pts) >= 2:
        cv2.rectangle(canvas, pts[0], pts[1], color, t)
    elif ann.type == "circle" and len(pts) >= 2:
        r = int(np.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]))
        cv2.circle(canvas, pts[0], r, color, t)
    elif ann.type == "arrow" and len(pts) >= 2:
        cv2.arrowedLine(canvas, pts[0], pts[1], color, t, tipLength=0.2)
    elif ann.type == "text" and pts:
        cv2.putText(
            canvas,
            ann.label or "note",
            pts[0],
            cv2.FONT_HERSHEY_SIMPLEX,
            0.7 * scale + 0.3,
            color,
            max(1, int(2 * scale)),
            cv2.LINE_AA,
        )


def on_mouse(event: int, x: int, y: int, flags: int, state: CanvasState | None) -> None:
    if state is None:
        return
    if event == cv2.EVENT_LBUTTONDOWN:
        state.drawing = True
        state.start_pt = (x, y)
        state.current_pts = [(x, y)]
    elif event == cv2.EVENT_MOUSEMOVE and state.drawing:
        if state.tool == DrawTool.FREEHAND:
            state.current_pts.append((x, y))
            if len(state.current_pts) > 1:
                p1, p2 = state.current_pts[-2], state.current_pts[-1]
                cv2.line(state.display, p1, p2, state.color, state.thickness)
        else:
            redraw(state)
            _preview_shape(state, (x, y))
    elif event == cv2.EVENT_LBUTTONUP and state.drawing:
        state.drawing = False
        end = (x, y)
        img_start = display_to_image(state.start_pt or end, state)
        img_end = display_to_image(end, state)

        if state.tool == DrawTool.FREEHAND:
            img_pts = [list(display_to_image(p, state)) for p in state.current_pts]
            ann = Annotation("freehand", img_pts, list(state.color))
        elif state.tool == DrawTool.RECT:
            ann = Annotation("rect", [list(img_start), list(img_end)], list(state.color))
        elif state.tool == DrawTool.CIRCLE:
            ann = Annotation("circle", [list(img_start), list(img_end)], list(state.color))
        elif state.tool == DrawTool.ARROW:
            ann = Annotation("arrow", [list(img_start), list(img_end)], list(state.color))
        else:
            ann = Annotation("text", [list(img_start)], list(state.color), label="change this")

        state.annotations.append(ann)
        redraw(state)
        state.current_pts = []
        state.start_pt = None


def _preview_shape(state: CanvasState, end: tuple[int, int]) -> None:
    if not state.start_pt:
        return
    color = state.color
    t = state.thickness
    s, e = state.start_pt, end
    if state.tool == DrawTool.RECT:
        cv2.rectangle(state.display, s, e, color, t)
    elif state.tool == DrawTool.CIRCLE:
        r = int(np.hypot(e[0] - s[0], e[1] - s[1]))
        cv2.circle(state.display, s, r, color, t)
    elif state.tool == DrawTool.ARROW:
        cv2.arrowedLine(state.display, s, e, color, t, tipLength=0.2)


def render_hud(state: CanvasState) -> np.ndarray:
    hud = state.display.copy()
    lines = [
        f"Tool: {state.tool.value}  |  Color: {state.color}  |  Thickness: {state.thickness}",
        "Enter=submit  Esc=cancel  u=undo  1-5=tools  c=color",
    ]
    for i, line in enumerate(lines):
        cv2.putText(hud, line, (10, 24 + i * 22), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (20, 20, 20), 3, cv2.LINE_AA)
        cv2.putText(hud, line, (10, 24 + i * 22), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (240, 240, 240), 1, cv2.LINE_AA)
    return hud


def export_annotated(state: CanvasState, out_path: Path) -> None:
    canvas = state.base.copy()
    for ann in state.annotations:
        _draw_annotation(canvas, ann, scale=1.0)
    cv2.imwrite(str(out_path), canvas)


def run_screen_canvas(monitor_index: int = 0) -> tuple[Path, list[dict], dict] | None:
    print(HELP)
    base, screen_size = capture_monitor(monitor_index)
    display, scale = fit_to_window(base)
    state = CanvasState(base=base, display=display.copy(), scale=scale)

    window = "vision2agent — Screen Canvas"
    cv2.namedWindow(window, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(window, display.shape[1], display.shape[0])
    cv2.setMouseCallback(window, on_mouse, state)

    colors = [(0, 0, 255), (0, 200, 0), (255, 120, 0), (0, 220, 255)]
    color_idx = 0

    while True:
        cv2.imshow(window, render_hud(state))
        key = cv2.waitKey(16) & 0xFF

        if key == 27:  # Esc
            state.cancelled = True
            cv2.destroyAllWindows()
            return None
        if key in (13, 10):  # Enter
            state.submitted = True
            break
        if key == ord("u") and state.annotations:
            state.annotations.pop()
            redraw(state)
        if key == ord("c"):
            color_idx = (color_idx + 1) % len(colors)
            state.color = colors[color_idx]
        if key == ord("+") or key == ord("="):
            state.thickness = min(12, state.thickness + 1)
        if key == ord("-"):
            state.thickness = max(1, state.thickness - 1)
        if key == ord("1"):
            state.tool = DrawTool.FREEHAND
        if key == ord("2"):
            state.tool = DrawTool.RECT
        if key == ord("3"):
            state.tool = DrawTool.CIRCLE
        if key == ord("4"):
            state.tool = DrawTool.ARROW
        if key == ord("5"):
            state.tool = DrawTool.TEXT

    cv2.destroyAllWindows()

    tmp = Path(tempfile.gettempdir()) / f"vision2agent-{int(cv2.getTickCount())}.png"
    export_annotated(state, tmp)
    return tmp, [a.to_dict() for a in state.annotations], screen_size
