#!/usr/bin/env python3
"""Bluebox macOS CoreAudio Live Duplex Audio Bridge.

Provides two general-purpose subcommands for local CoreAudio telephony and
virtual-cable routing (e.g. BlackHole 2ch + Apple Continuity / FaceTime):

  - `play`: Play WAV bytes (from stdin or `--wav`), synthesized `--text`, or
    `--dtmf` tones onto a CoreAudio output device (default: "BlackHole 2ch")
    with optional live `--monitor-device` output and a 150 ms silence tail.
  - `duplex`: Full live bidirectional bridge that captures caller audio via
    `bluebox-audio-tap` (or a CoreAudio `--input-device` for loopback tests),
    runs 30 ms RMS VAD with automatic RX drain while speaking, transcribes
    utterances via Bluebox STT (`phonon-2`), forwards turns to Chat Relay or
    JSONL stdout/stdin, and synthesizes replies onto the virtual mic.
  - `devices`: List available CoreAudio devices as JSON.
"""

from __future__ import annotations

import argparse
from collections import deque
import io
import json
import math
import os
from pathlib import Path
import queue
import re
import signal
import struct
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from typing import Any

import numpy as np

try:
    import sounddevice as sd
except ImportError as exc:  # pragma: no cover - runtime guard
    sd = None  # type: ignore[assignment]
    _SD_IMPORT_ERROR: Exception | None = exc
else:
    _SD_IMPORT_ERROR = None

DEFAULT_BLUEBOX_URL = os.environ.get("BLUEBOX_URL", "http://127.0.0.1:4290")
DEFAULT_OUTPUT_DEVICE = "BlackHole 2ch"
DEFAULT_TAP_PROCESSES = "Phone,FaceTime,avconferenced,callservicesd"
DEFAULT_SAMPLE_RATE = 48000
DEFAULT_TAIL_MS = 150.0
DEFAULT_VOICE_ID = "af_heart"
DEFAULT_STT_MODEL = "phonon-2"
CARTESIA_VERSION = "2026-08-14"
MAX_HTTP_RESPONSE_BYTES = 20 * 1024 * 1024
MAX_HISTORY_ENTRIES = 40
MAX_TAP_ERR_LINES = 50
MAX_CONCURRENT_RELAY_THREADS = 4

DTMF_FREQS: dict[str, tuple[float, float]] = {
    "1": (697.0, 1209.0),
    "2": (697.0, 1336.0),
    "3": (697.0, 1477.0),
    "4": (770.0, 1209.0),
    "5": (770.0, 1336.0),
    "6": (770.0, 1477.0),
    "7": (852.0, 1209.0),
    "8": (852.0, 1336.0),
    "9": (852.0, 1477.0),
    "*": (941.0, 1209.0),
    "0": (941.0, 1336.0),
    "#": (941.0, 1477.0),
}

_STDOUT_LOCK = threading.Lock()
_JSONL_STREAM: Any = None


def _isolate_jsonl_stdout() -> None:
    """Duplicate fd 1 for JSONL events and route stray C-library stdout (e.g. PortAudio) to stderr."""
    global _JSONL_STREAM
    if _JSONL_STREAM is not None:
        return
    try:
        dup_fd = os.dup(1)
        os.dup2(2, 1)
        _JSONL_STREAM = os.fdopen(dup_fd, "w", encoding="utf-8", buffering=1)
    except OSError:
        _JSONL_STREAM = sys.stdout


def emit_event(payload: dict[str, Any]) -> None:
    line = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    target = _JSONL_STREAM if _JSONL_STREAM is not None else sys.stdout
    with _STDOUT_LOCK:
        target.write(line + "\n")
        target.flush()


def require_sounddevice() -> Any:
    if sd is None:
        raise RuntimeError(
            f"sounddevice is required for CoreAudio playback/capture ({_SD_IMPORT_ERROR}). "
            "Run with Bluebox's Python venv (~/.bluebox/venv/bin/python)."
        )
    return sd


def resolve_device(query: str, *, need_input: bool = False, need_output: bool = False) -> tuple[int, dict[str, Any]]:
    audio = require_sounddevice()
    target = query.strip()
    if target.lower() == "default":
        info = audio.query_devices(kind="input" if need_input else "output")
        return int(info["index"]), info
    devices = list(audio.query_devices())

    def matches_direction(dev: dict[str, Any]) -> bool:
        if need_input and int(dev.get("max_input_channels", 0)) <= 0:
            return False
        if need_output and int(dev.get("max_output_channels", 0)) <= 0:
            return False
        return True

    if target.isdigit():
        idx = int(target)
        if 0 <= idx < len(devices) and matches_direction(devices[idx]):
            return idx, devices[idx]

    # Exact case-sensitive match
    for idx, dev in enumerate(devices):
        if matches_direction(dev) and str(dev.get("name", "")) == target:
            return idx, dev

    # Exact case-insensitive match
    low = target.lower()
    for idx, dev in enumerate(devices):
        if matches_direction(dev) and str(dev.get("name", "")).lower() == low:
            return idx, dev

    # Substring fallback
    for idx, dev in enumerate(devices):
        if matches_direction(dev) and low in str(dev.get("name", "")).lower():
            return idx, dev

    avail = [
        f"{i}:{d.get('name')} (in={d.get('max_input_channels')},out={d.get('max_output_channels')})"
        for i, d in enumerate(devices)
        if matches_direction(d)
    ]
    kind = "input" if need_input else "output" if need_output else "audio"
    raise RuntimeError(f"CoreAudio {kind} device not found: {query!r}. Available: {', '.join(avail) or 'none'}")


def resample_f32(samples: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    if src_rate == dst_rate or arr.size == 0:
        return arr
    try:
        from scipy.signal import resample_poly

        g = math.gcd(int(src_rate), int(dst_rate))
        up = int(dst_rate) // g
        down = int(src_rate) // g
        return np.asarray(resample_poly(arr, up, down), dtype=np.float32)
    except Exception:
        target_len = max(1, int(round(arr.size * float(dst_rate) / float(src_rate))))
        x_old = np.linspace(0.0, 1.0, num=arr.size, endpoint=False, dtype=np.float64)
        x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False, dtype=np.float64)
        return np.interp(x_new, x_old, arr.astype(np.float64)).astype(np.float32)


