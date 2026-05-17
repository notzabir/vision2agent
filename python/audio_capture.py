"""Microphone recording + speech-to-text."""

from __future__ import annotations

import tempfile
import threading
import time
import wave
from pathlib import Path

import numpy as np
import sounddevice as sd
import speech_recognition as sr


SAMPLE_RATE = 16000
CHANNELS = 1


def _save_wav(path: Path, audio: np.ndarray, sample_rate: int = SAMPLE_RATE) -> None:
    audio_int16 = np.clip(audio * 32767, -32768, 32767).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(CHANNELS)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(audio_int16.tobytes())


def transcribe_wav(path: Path) -> str:
    recognizer = sr.Recognizer()
    with sr.AudioFile(str(path)) as source:
        audio = recognizer.record(source)
    try:
        return recognizer.recognize_google(audio)
    except sr.UnknownValueError:
        return "(no speech detected)"
    except sr.RequestError as exc:
        return f"(transcription unavailable: {exc})"


def record_with_ui(max_seconds: int = 120) -> Path:
    """Console-driven: Enter starts, Enter again stops."""
    print("\nvision2agent — Audio")
    print("  Press Enter to start, speak, then Enter again to stop.")
    print(f"  Max length: {max_seconds}s\n")
    input("  [Enter] to start recording...")

    stop = threading.Event()

    def wait_for_stop():
        input()
        stop.set()

    threading.Thread(target=wait_for_stop, daemon=True).start()

    print("  ● Recording...")
    chunk_sec = 0.25
    chunks: list[np.ndarray] = []
    start = time.time()

    while not stop.is_set() and time.time() - start < max_seconds:
        block = sd.rec(
            int(chunk_sec * SAMPLE_RATE),
            samplerate=SAMPLE_RATE,
            channels=CHANNELS,
            dtype="float32",
        )
        sd.wait()
        chunks.append(block.flatten())

    if not chunks:
        raise RuntimeError("No audio captured")

    audio = np.concatenate(chunks)
    out = Path(tempfile.gettempdir()) / f"vision2agent-audio-{int(time.time())}.wav"
    _save_wav(out, audio)
    print(f"  Saved: {out}")
    return out


def record_and_transcribe(max_seconds: int = 120) -> tuple[Path, str]:
    path = record_with_ui(max_seconds)
    print("  Transcribing...")
    text = transcribe_wav(path)
    print(f"  Transcript: {text}\n")
    return path, text
