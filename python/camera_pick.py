"""Pick the right webcam index on Windows (skip OBS / virtual cams)."""

from __future__ import annotations

import re
import sys

import cv2

VIRTUAL_CAM_RE = re.compile(
    r"avatar|virtual|obs|snap|manycam|nvidia broadcast|droidcam|"
    r"epoccam|iriun|camo|mmhmm|xsplit|lenovo avatar",
    re.I,
)

INTEGRATED_RE = re.compile(r"integrated|built-?in|hd camera|fhd|720p|1080p", re.I)


def is_virtual_name(name: str) -> bool:
    return bool(VIRTUAL_CAM_RE.search(name or ""))


def list_camera_names() -> list[str]:
    """DirectShow device names on Windows (index matches OpenCV DSHOW order)."""
    if sys.platform != "win32":
        return []
    try:
        from pygrabber.dshow_graph import FilterGraph

        return list(FilterGraph().get_input_devices())
    except Exception:
        return []


def _probe_index(index: int) -> bool:
    backends: list[int] = []
    if sys.platform == "win32":
        backends.extend([cv2.CAP_DSHOW, cv2.CAP_MSMF])
    else:
        backends.append(0)
    for backend in backends:
        cap = cv2.VideoCapture(index, backend) if backend else cv2.VideoCapture(index)
        if not cap.isOpened():
            cap.release()
            continue
        ret, frame = cap.read()
        cap.release()
        if ret and frame is not None:
            return True
    return False


def resolve_camera_index(preferred: int | str = 0) -> tuple[int, str]:
    """
    Return (index, label). `preferred` may be an index or substring like 'integrated'.
    Never auto-picks OBS/virtual cams when integrated is requested.
    """
    names = list_camera_names()

    if isinstance(preferred, int) and _probe_index(preferred):
        label = names[preferred] if preferred < len(names) else f"Camera {preferred}"
        return preferred, label

    if isinstance(preferred, str) and preferred.isdigit() and _probe_index(int(preferred)):
        idx = int(preferred)
        label = names[idx] if idx < len(names) else f"Camera {idx}"
        return idx, label

    want_integrated = preferred in (0, "0") or (
        isinstance(preferred, str) and "integrat" in preferred.lower()
    )

    if names:
        if isinstance(preferred, str) and not preferred.isdigit() and not want_integrated:
            key = preferred.lower()
            for i, name in enumerate(names):
                if key in name.lower() and _probe_index(i):
                    return i, name

        # Prefer real webcams (skip virtual) — matches "integrated" default
        candidates: list[tuple[int, str, int]] = []
        for i, name in enumerate(names):
            if is_virtual_name(name):
                continue
            if not _probe_index(i):
                continue
            score = 100 if INTEGRATED_RE.search(name) else 10
            candidates.append((score, i, name))
        if candidates:
            candidates.sort(reverse=True)
            _, idx, label = candidates[0]
            return idx, label

        if want_integrated:
            for i, name in enumerate(names):
                if INTEGRATED_RE.search(name) or "integrat" in name.lower():
                    raise RuntimeError(
                        f'"{name}" is at index {i} but is busy.\n'
                        "  1) Stop npm run browser-gesture (Ctrl+C) and close the 127.0.0.1:9742 tab\n"
                        "  2) Quit OBS (or disable OBS Virtual Camera)\n"
                        "  3) Run npm run check-camera again — [0] should show OK\n"
                        "  4) Then: npm run gesture"
                    )

        # Last resort: any working camera (user may have only virtual)
        for i, name in enumerate(names):
            if _probe_index(i):
                print(
                    f"[vision2agent] Warning: using {name!r} (index {i}) — "
                    "close OBS Virtual Camera if you want Integrated."
                )
                return i, name

    for i in (0, 1, 2, 3, 4):
        if _probe_index(i):
            label = names[i] if i < len(names) else f"Camera {i}"
            return i, label

    return 0, names[0] if names else "Camera 0"