def decode_wav_bytes(raw: bytes) -> tuple[np.ndarray, int]:
    if not raw:
        return np.zeros(0, dtype=np.float32), DEFAULT_SAMPLE_RATE
    if raw[:4] == b"RIFF":
        try:
            with wave.open(io.BytesIO(raw), "rb") as wf:
                sr = int(wf.getframerate())
                channels = int(wf.getnchannels())
                width = int(wf.getsampwidth())
                frames = wf.readframes(wf.getnframes())
            if width == 2:
                arr = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0
            elif width == 4:
                arr = np.frombuffer(frames, dtype="<i4").astype(np.float32) / 2147483648.0
            elif width == 1:
                arr = (np.frombuffer(frames, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
            else:
                raise ValueError(f"Unsupported WAV sample width: {width}")
            if channels > 1:
                arr = arr.reshape(-1, channels).mean(axis=1)
            return np.asarray(arr, dtype=np.float32), sr
        except Exception:
            pass
    try:
        import soundfile as sf

        arr, sr = sf.read(io.BytesIO(raw), dtype="float32", always_2d=False)
        if arr.ndim > 1:
            arr = arr.mean(axis=1)
        return np.asarray(arr, dtype=np.float32), int(sr)
    except Exception as exc:
        raise RuntimeError(f"Failed to decode audio WAV bytes: {exc}") from exc


def encode_wav_pcm16(samples: np.ndarray, sample_rate: int) -> bytes:
    clipped = np.clip(np.asarray(samples, dtype=np.float32).reshape(-1), -1.0, 1.0)
    pcm16 = np.round(clipped * 32767.0).astype("<i2").tobytes()
    channels = 1
    bits_per_sample = 16
    block_align = channels * (bits_per_sample // 8)
    byte_rate = sample_rate * block_align
    data_size = len(pcm16)
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + data_size,
        b"WAVE",
        b"fmt ",
        16,
        1,
        channels,
        sample_rate,
        byte_rate,
        block_align,
        bits_per_sample,
        b"data",
        data_size,
    )
    return header + pcm16


def append_silence_tail(samples: np.ndarray, sample_rate: int, tail_ms: float = DEFAULT_TAIL_MS) -> np.ndarray:
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    if tail_ms <= 0.0:
        return arr
    pad = int(round(sample_rate * (tail_ms / 1000.0)))
    if pad <= 0:
        return arr
    return np.concatenate([arr, np.zeros(pad, dtype=np.float32)])


def generate_dtmf_f32(
    digits: str,
    sample_rate: int = DEFAULT_SAMPLE_RATE,
    tone_ms: float = 120.0,
    pause_ms: float = 60.0,
) -> np.ndarray:
    if not re.fullmatch(r"[0-9*#,]+", digits):
        raise ValueError("DTMF digits may contain only 0-9, *, #, and comma pauses")
    chunks: list[np.ndarray] = []
    tone_n = max(1, int(round(sample_rate * (tone_ms / 1000.0))))
    pause_n = max(1, int(round(sample_rate * (pause_ms / 1000.0))))
    comma_n = max(1, int(round(sample_rate * 0.5)))
    fade_n = min(int(round(sample_rate * 0.005)), tone_n // 4)
    t = np.arange(tone_n, dtype=np.float32) / float(sample_rate)

    for ch in digits:
        if ch == ",":
            chunks.append(np.zeros(comma_n, dtype=np.float32))
            continue
        f_low, f_high = DTMF_FREQS[ch]
        tone = (0.28 * np.sin(2.0 * np.pi * f_low * t) + 0.28 * np.sin(2.0 * np.pi * f_high * t)).astype(np.float32)
        if fade_n > 0:
            ramp = np.linspace(0.0, 1.0, fade_n, dtype=np.float32)
            tone[:fade_n] *= ramp
            tone[-fade_n:] *= ramp[::-1]
        chunks.append(tone)
        chunks.append(np.zeros(pause_n, dtype=np.float32))
    return np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)


def _adapt_channels(mono: np.ndarray, channels: int) -> np.ndarray:
    arr = np.asarray(mono, dtype=np.float32).reshape(-1)
    if channels <= 1:
        return arr[:, None]
    return np.repeat(arr[:, None], channels, axis=1)


def _stream_to_device(
    samples_mono: np.ndarray,
    sample_rate: int,
    device_idx: int,
    device_info: dict[str, Any],
    stop_event: threading.Event | None = None,
    start_barrier: threading.Barrier | None = None,
) -> None:
    audio = require_sounddevice()
    max_ch = max(1, int(device_info.get("max_output_channels", 1)))
    out_channels = min(2, max_ch)
    buf = _adapt_channels(np.clip(samples_mono, -1.0, 1.0), out_channels)
    chunk_frames = max(256, int(round(sample_rate * 0.02)))  # 20 ms chunks

    if start_barrier is not None:
        try:
            start_barrier.wait(timeout=2.0)
        except threading.BrokenBarrierError:
            pass

    with audio.OutputStream(
        device=device_idx,
        samplerate=sample_rate,
        channels=out_channels,
        dtype="float32",
    ) as stream:
        for offset in range(0, len(buf), chunk_frames):
            if stop_event is not None and stop_event.is_set():
                break
            stream.write(buf[offset : offset + chunk_frames])


def normalize_telephony_audio(
    samples: np.ndarray,
    *,
    target_rms: float = 0.16,
    max_peak: float = 0.88,
    max_gain: float = 16.0,
) -> np.ndarray:
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    if arr.size == 0:
        return arr
    peak = float(np.max(np.abs(arr)))
    if peak < 1e-5:
        return arr
    active = arr[np.abs(arr) > peak * 0.08]
    rms = float(np.sqrt(np.mean(active * active))) if active.size > 0 else float(np.sqrt(np.mean(arr * arr)))
    if rms < 1e-5:
        return arr
    gain = min(max_gain, target_rms / rms)
    if peak * gain > max_peak:
        gain = max_peak / peak
    return np.clip(arr * gain, -max_peak, max_peak).astype(np.float32)


def play_audio_samples(
    samples_mono: np.ndarray,
    src_rate: int,
    output_device: str,
    *,
    monitor_device: str | None = None,
    sample_rate: int = DEFAULT_SAMPLE_RATE,
    tail_ms: float = DEFAULT_TAIL_MS,
    stop_event: threading.Event | None = None,
) -> dict[str, Any]:
    out_idx, out_info = resolve_device(output_device, need_output=True)
    normalized = normalize_telephony_audio(samples_mono)
    resampled = resample_f32(normalized, src_rate, sample_rate)
    padded = append_silence_tail(resampled, sample_rate, tail_ms=tail_ms)
    duration_ms = round((len(padded) / float(max(sample_rate, 1))) * 1000.0, 1)

    monitor_target: tuple[int, dict[str, Any]] | None = None
    if monitor_device and monitor_device.strip():
        mon_idx, mon_info = resolve_device(monitor_device.strip(), need_output=True)
        if mon_idx != out_idx:
            monitor_target = (mon_idx, mon_info)

    t0 = time.perf_counter()
    if monitor_target is None:
        _stream_to_device(padded, sample_rate, out_idx, out_info, stop_event=stop_event)
    else:
        mon_idx, mon_info = monitor_target
        barrier = threading.Barrier(2)
        mon_errors: list[Exception] = []

        def run_monitor() -> None:
            try:
                _stream_to_device(padded, sample_rate, mon_idx, mon_info, stop_event=stop_event, start_barrier=barrier)
            except Exception as exc:
                mon_errors.append(exc)

        mon_thread = threading.Thread(target=run_monitor, name="bluebox-monitor-out", daemon=True)
        mon_thread.start()
        try:
            _stream_to_device(padded, sample_rate, out_idx, out_info, stop_event=stop_event, start_barrier=barrier)
        finally:
            mon_thread.join(timeout=5.0)
        if mon_errors:
            sys.stderr.write(f"[bluebox_mac_duplex] monitor playback warning: {mon_errors[0]}\n")
            sys.stderr.flush()

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    return {
        "device": str(out_info.get("name", output_device)),
        "monitorDevice": str(monitor_target[1].get("name")) if monitor_target is not None else None,
        "sampleRate": sample_rate,
        "durationMs": duration_ms,
        "playbackMs": elapsed_ms,
    }


def _validate_http_url(url: str) -> str:
    parsed = urllib.parse.urlparse(url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError(f"Unsupported URL scheme or host: {url!r}")
    return url.strip()


def _read_stream_bounded(stream: Any, max_bytes: int = MAX_HTTP_RESPONSE_BYTES) -> bytes:
    buf = bytearray()
    while True:
        chunk = stream.read(65536)
        if not chunk:
            break
        if len(buf) + len(chunk) > max_bytes:
            raise RuntimeError(f"HTTP response exceeded maximum size ({max_bytes} bytes)")
        buf.extend(chunk)
    return bytes(buf)


def _http_post(
    url: str,
    body: bytes,
    headers: dict[str, str],
    timeout: float = 45.0,
) -> tuple[int, dict[str, str], bytes, float]:
    safe_url = _validate_http_url(url)
    req = urllib.request.Request(safe_url, data=body, headers=headers, method="POST")
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = _read_stream_bounded(resp)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            hdrs = {k.lower(): v for k, v in resp.headers.items()}
            return int(resp.status), hdrs, raw, elapsed_ms
    except urllib.error.HTTPError as err:
        raw = _read_stream_bounded(err, max_bytes=1024 * 1024)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        hdrs = {k.lower(): v for k, v in err.headers.items()}
        return int(err.code), hdrs, raw, elapsed_ms


def synthesize_tts(
    base_url: str,
    text: str,
    *,
    voice_id: str = DEFAULT_VOICE_ID,
    model_id: str | None = None,
    sample_rate: int = DEFAULT_SAMPLE_RATE,
    api_key: str | None = None,
    timeout: float = 45.0,
) -> tuple[bytes, float, str]:
    payload: dict[str, Any] = {
        "transcript": text,
        "voice": {"mode": "id", "id": voice_id},
        "output_format": {
            "container": "wav",
            "encoding": "pcm_s16le",
            "sample_rate": sample_rate,
        },
    }
    if model_id and model_id.strip():
        payload["model_id"] = model_id.strip()

    headers: dict[str, str] = {
        "Content-Type": "application/json",
        "Cartesia-Version": CARTESIA_VERSION,
    }
    if api_key and api_key.strip():
        headers["X-API-Key"] = api_key.strip()

    status, hdrs, raw, client_ms = _http_post(
        f"{base_url.rstrip('/')}/tts/bytes",
        json.dumps(payload).encode("utf-8"),
        headers,
        timeout=timeout,
    )
    if status != 200:
        detail = raw[:300].decode("utf-8", errors="replace")
        raise RuntimeError(f"TTS request failed HTTP {status}: {detail}")
    latency_ms = float(hdrs.get("x-bluebox-latency-ms", client_ms))
    engine = hdrs.get("x-bluebox-engine", "unknown")
    return raw, round(latency_ms, 1), engine


def transcribe_stt(
    base_url: str,
    wav_bytes: bytes,
    *,
    model: str = DEFAULT_STT_MODEL,
    language: str = "en",
    api_key: str | None = None,
    timeout: float = 30.0,
) -> tuple[str, float, str]:
    query = urllib.parse.urlencode({"model": model, "language": language})
    headers: dict[str, str] = {"Content-Type": "audio/wav"}
    if api_key and api_key.strip():
        headers["X-API-Key"] = api_key.strip()

    status, _hdrs, raw, client_ms = _http_post(
        f"{base_url.rstrip('/')}/stt/transcribe?{query}",
        wav_bytes,
        headers,
        timeout=timeout,
    )
    if status != 200:
        detail = raw[:300].decode("utf-8", errors="replace")
        raise RuntimeError(f"STT request failed HTTP {status}: {detail}")
    data = json.loads(raw.decode("utf-8"))
    text = str(data.get("text", "")).strip()
    latency_ms = float(data.get("latencyMs", data.get("latency_ms", client_ms)))
    engine = str(data.get("engine", model))
    return text, round(latency_ms, 1), engine


def post_relay_caller(
    relay_url: str,
    caller_key: str,
    *,
    call_id: str,
    transcript: str,
    objective: str = "",
    history: list[dict[str, str]] | None = None,
    timeout: float = 50.0,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "callId": call_id,
        "heard": transcript,
        "transcript": transcript,
        "objective": objective,
        "history": history or [],
    }
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {caller_key}",
    }
    status, _hdrs, raw, _client_ms = _http_post(
        f"{relay_url.rstrip('/')}/api/relay/caller",
        json.dumps(payload).encode("utf-8"),
        headers,
        timeout=timeout,
    )
    if status not in (200, 202):
        detail = raw[:300].decode("utf-8", errors="replace")
        raise RuntimeError(f"Relay /api/relay/caller failed HTTP {status}: {detail}")
    parsed = json.loads(raw.decode("utf-8"))
    return parsed if isinstance(parsed, dict) else {}


class RmsVadSegmenter:
    """30 ms RMS voice activity detector with pre-roll, silence hold, and max turn length."""

    def __init__(
        self,
        *,
        voiced_threshold: float = 0.005,
        pre_roll_frames: int = 8,
        silence_hold_frames: int = 20,
        max_turn_frames: int = 250,
        min_voiced_frames: int = 2,
    ) -> None:
        self.voiced_threshold = float(voiced_threshold)
        self.pre_roll_frames = max(0, int(pre_roll_frames))
        self.silence_hold_frames = max(1, int(silence_hold_frames))
        self.max_turn_frames = max(1, int(max_turn_frames))
        self.min_voiced_frames = max(1, int(min_voiced_frames))
        self._pre_roll: deque[np.ndarray] = deque(maxlen=max(1, self.pre_roll_frames))
        self._active: list[np.ndarray] = []
        self._speaking = False
        self._silent_count = 0
        self._voiced_count = 0

    def reset(self) -> None:
        self._pre_roll.clear()
        self._active.clear()
        self._speaking = False
        self._silent_count = 0
        self._voiced_count = 0

    def push_frame(self, frame: np.ndarray) -> np.ndarray | None:
        arr = np.asarray(frame, dtype=np.float32).reshape(-1)
        if arr.size == 0:
            return None
        rms = float(np.sqrt(np.mean(arr * arr)))
        voiced = rms >= self.voiced_threshold

        if not self._speaking:
            if voiced:
                self._speaking = True
                self._silent_count = 0
                self._voiced_count = 1
                self._active = list(self._pre_roll) if self.pre_roll_frames > 0 else []
                self._active.append(arr)
                self._pre_roll.clear()
            elif self.pre_roll_frames > 0:
                self._pre_roll.append(arr)
            return None

        self._active.append(arr)
        if voiced:
            self._silent_count = 0
            self._voiced_count += 1
        else:
            self._silent_count += 1

        if self._silent_count >= self.silence_hold_frames or len(self._active) >= self.max_turn_frames:
            utterance = np.concatenate(self._active) if self._voiced_count >= self.min_voiced_frames else None
            self._active.clear()
            self._speaking = False
            self._silent_count = 0
            self._voiced_count = 0
            return utterance
        return None

    def flush(self) -> np.ndarray | None:
        if self._speaking and self._active and self._voiced_count >= self.min_voiced_frames:
            utterance = np.concatenate(self._active)
            self.reset()
            return utterance
        self.reset()
        return None


def _default_tap_bin() -> Path:
    data_dir = Path(os.environ.get("BLUEBOX_DATA_DIR", str(Path.home() / ".bluebox"))).expanduser()
    candidate = data_dir / "bin" / "bluebox-audio-tap"
    if candidate.is_file():
        return candidate
    return Path.home() / ".bluebox" / "bin" / "bluebox-audio-tap"


def cmd_devices() -> int:
    audio = require_sounddevice()
    devices = list(audio.query_devices())
    default_in, default_out = audio.default.device
    payload = [
        {
            "index": idx,
            "name": str(dev.get("name", "")),
            "inputChannels": int(dev.get("max_input_channels", 0)),
            "outputChannels": int(dev.get("max_output_channels", 0)),
            "sampleRate": float(dev.get("default_samplerate", 0.0)),
            "isDefaultInput": idx == default_in,
            "isDefaultOutput": idx == default_out,
        }
        for idx, dev in enumerate(devices)
    ]
    print(json.dumps(payload, indent=2))
    return 0


def cmd_play(args: argparse.Namespace) -> int:
    if args.json:
        _isolate_jsonl_stdout()
    stop_event = threading.Event()

    def _on_sig(_signum: int, _frame: Any) -> None:
        stop_event.set()

    signal.signal(signal.SIGTERM, _on_sig)
    signal.signal(signal.SIGINT, _on_sig)

    tts_ms: float | None = None
    engine: str | None = None
    if args.text is not None:
        wav_bytes, tts_ms, engine = synthesize_tts(
            args.bluebox_url,
            args.text,
            voice_id=args.voice,
            model_id=args.model,
            sample_rate=args.sample_rate,
            api_key=args.api_key,
        )
        samples, src_rate = decode_wav_bytes(wav_bytes)
    elif args.dtmf is not None:
        samples = generate_dtmf_f32(args.dtmf, sample_rate=args.sample_rate)
        src_rate = args.sample_rate
    elif args.wav and args.wav != "-":
        raw = Path(args.wav).expanduser().read_bytes()
        samples, src_rate = decode_wav_bytes(raw)
    else:
        raw = sys.stdin.buffer.read()
        if not raw:
            raise RuntimeError("No audio input provided: pass --wav <file>, --text <text>, --dtmf <digits>, or pipe WAV on stdin")
        samples, src_rate = decode_wav_bytes(raw)

    result = play_audio_samples(
        samples,
        src_rate,
        args.output_device,
        monitor_device=args.monitor_device,
        sample_rate=args.sample_rate,
        tail_ms=args.tail_ms,
        stop_event=stop_event,
    )
    if args.json:
        summary: dict[str, Any] = {"ok": True, **result}
        if tts_ms is not None:
            summary["ttsLatencyMs"] = tts_ms
        if engine is not None:
            summary["engine"] = engine
        emit_event(summary)
    return 0


def cmd_duplex(args: argparse.Namespace) -> int:
    _isolate_jsonl_stdout()
    stop_event = threading.Event()
    speaking_event = threading.Event()
    playback_lock = threading.Lock()
    state_lock = threading.Lock()
    post_speak_guard_until = [0.0]
    turn_generation = [0]
    history: list[dict[str, str]] = []
    relay_semaphore = threading.BoundedSemaphore(MAX_CONCURRENT_RELAY_THREADS)

    def _on_sig(_signum: int, _frame: Any) -> None:
        stop_event.set()

    signal.signal(signal.SIGTERM, _on_sig)
    signal.signal(signal.SIGINT, _on_sig)

    call_id = args.call_id or ""
    drain_while_speaking = not args.no_rx_drain_while_speaking
    frame_ms = max(10, int(args.frame_ms))
    pre_roll_frames = max(0, int(round(args.pre_roll_ms / float(frame_ms))))
    silence_hold_frames = max(1, int(round(args.silence_hold_ms / float(frame_ms))))
    max_turn_frames = max(1, int(round(args.max_turn_ms / float(frame_ms))))

    vad = RmsVadSegmenter(
        voiced_threshold=args.voiced_threshold,
        pre_roll_frames=pre_roll_frames,
        silence_hold_frames=silence_hold_frames,
        max_turn_frames=max_turn_frames,
        min_voiced_frames=2,
    )

    # Validate output device eagerly so failures happen immediately at startup
    out_idx, out_info = resolve_device(args.output_device, need_output=True)
    out_channels = min(2, max(1, int(out_info.get("max_output_channels", 1))))
    if args.monitor_device:
        resolve_device(args.monitor_device, need_output=True)

    # When capturing from the same CoreAudio device we play to (e.g. BlackHole 2ch loopback),
    # PortAudio AUHAL requires a single bidirectional sd.Stream rather than separate
    # InputStream + OutputStream handles on the same device (which fails with AUHAL -10863).
    in_resolved: tuple[int, dict[str, Any]] | None = None
    if args.input_device:
        in_resolved = resolve_device(args.input_device, need_input=True)
    shared_duplex_device = in_resolved is not None and in_resolved[0] == out_idx
    shared_tx_queue: queue.Queue[tuple[np.ndarray, threading.Event]] = queue.Queue()

    def play_duplex_samples(samples_mono: np.ndarray, src_rate: int) -> dict[str, Any]:
        if not shared_duplex_device:
            return play_audio_samples(
                samples_mono,
                src_rate,
                args.output_device,
                monitor_device=args.monitor_device,
                sample_rate=args.sample_rate,
                tail_ms=args.tail_ms,
                stop_event=stop_event,
            )

        normalized = normalize_telephony_audio(samples_mono)
        resampled = resample_f32(normalized, src_rate, args.sample_rate)
        padded = append_silence_tail(resampled, args.sample_rate, tail_ms=args.tail_ms)
        duration_ms = round((len(padded) / float(max(args.sample_rate, 1))) * 1000.0, 1)
        tx_buf = _adapt_channels(np.clip(padded, -1.0, 1.0), out_channels)
        done_ev = threading.Event()
        mon_thread: threading.Thread | None = None
        if args.monitor_device and args.monitor_device.strip():
            mon_idx, mon_info = resolve_device(args.monitor_device.strip(), need_output=True)
            if mon_idx != out_idx:
                mon_thread = threading.Thread(
                    target=_stream_to_device,
                    args=(padded, args.sample_rate, mon_idx, mon_info),
                    kwargs={"stop_event": stop_event},
                    name="bluebox-monitor-out",
                    daemon=True,
                )
        t0 = time.perf_counter()
        if mon_thread is not None:
            mon_thread.start()
        shared_tx_queue.put((tx_buf, done_ev))
        while not done_ev.is_set() and not stop_event.is_set():
            done_ev.wait(timeout=0.05)
        if mon_thread is not None:
            mon_thread.join(timeout=5.0)
        return {
            "device": str(out_info.get("name", args.output_device)),
            "monitorDevice": args.monitor_device,
            "sampleRate": args.sample_rate,
            "durationMs": duration_ms,
            "playbackMs": round((time.perf_counter() - t0) * 1000.0, 1),
        }

    def speak_text(text: str, voice_id: str | None = None, model_id: str | None = None) -> None:
        clean = text.strip()
        if not clean or stop_event.is_set():
            return
        use_voice = (voice_id or args.voice).strip() or DEFAULT_VOICE_ID
        use_model = model_id if model_id is not None else args.model
        t_start = time.perf_counter()
        wav_bytes, tts_ms, engine = synthesize_tts(
            args.bluebox_url,
            clean,
            voice_id=use_voice,
            model_id=use_model,
            sample_rate=args.sample_rate,
            api_key=args.api_key,
        )
        samples, src_rate = decode_wav_bytes(wav_bytes)
        with playback_lock:
            if stop_event.is_set():
                return
            if drain_while_speaking:
                speaking_event.set()
            try:
                play_res = play_duplex_samples(samples, src_rate)
            finally:
                if drain_while_speaking:
                    post_speak_guard_until[0] = time.monotonic() + 0.12
                    speaking_event.clear()
        total_ms = round((time.perf_counter() - t_start) * 1000.0, 1)
        emit_event(
            {
                "type": "spoke",
                "callId": call_id,
                "text": clean,
                "voiceId": use_voice,
                "modelId": use_model or engine,
                "ttsLatencyMs": tts_ms,
                "latencyMs": total_ms,
                "durationMs": play_res["durationMs"],
            }
        )

    def send_dtmf(digits: str) -> None:
        clean = digits.strip()
        if not clean or stop_event.is_set():
            return
        tones = generate_dtmf_f32(clean, sample_rate=args.sample_rate)
        with playback_lock:
            if stop_event.is_set():
                return
            if drain_while_speaking:
                speaking_event.set()
            try:
                play_res = play_duplex_samples(tones, args.sample_rate)
            finally:
                if drain_while_speaking:
                    post_speak_guard_until[0] = time.monotonic() + 0.12
                    speaking_event.clear()
        emit_event({"type": "dtmf", "callId": call_id, "digits": clean, "durationMs": play_res["durationMs"]})

    def dispatch_relay_turn(transcript: str, generation: int) -> None:
        if not args.relay_url or not args.caller_key or not call_id:
            return
        if not relay_semaphore.acquire(blocking=False):
            emit_event({"type": "error", "callId": call_id, "stage": "relay", "detail": "Too many concurrent relay turns"})
            return
        try:
            with state_lock:
                hist_snapshot = list(history[-20:])
                history.append({"speaker": "TurnCaller", "text": transcript})
                if len(history) > MAX_HISTORY_ENTRIES:
                    del history[:-MAX_HISTORY_ENTRIES]
            try:
                relay_res = post_relay_caller(
                    args.relay_url,
                    args.caller_key,
                    call_id=call_id,
                    transcript=transcript,
                    objective=args.objective or "",
                    history=hist_snapshot,
                )
            except Exception as exc:
                emit_event({"type": "error", "callId": call_id, "stage": "relay", "detail": str(exc)})
                return

            if stop_event.is_set():
                return
            with state_lock:
                if turn_generation[0] != generation:
                    return
            if relay_res.get("status") == "replied" and isinstance(relay_res.get("reply"), str):
                reply_text = relay_res["reply"].strip()
                if reply_text:
                    with state_lock:
                        history.append({"speaker": "TurnAgent", "text": reply_text})
                        if len(history) > MAX_HISTORY_ENTRIES:
                            del history[:-MAX_HISTORY_ENTRIES]
                    try:
                        speak_text(reply_text)
                    except Exception as exc:
                        emit_event({"type": "error", "callId": call_id, "stage": "speak", "detail": str(exc)})
        finally:
            relay_semaphore.release()

    def handle_utterance(utterance_f32: np.ndarray, capture_rate: int) -> None:
        if stop_event.is_set() or utterance_f32.size == 0:
            return
        audio_ms = round((utterance_f32.size / float(max(capture_rate, 1))) * 1000.0, 1)
        resampled_16k = resample_f32(utterance_f32, capture_rate, 16000)
        wav_16k = encode_wav_pcm16(resampled_16k, 16000)
        try:
            text, stt_ms, engine = transcribe_stt(
                args.bluebox_url,
                wav_16k,
                model=args.stt_model,
                language=args.language,
                api_key=args.api_key,
            )
        except Exception as exc:
            emit_event({"type": "error", "callId": call_id, "stage": "stt", "detail": str(exc)})
            return

        if not text:
            return
        emit_event(
            {
                "type": "heard",
                "callId": call_id,
                "text": text,
                "sttLatencyMs": stt_ms,
                "audioMs": audio_ms,
                "engine": engine,
            }
        )
        if args.relay_url and args.caller_key and call_id:
            with state_lock:
                turn_generation[0] += 1
                gen = turn_generation[0]
            threading.Thread(
                target=dispatch_relay_turn,
                args=(text, gen),
                name=f"bluebox-relay-{gen}",
                daemon=True,
            ).start()

    # Stdin JSONL command reader thread
    def stdin_loop() -> None:
        if sys.stdin is None or sys.stdin.closed:
            return
        try:
            for raw_line in sys.stdin:
                if stop_event.is_set():
                    break
                line = raw_line.strip()
                if not line:
                    continue
                try:
                    cmd = json.loads(line)
                except json.JSONDecodeError as exc:
                    emit_event({"type": "error", "callId": call_id, "stage": "stdin", "detail": f"Invalid JSON: {exc}"})
                    continue
                if not isinstance(cmd, dict):
                    continue
                ctype = str(cmd.get("type", "")).strip().lower()
                if ctype == "stop":
                    stop_event.set()
                    break
                if ctype == "speak":
                    text = str(cmd.get("text", ""))
                    v_id = cmd.get("voiceId") or cmd.get("voice_id")
                    m_id = cmd.get("modelId") or cmd.get("model_id")
                    try:
                        speak_text(
                            text,
                            voice_id=str(v_id) if isinstance(v_id, str) else None,
                            model_id=str(m_id) if isinstance(m_id, str) else None,
                        )
                    except Exception as exc:
                        emit_event({"type": "error", "callId": call_id, "stage": "speak", "detail": str(exc)})
                elif ctype == "dtmf":
                    digits = str(cmd.get("digits", ""))
                    try:
                        send_dtmf(digits)
                    except Exception as exc:
                        emit_event({"type": "error", "callId": call_id, "stage": "dtmf", "detail": str(exc)})
        except Exception:
            pass
        finally:
            if args.exit_on_stdin_eof:
                stop_event.set()

    stdin_thread = threading.Thread(target=stdin_loop, name="bluebox-duplex-stdin", daemon=True)
    stdin_thread.start()

    rx_queue: queue.Queue[np.ndarray] = queue.Queue(maxsize=512)
    capture_rate = [args.sample_rate]
    tap_proc: subprocess.Popen[bytes] | None = None
    in_stream: Any = None
    input_source_label = ""

    try:
        if in_resolved is not None:
            audio = require_sounddevice()
            in_idx, in_info = in_resolved
            in_channels = 1 if int(in_info.get("max_input_channels", 1)) == 1 else min(2, int(in_info["max_input_channels"]))
            frame_samples = max(1, int(round(capture_rate[0] * (frame_ms / 1000.0))))

            if shared_duplex_device:
                active_tx: list[tuple[np.ndarray, int, threading.Event] | None] = [None]

                def _duplex_callback(
                    indata: np.ndarray,
                    outdata: np.ndarray,
                    frames: int,
                    _time_info: Any,
                    _status: Any,
                ) -> None:
                    if stop_event.is_set():
                        outdata.fill(0.0)
                        cur = active_tx[0]
                        if cur is not None:
                            cur[2].set()
                            active_tx[0] = None
                        return

                    mono = indata[:, 0].copy() if indata.shape[1] == 1 else indata.mean(axis=1).astype(np.float32)
                    try:
                        rx_queue.put_nowait(mono)
                    except queue.Full:
                        try:
                            rx_queue.get_nowait()
                            rx_queue.put_nowait(mono)
                        except queue.Empty:
                            pass

                    written = 0
                    while written < frames:
                        cur = active_tx[0]
                        if cur is None:
                            try:
                                buf_arr, done_ev = shared_tx_queue.get_nowait()
                                cur = (buf_arr, 0, done_ev)
                                active_tx[0] = cur
                            except queue.Empty:
                                outdata[written:].fill(0.0)
                                break
                        buf_arr, pos, done_ev = cur
                        rem = len(buf_arr) - pos
                        take = min(frames - written, rem)
                        outdata[written : written + take] = buf_arr[pos : pos + take]
                        written += take
                        pos += take
                        if pos >= len(buf_arr):
                            done_ev.set()
                            active_tx[0] = None
                        else:
                            active_tx[0] = (buf_arr, pos, done_ev)

                in_stream = audio.Stream(
                    device=(in_idx, out_idx),
                    samplerate=capture_rate[0],
                    channels=(in_channels, out_channels),
                    dtype="float32",
                    blocksize=frame_samples,
                    callback=_duplex_callback,
                )
            else:
                def _rx_callback(indata: np.ndarray, _frames: int, _time_info: Any, _status: Any) -> None:
                    if stop_event.is_set():
                        return
                    mono = indata[:, 0].copy() if indata.shape[1] == 1 else indata.mean(axis=1).astype(np.float32)
                    try:
                        rx_queue.put_nowait(mono)
                    except queue.Full:
                        try:
                            rx_queue.get_nowait()
                            rx_queue.put_nowait(mono)
                        except queue.Empty:
                            pass

                in_stream = audio.InputStream(
                    device=in_idx,
                    samplerate=capture_rate[0],
                    channels=in_channels,
                    dtype="float32",
                    blocksize=frame_samples,
                    callback=_rx_callback,
                )
            in_stream.start()
            input_source_label = f"device:{in_info.get('name', args.input_device)}"
        else:
            tap_bin = Path(args.tap_bin).expanduser() if args.tap_bin else _default_tap_bin()
            if not tap_bin.is_file():
                raise RuntimeError(f"bluebox-audio-tap binary not found at {tap_bin}")
            tap_cmd = [str(tap_bin), "--processes", args.processes]
            if args.no_mute_tap:
                tap_cmd.append("--no-mute")
            tap_proc = subprocess.Popen(
                tap_cmd,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            tap_ready = threading.Event()
            tap_err_lines: deque[str] = deque(maxlen=MAX_TAP_ERR_LINES)

            def _tap_stderr_reader() -> None:
                assert tap_proc is not None and tap_proc.stderr is not None
                for raw_line in tap_proc.stderr:
                    line = raw_line.decode("utf-8", errors="replace").strip()
                    if not line:
                        continue
                    match = re.match(r"^BLUEBOX_AUDIO\s+(\d+)$", line)
                    if match:
                        capture_rate[0] = int(match.group(1))
                        tap_ready.set()
                    else:
                        tap_err_lines.append(line)

            threading.Thread(target=_tap_stderr_reader, name="bluebox-tap-stderr", daemon=True).start()
            deadline = time.monotonic() + 3.0
            while not tap_ready.is_set() and time.monotonic() < deadline:
                if tap_proc.poll() is not None:
                    detail = "; ".join(tap_err_lines) or f"exit code {tap_proc.returncode}"
                    raise RuntimeError(f"bluebox-audio-tap exited early: {detail}")
                time.sleep(0.05)

            def _tap_stdout_reader() -> None:
                assert tap_proc is not None and tap_proc.stdout is not None
                frame_samples = max(1, int(round(capture_rate[0] * (frame_ms / 1000.0))))
                frame_bytes = frame_samples * 4  # mono float32 from bluebox-audio-tap
                buf = bytearray()
                while not stop_event.is_set():
                    chunk = tap_proc.stdout.read(frame_bytes)
                    if not chunk:
                        break
                    buf.extend(chunk)
                    while len(buf) >= frame_bytes:
                        piece = bytes(buf[:frame_bytes])
                        del buf[:frame_bytes]
                        arr = np.frombuffer(piece, dtype="<f4").copy()
                        try:
                            rx_queue.put_nowait(arr)
                        except queue.Full:
                            try:
                                rx_queue.get_nowait()
                                rx_queue.put_nowait(arr)
                            except queue.Empty:
                                pass
                stop_event.set()

            threading.Thread(target=_tap_stdout_reader, name="bluebox-tap-stdout", daemon=True).start()
            input_source_label = f"tap:{args.processes}"

        emit_event(
            {
                "type": "ready",
                "callId": call_id,
                "inputSource": input_source_label,
                "outputDevice": str(out_info.get("name", args.output_device)),
                "monitorDevice": args.monitor_device,
                "sampleRate": capture_rate[0],
            }
        )

        if args.greeting and args.greeting.strip():
            def _run_greeting() -> None:
                try:
                    speak_text(args.greeting)
                except Exception as exc:
                    emit_event({"type": "error", "callId": call_id, "stage": "greeting", "detail": str(exc)})

            threading.Thread(
                target=_run_greeting,
                name="bluebox-greeting",
                daemon=True,
            ).start()

        while not stop_event.is_set():
            try:
                frame = rx_queue.get(timeout=0.05)
            except queue.Empty:
                continue

            if drain_while_speaking and (speaking_event.is_set() or time.monotonic() < post_speak_guard_until[0]):
                vad.reset()
                continue

            utterance = vad.push_frame(frame)
            if utterance is not None:
                handle_utterance(utterance, capture_rate[0])
    finally:
        stop_event.set()
        if in_stream is not None:
            try:
                in_stream.stop()
                in_stream.close()
            except Exception:
                pass
        if tap_proc is not None and tap_proc.poll() is None:
            try:
                tap_proc.terminate()
                tap_proc.wait(timeout=1.5)
            except Exception:
                try:
                    tap_proc.kill()
                except Exception:
                    pass
        emit_event({"type": "stopped", "callId": call_id})

    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Bluebox macOS CoreAudio Live Duplex Audio Bridge")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("devices", help="List CoreAudio devices as JSON")

    p_play = sub.add_parser("play", help="Play WAV (stdin or --wav), --text, or --dtmf onto a CoreAudio device")
    p_play.add_argument("--wav", default=None, help="Path to WAV file (or '-' for stdin)")
    p_play.add_argument("--text", default=None, help="Synthesize text via Bluebox TTS and play")
    p_play.add_argument("--dtmf", default=None, help="Generate and play DTMF digits (0-9, *, #, ,)")
    p_play.add_argument("--voice", default=DEFAULT_VOICE_ID, help="Voice ID for --text")
    p_play.add_argument("--model", default=None, help="Optional TTS model ID (paradee-8m, kokoro-82m, pocket-tts)")
    p_play.add_argument("--bluebox-url", default=DEFAULT_BLUEBOX_URL, help="Bluebox HTTP base URL")
    p_play.add_argument("--api-key", default=os.environ.get("BLUEBOX_API_KEY"), help="Optional Bluebox API key")
    p_play.add_argument("--output-device", default=DEFAULT_OUTPUT_DEVICE, help="Target CoreAudio output device")
    p_play.add_argument("--monitor-device", default=None, help="Optional secondary monitor speakers device")
    p_play.add_argument("--sample-rate", type=int, default=DEFAULT_SAMPLE_RATE, help="Output sample rate (Hz)")
    p_play.add_argument("--tail-ms", type=float, default=DEFAULT_TAIL_MS, help="Silence tail appended in ms")
    p_play.add_argument("--json", action="store_true", help="Print playback summary JSON")

    p_dup = sub.add_parser("duplex", help="Run full live CoreAudio duplex call bridge")
    p_dup.add_argument("--bluebox-url", default=DEFAULT_BLUEBOX_URL, help="Bluebox HTTP base URL")
    p_dup.add_argument("--api-key", default=os.environ.get("BLUEBOX_API_KEY"), help="Optional Bluebox API key")
    p_dup.add_argument("--output-device", default=DEFAULT_OUTPUT_DEVICE, help="Virtual mic output device")
    p_dup.add_argument("--monitor-device", default=None, help="Optional local monitor output device")
    p_dup.add_argument("--input-device", default=None, help="Capture from CoreAudio input device (for loopback tests)")
    p_dup.add_argument("--tap-bin", default=None, help="Path to bluebox-audio-tap binary")
    p_dup.add_argument("--processes", default=DEFAULT_TAP_PROCESSES, help="Comma-separated CoreAudio tap processes")
    p_dup.add_argument("--no-mute-tap", action="store_true", help="Do not mute tapped call audio locally")
    p_dup.add_argument("--stt-model", default=DEFAULT_STT_MODEL, help="STT model ID (default: phonon-2)")
    p_dup.add_argument("--language", default="en", help="STT language code")
    p_dup.add_argument("--voice", default=DEFAULT_VOICE_ID, help="Default TTS voice ID")
    p_dup.add_argument("--model", default=None, help="Optional TTS model ID")
    p_dup.add_argument("--sample-rate", type=int, default=DEFAULT_SAMPLE_RATE, help="CoreAudio sample rate (Hz)")
    p_dup.add_argument("--tail-ms", type=float, default=DEFAULT_TAIL_MS, help="Silence tail appended in ms")
    p_dup.add_argument("--frame-ms", type=int, default=30, help="VAD frame size in ms")
    p_dup.add_argument("--voiced-threshold", type=float, default=0.005, help="RMS voiced threshold")
    p_dup.add_argument("--pre-roll-ms", type=float, default=240.0, help="VAD pre-roll duration in ms")
    p_dup.add_argument("--silence-hold-ms", type=float, default=600.0, help="VAD end-of-turn silence hold in ms")
    p_dup.add_argument("--max-turn-ms", type=float, default=7500.0, help="VAD maximum utterance duration in ms")
    p_dup.add_argument(
        "--no-rx-drain-while-speaking",
        action="store_true",
        help="Disable RX draining during playback (useful for same-device loopback self-tests)",
    )
    p_dup.add_argument("--relay-url", default=None, help="Optional Chat Relay base URL")
    p_dup.add_argument(
        "--caller-key",
        default=os.environ.get("BLUEBOX_RELAY_CALLER_KEY"),
        help="Bearer token for POST /api/relay/caller (defaults to BLUEBOX_RELAY_CALLER_KEY env var)",
    )
    p_dup.add_argument("--call-id", default=None, help="Call ID for relay & JSONL events")
    p_dup.add_argument("--objective", default="", help="Call objective forwarded to Chat Relay")
    p_dup.add_argument("--greeting", default=None, help="Optional greeting spoken when duplex starts")
    p_dup.add_argument("--exit-on-stdin-eof", action="store_true", help="Exit cleanly when stdin closes")

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        if args.command == "devices":
            return cmd_devices()
        if args.command == "play":
            return cmd_play(args)
        if args.command == "duplex":
            return cmd_duplex(args)
        parser.error(f"Unknown command: {args.command}")
        return 2
    except Exception as exc:
        sys.stderr.write(f"[bluebox_mac_duplex] error: {exc}\n")
        sys.stderr.flush()
        return 1


if __name__ == "__main__":
    sys.exit(main())
