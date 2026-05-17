#!/usr/bin/env python3
"""vision2agent Python worker — OpenCV screen canvas + audio capture."""

from __future__ import annotations

import argparse
import base64
import json
import sys
import tempfile
import wave
from datetime import datetime, timezone
from pathlib import Path

import requests

from screen_canvas import run_screen_canvas
from hand_gesture_canvas import run_gesture_canvas
from audio_capture import record_and_transcribe


def post_state(bridge_port: int, payload: dict) -> None:
    url = f"http://127.0.0.1:{bridge_port}/submit"
    resp = requests.post(url, json=payload, timeout=10)
    resp.raise_for_status()


def post_cancel(bridge_port: int) -> None:
    try:
        requests.post(f"http://127.0.0.1:{bridge_port}/cancel", timeout=5)
    except Exception:
        pass


def image_to_base64(path: Path) -> str:
    data = path.read_bytes()
    return base64.b64encode(data).decode("ascii")


def main() -> int:
    parser = argparse.ArgumentParser(description="vision2agent worker")
    parser.add_argument(
        "--mode",
        choices=["screen", "audio", "multimodal", "gesture"],
        required=True,
    )
    parser.add_argument("--bridge-port", type=int, default=9750)
    parser.add_argument("--monitor", type=int, default=0)
    parser.add_argument(
        "--camera",
        default="integrated",
        help="Webcam index (0,1,…) or name substring (integrated, obs, …). Default: integrated",
    )
    parser.add_argument("--audio-seconds", type=int, default=120)
    args = parser.parse_args()

    bridge_port = args.bridge_port
    timestamp = datetime.now(timezone.utc).isoformat()

    try:
        if args.mode == "audio":
            audio_path, transcript = record_and_transcribe(max_seconds=args.audio_seconds)
            payload = {
                "timestamp": timestamp,
                "mode": "audio",
                "audioPath": str(audio_path),
                "transcript": transcript,
            }
            post_state(bridge_port, payload)
            return 0

        if args.mode == "gesture":
            cam_arg: int | str = int(args.camera) if str(args.camera).isdigit() else args.camera
            result = run_gesture_canvas(monitor_index=args.monitor, camera_index=cam_arg)
        else:
            result = run_screen_canvas(monitor_index=args.monitor)
        if result is None:
            post_cancel(bridge_port)
            return 1

        annotated_path, annotations, screen_size = result
        payload = {
            "timestamp": timestamp,
            "mode": args.mode,
            "annotatedScreenshot": f"data:image/png;base64,{image_to_base64(annotated_path)}",
            "annotations": annotations,
            "screenSize": screen_size,
        }

        if args.mode == "multimodal":
            print("[vision2agent] Record voice instruction after annotating (Space=start/stop, Enter=done)...")
            audio_path, transcript = record_and_transcribe(max_seconds=args.audio_seconds)
            payload["audioPath"] = str(audio_path)
            payload["transcript"] = transcript

        post_state(bridge_port, payload)
        return 0

    except KeyboardInterrupt:
        post_cancel(bridge_port)
        return 130
    except Exception as exc:
        print(f"[vision2agent] Error: {exc}", file=sys.stderr)
        post_cancel(bridge_port)
        return 1


if __name__ == "__main__":
    sys.exit(main())
