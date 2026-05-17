"""Quick webcam probe — run: python scripts/check-camera.py"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

try:
    import cv2
    from camera_pick import list_camera_names, resolve_camera_index
except ImportError as e:
    print("Install deps: pip install -r python/requirements.txt")
    print(e)
    sys.exit(1)

names = list_camera_names()
if names:
    print("DirectShow cameras (index = OpenCV index):\n")
    for i, name in enumerate(names):
        print(f"  [{i}] {name}")
    print()
else:
    print("Could not list camera names (install pygrabber on Windows).\n")

print("Probing frames...\n")
for index in range(5):
    cap = cv2.VideoCapture(index, cv2.CAP_DSHOW if sys.platform == "win32" else 0)
    ok = cap.isOpened()
    frame_ok = False
    if ok:
        ret, _ = cap.read()
        frame_ok = bool(ret)
    label = names[index] if index < len(names) else "?"
    print(f"  [{index}] {label}: {'OK' if frame_ok else 'closed/fail'}")
    cap.release()

try:
    idx, label = resolve_camera_index("integrated")
    print(f"\nRecommended for npm run gesture: index {idx} ({label})")
except RuntimeError as e:
    print(f"\nIntegrated camera not available:\n  {e}")
    print("\nIf OBS preview works but Integrated does not, quit OBS / browser camera, then retry.")
    sys.exit(1)
print("Override: npm run gesture -- --camera 0   (or --camera 1)")
