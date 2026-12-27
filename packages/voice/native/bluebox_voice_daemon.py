#!/usr/bin/env python3
"""Bluebox Unified Persistent Warm Local Voice Daemon.

Serves Cartesia-compatible HTTP/WebSocket TTS, STT, and Voice CRUD endpoints
plus OpenAI-compatible speech/transcription aliases over a warm multi-engine pool.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import concurrent.futures
import ctypes
import hmac
import importlib.util
import inspect
import io
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import wave
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, PlainTextResponse

CARTESIA_DEFAULT_VERSION = "2026-08-14"
VALID_SAMPLE_RATES = {8000, 16000, 22050, 24000, 44100, 48000}
VALID_ENCODINGS = {"pcm_s16le", "pcm_f32le", "pcm_mulaw", "pcm_alaw"}
VALID_CONTAINERS = {"wav", "raw", "mp3"}
MAX_STT_BUFFER_BYTES = 10 * 1024 * 1024
MAX_CLONE_CLIP_BYTES = 10 * 1024 * 1024
MAX_TRANSCRIPT_CHARS = 16_000
MAX_TTS_WS_FRAME_BYTES = 64 * 1024
MAX_TTS_WS_CONTEXTS = 16
MAX_TTS_WS_QUEUE_ITEMS = 64
FFMPEG_TIMEOUT_SECONDS = 30
CARTESIA_VERSION_RE = re.compile(r"^[0-9A-Za-z._-]{1,32}$")
SAFE_VOICE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,96}$")
DEFAULT_CLONE_MODEL = "mlx-community/pocket-tts"
CLONE_DISABLED_VALUES = {"none", "off", "false", "0", "disabled"}

PARADEE_VOICES = {
    "af_heart",
    "bf_isabella",
    "am_puck",
    "bm_fable",
    "hf_alpha",
    "hm_omega",
    "ff_siwis",
    "em_alex",
}

DEFAULT_VOICES: list[dict[str, Any]] = [
    {
        "id": "af_heart",
        "name": "Heart",
        "description": "Warm American English female voice",
        "language": "en-US",
        "is_public": True,
        "access": "public",
        "created_at": "2026-01-01T00:00:00Z",
        "engine": "EngineParadee",
        "cloned": False,
        "consent_recorded": False,
    },
    {
        "id": "bf_isabella",
        "name": "Isabella",
        "description": "Clear British English female voice",
        "language": "en-GB",
        "is_public": True,
        "access": "public",
        "created_at": "2026-01-01T00:00:00Z",
        "engine": "EngineParadee",
        "cloned": False,
        "consent_recorded": False,
    },
    {
        "id": "am_puck",
        "name": "Puck",
        "description": "Conversational American English male voice",
        "language": "en-US",
        "is_public": True,
        "access": "public",
        "created_at": "2026-01-01T00:00:00Z",
        "engine": "EngineParadee",
        "cloned": False,
        "consent_recorded": False,
    },
    {
        "id": "bm_fable",
        "name": "Fable",
        "description": "Expressive British English male voice",
        "language": "en-GB",
        "is_public": True,
        "access": "public",
        "created_at": "2026-01-01T00:00:00Z",
        "engine": "EngineParadee",
        "cloned": False,
        "consent_recorded": False,
    },
    {
        "id": "hf_alpha",
        "name": "Alpha",
        "description": "Natural Hindi female voice",
        "language": "hi-IN",
        "is_public": True,
        "access": "public",
        "created_at": "2026-01-01T00:00:00Z",
        "engine": "EngineParadee",
        "cloned": False,
        "consent_recorded": False,
    },
    {
        "id": "hm_omega",
        "name": "Omega",
        "description": "Natural Hindi male voice",
        "language": "hi-IN",
        "is_public": True,
        "access": "public",
        "created_at": "2026-01-01T00:00:00Z",
        "engine": "EngineParadee",
        "cloned": False,
        "consent_recorded": False,
    },
    {
        "id": "ff_siwis",
        "name": "Siwis",
        "description": "Clear French female voice",
        "language": "fr-FR",
        "is_public": True,
        "access": "public",
        "created_at": "2026-01-01T00:00:00Z",
        "engine": "EngineParadee",
        "cloned": False,
        "consent_recorded": False,
    },
    {
        "id": "em_alex",
        "name": "Alex",
        "description": "Clear Spanish male voice",
        "language": "es-ES",
        "is_public": True,
        "access": "public",
        "created_at": "2026-01-01T00:00:00Z",
        "engine": "EngineParadee",
        "cloned": False,
        "consent_recorded": False,
    },
]

OPENAI_VOICE_ALIASES: dict[str, str] = {
    "alloy": "af_heart",
    "echo": "am_puck",
    "fable": "bm_fable",
    "onyx": "am_puck",
    "nova": "bf_isabella",
    "shimmer": "af_heart",
}


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def slugify(text: str, fallback: str = "voice") -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "_", text.strip().lower()).strip("_")[:48].strip("_")
    return cleaned or fallback


def parse_bool_flag(raw: Any) -> bool:
    if isinstance(raw, bool):
        return raw
    if isinstance(raw, (int, float)):
        return raw != 0
    if isinstance(raw, str):
        return raw.strip().lower() in {"1", "true", "yes", "on", "granted"}
    return False


def validate_encoding(raw: str | None, default: str = "pcm_s16le") -> str:
    value = (raw or "").strip() or default
    if value not in VALID_ENCODINGS:
        raise HTTPException(status_code=400, detail=f"Unsupported encoding: {value}")
    return value


def clone_engine_name_for_spec(spec: str) -> str:
    return "pocket-tts" if "pocket" in spec.lower() else "qwen3-tts"


def resolve_cached_hf_dir(repo_or_path: str) -> Path | None:
    candidate = Path(repo_or_path).expanduser()
    if candidate.is_dir():
        return candidate
    try:
        from huggingface_hub import try_to_load_from_cache

        cfg_path = try_to_load_from_cache(repo_or_path, "config.json")
        if isinstance(cfg_path, str):
            snapshot_dir = Path(cfg_path).parent
            if snapshot_dir.is_dir() and any(snapshot_dir.glob("*.safetensors")):
                return snapshot_dir
    except Exception:
        pass
    return None


def _detect_perf_core_count() -> int:
    """Return Apple Silicon performance-core count when available, else half logical CPUs (clamped 2..8)."""
    if sys.platform == "darwin":
        try:
            raw = subprocess.check_output(
                ["sysctl", "-n", "hw.perflevel0.physicalcpu"],
                text=True,
                stderr=subprocess.DEVNULL,
                timeout=2,
            ).strip()
            pcores = int(raw)
            if pcores > 0:
                return min(8, max(2, pcores))
        except Exception:
            pass
    return min(8, max(2, (os.cpu_count() or 4) // 2))


def _boost_worker_thread_qos() -> None:
    """Best-effort macOS QoS hint (QOS_CLASS_USER_INITIATED) for local voice inference threads."""
    if sys.platform != "darwin":
        return
    try:
        libsystem = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
        # QOS_CLASS_USER_INITIATED = 0x19
        libsystem.pthread_set_qos_class_self_np(ctypes.c_uint(0x19), ctypes.c_int(0))
    except Exception:
        pass


def kokoro_lang_for_voice(voice_id: str, requested_lang: str | None) -> str:
    prefix = voice_id[:1].lower()
    if requested_lang:
        low = requested_lang.strip().lower()
        if low == "en" and prefix == "b":
            return "en-gb"
        mapping = {
            "en": "en-us",
            "en-us": "en-us",
            "en-gb": "en-gb",
            "es": "es",
            "es-es": "es",
            "fr": "fr-fr",
            "fr-fr": "fr-fr",
            "hi": "hi",
            "hi-in": "hi",
            "it": "it",
            "ja": "ja",
            "pt": "pt-br",
            "zh": "cmn",
        }
        if low in mapping:
            return mapping[low]
    prefix_map = {
        "a": "en-us",
        "b": "en-gb",
        "e": "es",
        "f": "fr-fr",
        "h": "hi",
        "i": "it",
        "j": "ja",
        "p": "pt-br",
        "z": "cmn",
    }
    return prefix_map.get(prefix, "en-us")


def resample_float32(samples: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    if src_rate == dst_rate or len(samples) == 0:
        return samples.astype(np.float32, copy=False)
    try:
        from scipy.signal import resample_poly

        g = math.gcd(int(src_rate), int(dst_rate))
        up = int(dst_rate) // g
        down = int(src_rate) // g
        out = resample_poly(samples.astype(np.float32, copy=False), up, down)
        return np.asarray(out, dtype=np.float32)
    except Exception:
        target_len = max(1, int(round(len(samples) * float(dst_rate) / float(src_rate))))
        x_old = np.linspace(0.0, 1.0, num=len(samples), endpoint=False, dtype=np.float64)
        x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False, dtype=np.float64)
        return np.interp(x_new, x_old, samples.astype(np.float64)).astype(np.float32)


def pcm16_to_mulaw(pcm16: np.ndarray) -> bytes:
    bias = 0x84
    clip = 32635
    samples = pcm16.astype(np.int32)
    sign = np.where(samples < 0, 0x80, 0x00)
    mag = np.minimum(np.abs(samples), clip) + bias
    exp = np.floor(np.log2(np.maximum(mag, 1))).astype(np.int32) - 7
    exp = np.clip(exp, 0, 7)
    mantissa = (mag >> (exp + 3)) & 0x0F
    ulaw = ~(sign | (exp << 4) | mantissa) & 0xFF
    return ulaw.astype(np.uint8).tobytes()


def mulaw_to_pcm16(raw: bytes) -> np.ndarray:
    ulaw = (~np.frombuffer(raw, dtype=np.uint8)).astype(np.int32)
    sign = ulaw & 0x80
    exp = (ulaw >> 4) & 0x07
    mantissa = ulaw & 0x0F
    mag = (((mantissa << 3) + 0x84) << exp) - 0x84
    pcm = np.where(sign != 0, -mag, mag)
    return np.clip(pcm, -32768, 32767).astype(np.int16)


def pcm16_to_alaw(pcm16: np.ndarray) -> bytes:
    samples = pcm16.astype(np.int32)
    sign = np.where(samples >= 0, 0x80, 0x00)
    mag = np.minimum(np.abs(samples), 32767)
    alaw = np.empty_like(mag, dtype=np.uint8)
    low_mask = mag < 256
    alaw[low_mask] = (mag[low_mask] >> 4).astype(np.uint8)
    hi_mag = mag[~low_mask]
    if len(hi_mag) > 0:
        exp = np.clip(np.floor(np.log2(hi_mag)).astype(np.int32) - 7, 1, 7)
        mantissa = (hi_mag >> (exp + 3)) & 0x0F
        alaw[~low_mask] = ((exp << 4) | mantissa).astype(np.uint8)
    encoded = (alaw | sign.astype(np.uint8)) ^ 0x55
    return encoded.tobytes()


def alaw_to_pcm16(raw: bytes) -> np.ndarray:
    data = (np.frombuffer(raw, dtype=np.uint8) ^ 0x55).astype(np.int32)
    sign = data & 0x80
    exp = (data >> 4) & 0x07
    mantissa = data & 0x0F
    mag = np.where(exp == 0, (mantissa << 4) + 8, ((mantissa << 4) + 0x108) << (exp - 1))
    pcm = np.where(sign != 0, mag, -mag)
    return np.clip(pcm, -32768, 32767).astype(np.int16)


def float32_to_pcm16(samples: np.ndarray) -> np.ndarray:
    clipped = np.clip(samples.astype(np.float32, copy=False), -1.0, 1.0)
    return np.round(clipped * 32767.0).astype("<i2")


def decode_audio_to_float32(
    raw: bytes,
    encoding: str = "pcm_s16le",
    sample_rate: int = 16000,
    target_rate: int = 16000,
    allow_container: bool = True,
) -> tuple[np.ndarray, float]:
    if not raw:
        return np.zeros(0, dtype=np.float32), 0.0

    # Auto-detect container formats (WAV, FLAC, OGG, MP3, M4A) without confusing
    # G.711 mu-law silence (0xFF 0xFF ...) or raw WebSocket frames for MP3 sync words.
    has_magic = (
        raw[:4] in {b"RIFF", b"fLaC", b"OggS"}
        or raw[:3] == b"ID3"
        or (len(raw) >= 8 and raw[4:8] == b"ftyp")
    )
    has_mpeg_sync = (
        encoding not in {"pcm_mulaw", "pcm_alaw"}
        and len(raw) >= 4
        and raw[0] == 0xFF
        and (raw[1] & 0xE0) == 0xE0
        and (raw[1] & 0x06) != 0
        and (raw[2] & 0xF0) != 0xF0
        and (raw[2] & 0x0C) != 0x0C
    )
    if allow_container and (has_magic or has_mpeg_sync):
        samples_f32: np.ndarray | None = None
        sr = sample_rate
        if raw[:4] == b"RIFF":
            try:
                with wave.open(io.BytesIO(raw), "rb") as wf:
                    sr = wf.getframerate()
                    channels = wf.getnchannels()
                    width = wf.getsampwidth()
                    frames = wf.readframes(wf.getnframes())
                    if width == 2:
                        arr = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0
                    elif width == 4:
                        arr = np.frombuffer(frames, dtype="<i4").astype(np.float32) / 2147483648.0
                    else:
                        arr = (np.frombuffer(frames, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
                    if channels > 1:
                        arr = arr.reshape(-1, channels).mean(axis=1)
                    samples_f32 = arr
            except Exception:
                samples_f32 = None
        if samples_f32 is None:
            try:
                import soundfile as sf

                arr, sr = sf.read(io.BytesIO(raw), dtype="float32", always_2d=False)
                if arr.ndim > 1:
                    arr = arr.mean(axis=1)
                samples_f32 = np.asarray(arr, dtype=np.float32)
            except Exception:
                ffmpeg_bin = shutil.which("ffmpeg")
                if not ffmpeg_bin:
                    raise HTTPException(status_code=400, detail="Unsupported audio container and ffmpeg not found")
                try:
                    proc = subprocess.run(
                        [
                            ffmpeg_bin,
                            "-v",
                            "error",
                            "-i",
                            "pipe:0",
                            "-f",
                            "f32le",
                            "-ac",
                            "1",
                            "-ar",
                            str(target_rate),
                            "pipe:1",
                        ],
                        input=raw,
                        capture_output=True,
                        timeout=FFMPEG_TIMEOUT_SECONDS,
                        check=False,
                    )
                except subprocess.TimeoutExpired as exc:
                    raise HTTPException(status_code=504, detail="ffmpeg audio decode timed out") from exc
                if proc.returncode != 0:
                    raise HTTPException(status_code=400, detail="Failed to decode uploaded audio")
                samples_f32 = np.frombuffer(proc.stdout, dtype="<f4").copy()
                sr = target_rate
        duration = float(len(samples_f32)) / float(max(sr, 1))
        return resample_float32(samples_f32, sr, target_rate), duration

    if encoding == "pcm_f32le":
        usable = len(raw) - (len(raw) % 4)
        samples_f32 = np.frombuffer(raw[:usable], dtype="<f4").copy()
    elif encoding == "pcm_mulaw":
        samples_f32 = mulaw_to_pcm16(raw).astype(np.float32) / 32768.0
    elif encoding == "pcm_alaw":
        samples_f32 = alaw_to_pcm16(raw).astype(np.float32) / 32768.0
    else:
        usable = len(raw) - (len(raw) % 2)
        samples_f32 = np.frombuffer(raw[:usable], dtype="<i2").astype(np.float32) / 32768.0

    duration = float(len(samples_f32)) / float(max(sample_rate, 1))
    return resample_float32(samples_f32, sample_rate, target_rate), duration


def encode_audio_output(
    samples_f32: np.ndarray,
    src_rate: int,
    container: str,
    encoding: str,
    sample_rate: int,
    volume: float = 1.0,
) -> tuple[bytes, str]:
    scaled = samples_f32.astype(np.float32, copy=False)
    if volume != 1.0:
        scaled = np.clip(scaled * float(volume), -1.0, 1.0)
    resampled = resample_float32(scaled, src_rate, sample_rate)

    if container == "mp3":
        ffmpeg_bin = shutil.which("ffmpeg")
        if not ffmpeg_bin:
            raise HTTPException(status_code=400, detail="MP3 encoding requires ffmpeg on PATH")
        pcm16_bytes = float32_to_pcm16(resampled).tobytes()
        try:
            proc = subprocess.run(
                [
                    ffmpeg_bin,
                    "-v",
                    "error",
                    "-f",
                    "s16le",
                    "-ar",
                    str(sample_rate),
                    "-ac",
                    "1",
                    "-i",
                    "pipe:0",
                    "-f",
                    "mp3",
                    "-b:a",
                    "128k",
                    "pipe:1",
                ],
                input=pcm16_bytes,
                capture_output=True,
                timeout=FFMPEG_TIMEOUT_SECONDS,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise HTTPException(status_code=504, detail="ffmpeg MP3 encoding timed out") from exc
        if proc.returncode != 0:
            raise HTTPException(status_code=500, detail="ffmpeg MP3 encoding failed")
        return proc.stdout, "audio/mpeg"

    if encoding == "pcm_f32le":
        payload = np.clip(resampled, -1.0, 1.0).astype("<f4").tobytes()
        wav_fmt = 3
        bits_per_sample = 32
    elif encoding == "pcm_mulaw":
        payload = pcm16_to_mulaw(float32_to_pcm16(resampled))
        wav_fmt = 7
        bits_per_sample = 8
    elif encoding == "pcm_alaw":
        payload = pcm16_to_alaw(float32_to_pcm16(resampled))
        wav_fmt = 6
        bits_per_sample = 8
    else:
        payload = float32_to_pcm16(resampled).tobytes()
        wav_fmt = 1
        bits_per_sample = 16

    if container == "raw":
        return payload, "application/octet-stream"

    # WAV container (supports PCM16, IEEE float32, mu-law, A-law)
    channels = 1
    block_align = channels * (bits_per_sample // 8)
    byte_rate = sample_rate * block_align
    data_size = len(payload)
    riff_size = 36 + data_size
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        riff_size,
        b"WAVE",
        b"fmt ",
        16,
        wav_fmt,
        channels,
        sample_rate,
        byte_rate,
        block_align,
        bits_per_sample,
        b"data",
        data_size,
    )
    return header + payload, "audio/wav"


def synthesize_test_tone(text: str, sample_rate: int = 24000, speed: float = 1.0) -> tuple[np.ndarray, list[dict[str, Any]]]:
    words = [w for w in re.split(r"\s+", text.strip()) if w] or ["ready"]
    clamped_speed = max(0.5, min(2.0, speed))
    chunks: list[np.ndarray] = []
    timestamps: list[dict[str, Any]] = []
    cursor = 0.0
    for idx, word in enumerate(words):
        dur = max(0.12, min(0.45, (0.06 * len(word) + 0.08) / clamped_speed))
        n = int(round(dur * sample_rate))
        t = np.arange(n, dtype=np.float32) / float(sample_rate)
        base_freq = 180.0 + float((sum(ord(c) for c in word) + idx * 37) % 160)
        wave_arr = (
            0.22 * np.sin(2.0 * np.pi * base_freq * t)
            + 0.11 * np.sin(2.0 * np.pi * base_freq * 2.0 * t)
        ).astype(np.float32)
        fade = min(int(sample_rate * 0.01), n // 4)
        if fade > 0:
            ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
            wave_arr[:fade] *= ramp
            wave_arr[-fade:] *= ramp[::-1]
        chunks.append(wave_arr)
        timestamps.append({"word": word, "start": round(cursor, 4), "end": round(cursor + dur, 4)})
        cursor += dur
        gap = np.zeros(int(sample_rate * 0.04), dtype=np.float32)
        chunks.append(gap)
        cursor += 0.04
    return np.concatenate(chunks) if chunks else np.zeros(sample_rate // 10, dtype=np.float32), timestamps


@dataclass
class EngineStatus:
    id: str
    available: bool = False
    ready: bool = False
    warmup_ms: float | None = None
    detail: str = ""

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "id": self.id,
            "available": self.available,
            "ready": self.ready,
        }
        if self.warmup_ms is not None:
            out["warmupMs"] = round(self.warmup_ms, 2)
        if self.detail:
            out["detail"] = self.detail
        return out


@dataclass
class VoiceDaemonState:
    data_dir: Path
    status: str = "warming"
    warmup_ms: float = 0.0
    api_key: str | None = None
    allow_test_synth: bool = False
    paradee: Any = None
    kokoro: Any = None
    clone_model: Any = None
    clone_model_id: str | None = None
    clone_model_source: str | None = None
    clone_engine_name: str = "pocket-tts"
    clone_available: bool = False
    phonon: Any = None
    whisper: Any = None
    fluidaudio_bin: str | None = None
    fluidaudio_model_dir: str | None = None
    tts_statuses: dict[str, EngineStatus] = field(default_factory=dict)
    stt_statuses: dict[str, EngineStatus] = field(default_factory=dict)
    voices: dict[str, dict[str, Any]] = field(default_factory=dict)
    deleted_voice_ids: set[str] = field(default_factory=set)
    tts_executor: concurrent.futures.ThreadPoolExecutor = field(
        default_factory=lambda: concurrent.futures.ThreadPoolExecutor(
            max_workers=1,
            thread_name_prefix="bluebox-tts",
            initializer=_boost_worker_thread_qos,
        )
    )
    stt_executor: concurrent.futures.ThreadPoolExecutor = field(
        default_factory=lambda: concurrent.futures.ThreadPoolExecutor(
            max_workers=1,
            thread_name_prefix="bluebox-stt",
            initializer=_boost_worker_thread_qos,
        )
    )
    mlx_lock: threading.Lock = field(default_factory=threading.Lock)
    tts_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    stt_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    warmup_task: asyncio.Task[None] | None = None

    def is_clone_capable(self) -> bool:
        return self.clone_model is not None or self.clone_available

    @property
    def voices_dir(self) -> Path:
        return self.data_dir / "voices"

    def init_voices(self) -> None:
        self.voices = {v["id"]: dict(v) for v in DEFAULT_VOICES}
        self.voices_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.voices_dir, 0o700)
        except OSError:
            pass
        voices_root = self.voices_dir.resolve()
        for entry in sorted(self.voices_dir.iterdir()):
            if not entry.is_dir() or entry.is_symlink():
                continue
            meta_file = entry / "voice.json"
            if not meta_file.is_file() or meta_file.is_symlink():
                continue
            try:
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
                vid = str(meta.get("id", "")).strip()
                if (
                    vid
                    and vid == entry.name
                    and SAFE_VOICE_ID_RE.fullmatch(vid)
                    and entry.resolve().is_relative_to(voices_root)
                    and meta.get("consent_recorded", False)
                ):
                    self.voices[vid] = meta
            except Exception:
                continue

    def _discover_kokoro_paths(self) -> tuple[Path, Path] | None:
        candidates: list[Path] = []
        env_dir = os.environ.get("BLUEBOX_KOKORO_DIR", "").strip()
        if env_dir:
            candidates.append(Path(env_dir).expanduser())
        candidates.append(Path.home() / ".cache" / "kokoro-onnx")
        candidates.append(self.data_dir / "models" / "kokoro")
        for directory in candidates:
            if not directory.is_dir():
                continue
            voices_bin = directory / "voices-v1.0.bin"
            if not voices_bin.is_file():
                continue
            for model_name in ("kokoro-v1.0.int8.onnx", "kokoro-v1.0.onnx"):
                model_path = directory / model_name
                if model_path.is_file():
                    return model_path, voices_bin
        return None

    def _discover_fluidaudio(self) -> str | None:
        candidates: list[str] = []
        env_bin = os.environ.get("BLUEBOX_FLUIDAUDIO_BIN", "").strip()
        if env_bin:
            candidates.append(str(Path(env_bin).expanduser()))
        found_on_path = shutil.which("fluidaudiocli")
        if found_on_path:
            candidates.append(found_on_path)
        for fallback in (
            self.data_dir / "bin" / "fluidaudiocli",
            Path.home() / ".bluebox" / "bin" / "fluidaudiocli",
            Path.home() / ".local" / "bin" / "fluidaudiocli",
        ):
            candidates.append(str(fallback))
        for candidate in candidates:
            resolved = os.path.realpath(candidate)
            if os.path.isfile(resolved) and os.access(resolved, os.X_OK):
                return resolved
        return None

    def _discover_fluidaudio_model_dir(self) -> str | None:
        candidates: list[Path] = []
        env_dir = os.environ.get("BLUEBOX_FLUIDAUDIO_MODEL_DIR", "").strip()
        if env_dir:
            candidates.append(Path(env_dir).expanduser())
        candidates.append(
            Path.home() / "Library" / "Application Support" / "FluidAudio" / "Models" / "parakeet-tdt-0.6b-v3"
        )
        for directory in candidates:
            if directory.is_dir():
                return str(directory)
        return None

    def _ensure_clone_model_loaded_sync(self) -> Any:
        if self.clone_model is not None:
            return self.clone_model
        if not self.clone_available or not self.clone_model_source:
            raise HTTPException(
                status_code=501,
                detail=(
                    f"Cloned voice synthesis requires a local cloning model (e.g. {DEFAULT_CLONE_MODEL} "
                    "or BLUEBOX_CLONE_MODEL). Refusing to silently substitute another voice."
                ),
            )
        t0 = time.perf_counter()
        try:
            with self.mlx_lock:
                from mlx_audio.tts.utils import load_model

                model = load_model(self.clone_model_source)
            mimi = getattr(model, "mimi", None)
            if mimi is not None and getattr(mimi, "encoder", None) is None:
                raise RuntimeError("Loaded Pocket-TTS weights do not include voice-cloning Mimi encoder")
            self.clone_model = model
            load_ms = (time.perf_counter() - t0) * 1000.0
            sr = int(getattr(model, "sample_rate", 24000))
            self.tts_statuses[self.clone_engine_name] = EngineStatus(
                id=self.clone_engine_name,
                available=True,
                ready=True,
                warmup_ms=load_ms,
                detail=f"{self.clone_model_id} ({sr}Hz MLX zero-shot clone)",
            )
            return model
        except (Exception, SystemExit) as exc:
            self.clone_available = False
            self.tts_statuses[self.clone_engine_name] = EngineStatus(
                id=self.clone_engine_name,
                available=False,
                ready=False,
                detail=f"unavailable: {exc}",
            )
            raise HTTPException(
                status_code=501,
                detail=f"Local voice cloning model failed to load ({exc}). Refusing to silently substitute another voice.",
            ) from exc

    def _load_paradee_sync(self) -> None:
        paradee_status = EngineStatus(id="paradee-8m")
        t0 = time.perf_counter()
        try:
            from paradee import Paradee

            engine = Paradee(version="1.3", quantized=True, threads=1)
            engine.with_timestamps("Ready.", speed=1.0, voice="af_heart")
            self.paradee = engine
            paradee_status.available = True
            paradee_status.ready = True
            paradee_status.warmup_ms = (time.perf_counter() - t0) * 1000.0
            paradee_status.detail = "Paradee-8M-v1.3 ONNX int8 (24kHz)"
        except (Exception, SystemExit) as exc:
            paradee_status.detail = f"unavailable: {exc}"
        self.tts_statuses["paradee-8m"] = paradee_status

    def _load_kokoro_and_clone_sync(self) -> None:
        # 2. Kokoro-82M ONNX (tuned to performance cores to avoid E-core oversubscription)
        kokoro_status = EngineStatus(id="kokoro-82m")
        t0 = time.perf_counter()
        try:
            paths = self._discover_kokoro_paths()
            if paths is None:
                kokoro_status.detail = "model files not cached (kokoro-v1.0*.onnx + voices-v1.0.bin)"
            else:
                import onnxruntime as ort
                from kokoro_onnx import Kokoro

                model_path, voices_path = paths
                sess_opts = ort.SessionOptions()
                sess_opts.intra_op_num_threads = _detect_perf_core_count()
                sess_opts.inter_op_num_threads = 1
                sess_opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
                sess_opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                # Disable busy-spin barriers to prevent catastrophic spin-wait convoying
                # when threads are preempted or clamped under macOS LaunchAgent QoS.
                sess_opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
                sess_opts.add_session_config_entry("session.inter_op.allow_spinning", "0")
                session = ort.InferenceSession(
                    str(model_path), sess_options=sess_opts, providers=["CPUExecutionProvider"]
                )
                kokoro = Kokoro.from_session(session, str(voices_path))
                # Pre-warm phonemizer's thread-local EspeakBackend cache ON this persistent
                # tts_executor thread for US/UK English (and FR/ES) so first bf_isabella /
                # bm_fable requests never pay cold libespeak-ng initialization latency.
                for warm_lang in ("en-us", "en-gb", "fr-fr", "es"):
                    try:
                        kokoro.tokenizer.phonemize("Ready.", lang=warm_lang)
                    except Exception:
                        pass
                kokoro.create("Ready.", voice="af_heart", speed=1.0, lang="en-us")
                self.kokoro = kokoro
                kokoro_status.available = True
                kokoro_status.ready = True
                kokoro_status.warmup_ms = (time.perf_counter() - t0) * 1000.0
                kokoro_status.detail = f"{model_path.name} (24kHz, {sess_opts.intra_op_num_threads}T)"
        except (Exception, SystemExit) as exc:
            kokoro_status.detail = f"unavailable: {exc}"
        self.tts_statuses["kokoro-82m"] = kokoro_status

        # 3. Optional MLX zero-shot cloning model (lazy-loaded by default so boot stays <=5s)
        raw_clone_env = os.environ.get("BLUEBOX_CLONE_MODEL", "").strip()
        preload_clone = parse_bool_flag(os.environ.get("BLUEBOX_PRELOAD_CLONE", "0"))
        has_mlx_audio = importlib.util.find_spec("mlx_audio") is not None

        if raw_clone_env.lower() in CLONE_DISABLED_VALUES:
            self.clone_engine_name = "pocket-tts"
            self.clone_available = False
            self.tts_statuses[self.clone_engine_name] = EngineStatus(
                id=self.clone_engine_name,
                available=False,
                ready=False,
                detail="disabled via BLUEBOX_CLONE_MODEL",
            )
        elif not has_mlx_audio:
            self.clone_engine_name = clone_engine_name_for_spec(raw_clone_env or DEFAULT_CLONE_MODEL)
            self.clone_available = False
            self.tts_statuses[self.clone_engine_name] = EngineStatus(
                id=self.clone_engine_name,
                available=False,
                ready=False,
                detail="mlx-audio not installed (local voice cloning unavailable)",
            )
        else:
            if raw_clone_env:
                cached_dir = resolve_cached_hf_dir(raw_clone_env)
                self.clone_model_id = raw_clone_env
                self.clone_model_source = str(cached_dir) if cached_dir else raw_clone_env
                self.clone_engine_name = clone_engine_name_for_spec(raw_clone_env)
                self.clone_available = True
            else:
                cached_default = resolve_cached_hf_dir(DEFAULT_CLONE_MODEL)
                self.clone_engine_name = clone_engine_name_for_spec(DEFAULT_CLONE_MODEL)
                if cached_default is not None:
                    self.clone_model_id = DEFAULT_CLONE_MODEL
                    self.clone_model_source = str(cached_default)
                    self.clone_available = True
                else:
                    self.clone_available = False
                    self.tts_statuses[self.clone_engine_name] = EngineStatus(
                        id=self.clone_engine_name,
                        available=False,
                        ready=False,
                        detail=f"optional (cache {DEFAULT_CLONE_MODEL} or set BLUEBOX_CLONE_MODEL)",
                    )

            if self.clone_available:
                if preload_clone:
                    try:
                        self._ensure_clone_model_loaded_sync()
                    except HTTPException:
                        pass
                else:
                    self.tts_statuses[self.clone_engine_name] = EngineStatus(
                        id=self.clone_engine_name,
                        available=True,
                        ready=False,
                        warmup_ms=0.0,
                        detail=f"{self.clone_model_id} (cached, lazy-load on first clone synthesis)",
                    )

    def add_test_engines(self) -> None:
        for engine_id, statuses in (("test-synth", self.tts_statuses), ("test-stt", self.stt_statuses)):
            statuses[engine_id] = EngineStatus(
                id=engine_id, available=True, ready=True, detail="explicit BLUEBOX_VOICE_TEST_SYNTH=1 mode"
            )

    def _load_phonon_sync(self) -> None:
        # 1. Phonon-2 MLX (Apple Silicon offline cached)
        phonon_status = EngineStatus(id="phonon-2")
        t0 = time.perf_counter()
        try:
            from fermion import load_speech

            with self.mlx_lock:
                engine = load_speech("phonon-2")
                warmup_audio, _ = synthesize_test_tone("ready", sample_rate=16000)
                engine.transcribe_array(warmup_audio.astype(np.float32, copy=False))
            self.phonon = engine
            phonon_status.available = True
            phonon_status.ready = True
            phonon_status.warmup_ms = (time.perf_counter() - t0) * 1000.0
            phonon_status.detail = "Fermion Phonon-2 MLX (16kHz)"
        except (Exception, SystemExit) as exc:
            phonon_status.detail = f"unavailable: {exc}"
        self.stt_statuses["phonon-2"] = phonon_status

    def _load_whisper_and_fluid_sync(self) -> None:
        # Pre-import resampler concurrently so first audio request pays zero import overhead
        try:
            resample_float32(np.zeros(2400, dtype=np.float32), 24000, 16000)
        except Exception:
            pass

        # 2. Faster-Whisper tiny.en (local cache preferred)
        whisper_status = EngineStatus(id="faster-whisper")
        t0 = time.perf_counter()
        try:
            from faster_whisper import WhisperModel

            try:
                model = WhisperModel("tiny.en", device="cpu", compute_type="int8", local_files_only=True)
            except Exception:
                model = WhisperModel("tiny.en", device="cpu", compute_type="int8")
            list(model.transcribe(np.zeros(16000, dtype=np.float32), language="en")[0])
            self.whisper = model
            whisper_status.available = True
            whisper_status.ready = True
            whisper_status.warmup_ms = (time.perf_counter() - t0) * 1000.0
            whisper_status.detail = "faster-whisper tiny.en int8"
        except (Exception, SystemExit) as exc:
            whisper_status.detail = f"unavailable: {exc}"
        self.stt_statuses["faster-whisper"] = whisper_status

        # 3. Optional FluidAudio Parakeet-v3 CoreML CLI
        fluid_status = EngineStatus(id="parakeet-v3")
        fluid_bin = self._discover_fluidaudio()
        self.fluidaudio_model_dir = self._discover_fluidaudio_model_dir()
        if fluid_bin:
            self.fluidaudio_bin = fluid_bin
            fluid_status.available = True
            fluid_status.ready = True
            fluid_status.warmup_ms = 0.0
            fluid_status.detail = (
                f"{fluid_bin} (model cached)" if self.fluidaudio_model_dir else fluid_bin
            )
        else:
            fluid_status.detail = "fluidaudiocli not built/found on PATH"
        self.stt_statuses["parakeet-v3"] = fluid_status

    async def warmup(self) -> None:
        t0 = time.perf_counter()
        loop = asyncio.get_running_loop()
        # Run Kokoro + espeak-ng warmup on the persistent self.tts_executor thread because
        # phonemizer._BACKENDS_CACHE is threading.local(); other engines load in parallel.
        with concurrent.futures.ThreadPoolExecutor(max_workers=3, thread_name_prefix="bluebox-warmup") as pool:
            await asyncio.gather(
                loop.run_in_executor(pool, self._load_paradee_sync),
                loop.run_in_executor(self.tts_executor, self._load_kokoro_and_clone_sync),
                loop.run_in_executor(self.stt_executor, self._load_phonon_sync),
                loop.run_in_executor(pool, self._load_whisper_and_fluid_sync),
            )
        self.warmup_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        tts_ready = any(s.ready for s in self.tts_statuses.values())
        stt_ready = any(s.ready for s in self.stt_statuses.values())
        if tts_ready or stt_ready:
            self.status = "ready"
        else:
            self.status = "degraded"

    def default_tts_engine(self) -> str:
        if self.paradee is not None:
            return "paradee-8m"
        if self.kokoro is not None:
            return "kokoro-82m"
        if self.allow_test_synth:
            return "test-synth"
        return "none"

    def default_stt_engine(self) -> str:
        if self.phonon is not None:
            return "phonon-2"
        if self.whisper is not None:
            return "faster-whisper"
        if self.fluidaudio_bin is not None:
            return "parakeet-v3"
        if self.allow_test_synth:
            return "test-stt"
        return "none"

    def resolve_voice(self, voice_spec: Any) -> dict[str, Any]:
        if isinstance(voice_spec, dict):
            raw_id = str(voice_spec.get("id", "")).strip()
        elif isinstance(voice_spec, str):
            raw_id = voice_spec.strip()
        else:
            raw_id = ""
        voice_id = OPENAI_VOICE_ALIASES.get(raw_id.lower(), raw_id) if raw_id else "af_heart"
        if voice_id in self.voices:
            return self.voices[voice_id]
        # Allow any built-in Kokoro voice ID even if not in the 8 Paradee presets
        if self.kokoro is not None and voice_id not in self.deleted_voice_ids:
            try:
                available_kokoro = set(self.kokoro.get_voices())
                if voice_id in available_kokoro:
                    return {
                        "id": voice_id,
                        "name": voice_id,
                        "description": "Kokoro-82M voice",
                        "language": kokoro_lang_for_voice(voice_id, None),
                        "is_public": True,
                        "access": "public",
                        "created_at": "2026-01-01T00:00:00Z",
                        "engine": "EngineKokoro",
                        "cloned": False,
                        "consent_recorded": False,
                    }
            except Exception:
                pass
        raise HTTPException(status_code=404, detail=f"Voice not found: {voice_id}")

    def _select_tts_backend(self, model_id: str | None, voice: dict[str, Any]) -> str:
        if voice.get("cloned"):
            if self.is_clone_capable():
                return self.clone_engine_name
            raise HTTPException(
                status_code=501,
                detail=(
                    f"Cloned voice synthesis requires a local cloning model (e.g. {DEFAULT_CLONE_MODEL} "
                    "or BLUEBOX_CLONE_MODEL). Refusing to silently substitute another voice."
                ),
            )
        normalized = (model_id or "").strip().lower()
        if normalized in {"qwen3-tts", "pocket-tts", "clone"}:
            if self.is_clone_capable():
                return self.clone_engine_name
            raise HTTPException(
                status_code=501,
                detail=(
                    f"Local voice cloning model is not available. Cache {DEFAULT_CLONE_MODEL} "
                    "or configure BLUEBOX_CLONE_MODEL to enable it."
                ),
            )
        if normalized in {"kokoro", "kokoro-82m", "sonic-3", "sonic-3.6", "sonic-2"}:
            if self.kokoro is not None:
                return "kokoro-82m"
            if self.paradee is not None and voice["id"] in PARADEE_VOICES:
                return "paradee-8m"
        elif normalized in {"paradee", "paradee-8m", "paradee-8m-v1.3", "sonic-turbo"}:
            if self.paradee is not None and voice["id"] in PARADEE_VOICES:
                return "paradee-8m"
            if self.kokoro is not None:
                return "kokoro-82m"
        else:
            if self.paradee is not None and voice["id"] in PARADEE_VOICES:
                return "paradee-8m"
            if self.kokoro is not None:
                return "kokoro-82m"
            if self.paradee is not None:
                return "paradee-8m"

        if self.allow_test_synth:
            return "test-synth"
        raise HTTPException(status_code=503, detail="No local TTS engine is loaded and ready.")

    def _synthesize_clone_sync(
        self,
        transcript: str,
        voice: dict[str, Any],
        clamped_speed: float,
    ) -> tuple[np.ndarray, int, list[dict[str, Any]]]:
        model = self._ensure_clone_model_loaded_sync()
        voice_id = voice["id"]
        voice_dir = self.voices_dir / voice_id
        clip_path = voice_dir / "clip.wav"
        if voice.get("cloned") and not clip_path.is_file():
            raise HTTPException(status_code=404, detail=f"Reference audio clip missing for cloned voice: {voice_id}")

        with self.mlx_lock:
            if hasattr(model, "mimi") and hasattr(model, "_encode_audio"):
                if clip_path.is_file():
                    emb_path = voice_dir / "speaker.safetensors"
                    needs_encode = (
                        not emb_path.is_file()
                        or emb_path.stat().st_mtime < clip_path.stat().st_mtime
                    )
                    if needs_encode:
                        import mlx.core as mx

                        audio_mx = model._load_audio(str(clip_path))
                        emb = model._encode_audio(audio_mx)
                        mx.eval(emb)
                        mx.save_safetensors(str(emb_path), {"emb": emb})
                        try:
                            os.chmod(emb_path, 0o600)
                        except OSError:
                            pass
                    results = list(model.generate(text=transcript, voice=str(emb_path)))
                else:
                    results = list(model.generate(text=transcript))
            else:
                gen_params = inspect.signature(model.generate).parameters
                kwargs: dict[str, Any] = {"text": transcript}
                if clip_path.is_file() and "ref_audio" in gen_params:
                    kwargs["ref_audio"] = str(clip_path)
                ref_text = str(voice.get("ref_text") or "").strip()
                if ref_text and "ref_text" in gen_params:
                    kwargs["ref_text"] = ref_text
                if "speed" in gen_params:
                    kwargs["speed"] = clamped_speed
                results = list(model.generate(**kwargs))

        chunks: list[np.ndarray] = []
        sr = int(getattr(model, "sample_rate", 24000))
        for item in results:
            audio_data = getattr(item, "audio", item)
            item_sr = getattr(item, "sample_rate", None)
            if item_sr:
                sr = int(item_sr)
            part = np.asarray(audio_data, dtype=np.float32).reshape(-1)
            if part.size > 0:
                chunks.append(part)
        if not chunks:
            raise HTTPException(status_code=500, detail="Cloning model produced no audio")
        arr = np.concatenate(chunks) if len(chunks) > 1 else chunks[0]
        peak = float(np.max(np.abs(arr))) if arr.size > 0 else 0.0
        if peak > 1e-5:
            active = arr[np.abs(arr) > peak * 0.08]
            rms = float(np.sqrt(np.mean(active * active))) if active.size > 0 else float(np.sqrt(np.mean(arr * arr)))
            if rms > 1e-5:
                gain = min(12.0, 0.14 / rms)
                if peak * gain > 0.88:
                    gain = 0.88 / peak
                arr = np.clip(arr * gain, -0.88, 0.88).astype(np.float32)
        return arr, sr, []

    def _synthesize_sync(
        self,
        backend: str,
        transcript: str,
        voice: dict[str, Any],
        speed: float,
        language: str | None,
        want_timestamps: bool,
    ) -> tuple[np.ndarray, int, list[dict[str, Any]]]:
        clamped_speed = max(0.5, min(2.0, float(speed)))
        voice_id = voice["id"]
        if backend == "paradee-8m":
            if want_timestamps and hasattr(self.paradee, "with_timestamps"):
                audio, raw_words = self.paradee.with_timestamps(transcript, speed=clamped_speed, voice=voice_id)
                words = [
                    {"word": str(w), "start": round(float(s), 4), "end": round(float(e), 4)}
                    for (w, s, e) in (raw_words or [])
                ]
            else:
                audio = self.paradee(transcript, speed=clamped_speed, voice=voice_id)
                words = []
            arr = np.asarray(audio, dtype=np.float32).reshape(-1)
            sr = int(getattr(self.paradee, "sample_rate", 24000))
            return arr, sr, words

        if backend == "kokoro-82m":
            lang = kokoro_lang_for_voice(voice_id, language)
            samples, sr = self.kokoro.create(transcript, voice=voice_id, speed=clamped_speed, lang=lang)
            arr = np.asarray(samples, dtype=np.float32).reshape(-1)
            return arr, int(sr), []

        if backend in {"pocket-tts", "qwen3-tts"}:
            return self._synthesize_clone_sync(transcript, voice, clamped_speed)

        if backend == "test-synth":
            arr, words = synthesize_test_tone(transcript, sample_rate=24000, speed=clamped_speed)
            return arr, 24000, words if want_timestamps else []

        raise HTTPException(status_code=503, detail=f"Unsupported TTS backend: {backend}")

    async def synthesize(
        self,
        transcript: str,
        voice_spec: Any,
        model_id: str | None = None,
        language: str | None = None,
        speed: float = 1.0,
        volume: float = 1.0,
        container: str = "wav",
        encoding: str = "pcm_s16le",
        sample_rate: int = 24000,
        want_timestamps: bool = False,
    ) -> dict[str, Any]:
        if not transcript or not transcript.strip():
            raise HTTPException(status_code=400, detail="transcript must be non-empty")
        if len(transcript) > MAX_TRANSCRIPT_CHARS:
            raise HTTPException(
                status_code=400,
                detail=f"transcript exceeds maximum length ({MAX_TRANSCRIPT_CHARS} chars)",
            )
        if container not in VALID_CONTAINERS:
            raise HTTPException(status_code=400, detail=f"Unsupported container: {container}")
        if encoding not in VALID_ENCODINGS:
            raise HTTPException(status_code=400, detail=f"Unsupported encoding: {encoding}")
        if sample_rate not in VALID_SAMPLE_RATES:
            raise HTTPException(status_code=400, detail=f"Unsupported sample_rate: {sample_rate}")

        voice = self.resolve_voice(voice_spec)
        backend = self._select_tts_backend(model_id, voice)
        t0 = time.perf_counter()
        loop = asyncio.get_running_loop()
        async with self.tts_lock:
            samples, src_rate, words = await loop.run_in_executor(
                self.tts_executor,
                self._synthesize_sync,
                backend,
                transcript.strip(),
                voice,
                speed,
                language,
                want_timestamps,
            )
        audio_bytes, mime_type = await asyncio.to_thread(
            encode_audio_output,
            samples,
            src_rate=src_rate,
            container=container,
            encoding=encoding,
            sample_rate=sample_rate,
            volume=max(0.1, min(2.0, float(volume))),
        )
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "audio": audio_bytes,
            "mime_type": mime_type,
            "engine": backend,
            "voice_id": voice["id"],
            "sample_rate": sample_rate,
            "latency_ms": latency_ms,
            "words": words,
        }

    def _select_stt_backend(self, model: str | None) -> str:
        normalized = (model or "").strip().lower()
        if normalized in {"phonon-2", "phonon", "ink-2", "ink-whisper"}:
            if self.phonon is not None:
                return "phonon-2"
            if self.whisper is not None:
                return "faster-whisper"
        elif normalized in {"faster-whisper", "whisper", "whisper-1", "tiny.en"}:
            if self.whisper is not None:
                return "faster-whisper"
            if self.phonon is not None:
                return "phonon-2"
        elif normalized in {"parakeet", "parakeet-v3", "fluidaudio"}:
            if self.fluidaudio_bin is not None:
                return "parakeet-v3"
            if self.phonon is not None:
                return "phonon-2"
            if self.whisper is not None:
                return "faster-whisper"
        else:
            if self.phonon is not None:
                return "phonon-2"
            if self.whisper is not None:
                return "faster-whisper"
            if self.fluidaudio_bin is not None:
                return "parakeet-v3"
        if self.allow_test_synth:
            return "test-stt"
        raise HTTPException(status_code=503, detail="No local STT engine is loaded and ready.")

    def _transcribe_sync(
        self,
        backend: str,
        audio_16k: np.ndarray,
        language: str | None,
    ) -> tuple[str, str, list[dict[str, Any]]]:
        if len(audio_16k) == 0:
            return "", language or "en", []
        peak = float(np.max(np.abs(audio_16k), initial=0.0))
        if backend == "test-stt":
            return "bluebox local voice test transcript" if peak > 0.001 else "", language or "en", []
        audio = audio_16k
        if 0.0 < peak < 0.25:
            audio = audio * min(4.0, 0.25 / peak)

        if backend == "phonon-2":
            # Chunk long buffers safely (Phonon-2 operates best on <=11s segments)
            max_chunk = 160000
            parts: list[str] = []
            for start in range(0, len(audio), max_chunk):
                seg = audio[start : start + max_chunk]
                if len(seg) < 400:
                    continue
                with self.mlx_lock:
                    result = self.phonon.transcribe_array(seg.astype(np.float32, copy=False))
                seg_text = result[0] if isinstance(result, tuple) else str(result)
                cleaned = str(seg_text).strip()
                if cleaned:
                    parts.append(cleaned)
            return " ".join(parts).strip(), language or "en", []

        if backend == "faster-whisper":
            lang_arg = (language or "en").split("-")[0]
            segments, info = self.whisper.transcribe(
                audio.astype(np.float32, copy=False),
                language=lang_arg,
                word_timestamps=True,
            )
            texts: list[str] = []
            words: list[dict[str, Any]] = []
            for seg in segments:
                t = seg.text.strip()
                if t:
                    texts.append(t)
                for w in getattr(seg, "words", None) or []:
                    words.append(
                        {
                            "word": str(w.word).strip(),
                            "start": round(float(w.start), 4),
                            "end": round(float(w.end), 4),
                        }
                    )
            detected = getattr(info, "language", None) or lang_arg
            return " ".join(texts).strip(), detected, words

        if backend == "parakeet-v3" and self.fluidaudio_bin:
            tmp_path: str | None = None
            json_path: str | None = None
            try:
                wav_bytes, _ = encode_audio_output(audio, 16000, "wav", "pcm_s16le", 16000)
                with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_wav:
                    tmp_path = tmp_wav.name
                    tmp_wav.write(wav_bytes)
                with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tmp_json:
                    json_path = tmp_json.name
                cmd = [
                    self.fluidaudio_bin,
                    "transcribe",
                    tmp_path,
                    "--model-version",
                    "v3",
                    "--word-timestamps",
                    "--output-json",
                    json_path,
                ]
                if self.fluidaudio_model_dir:
                    cmd.extend(["--model-dir", self.fluidaudio_model_dir])
                try:
                    proc = subprocess.run(
                        cmd,
                        capture_output=True,
                        text=True,
                        timeout=30,
                        check=False,
                    )
                except subprocess.TimeoutExpired as exc:
                    raise HTTPException(status_code=504, detail="fluidaudiocli transcription timed out") from exc
                if proc.returncode != 0:
                    raise HTTPException(status_code=500, detail=f"fluidaudiocli failed: {proc.stderr.strip()}")
                words: list[dict[str, Any]] = []
                text_out = proc.stdout.strip()
                try:
                    raw_json = Path(json_path).read_text(encoding="utf-8")
                    if raw_json.strip():
                        parsed = json.loads(raw_json)
                        if isinstance(parsed, dict):
                            if isinstance(parsed.get("text"), str):
                                text_out = parsed["text"].strip()
                            for item in parsed.get("wordTimings") or []:
                                if isinstance(item, dict) and isinstance(item.get("word"), str):
                                    words.append(
                                        {
                                            "word": item["word"].strip(),
                                            "start": round(float(item.get("startTime", 0.0)), 4),
                                            "end": round(float(item.get("endTime", 0.0)), 4),
                                        }
                                    )
                except Exception:
                    pass
                return text_out, language or "en", words
            finally:
                for p in (tmp_path, json_path):
                    if p:
                        try:
                            os.unlink(p)
                        except OSError:
                            pass

        raise HTTPException(status_code=503, detail=f"Unsupported STT backend: {backend}")

    async def transcribe(
        self,
        raw_audio: bytes,
        encoding: str = "pcm_s16le",
        sample_rate: int = 16000,
        model: str | None = None,
        language: str | None = None,
        allow_container: bool = True,
    ) -> dict[str, Any]:
        validated_encoding = validate_encoding(encoding)
        audio_16k, duration = await asyncio.to_thread(
            decode_audio_to_float32,
            raw_audio,
            encoding=validated_encoding,
            sample_rate=sample_rate,
            target_rate=16000,
            allow_container=allow_container,
        )
        backend = self._select_stt_backend(model)
        t0 = time.perf_counter()
        loop = asyncio.get_running_loop()
        async with self.stt_lock:
            text, detected_lang, words = await loop.run_in_executor(
                self.stt_executor,
                self._transcribe_sync,
                backend,
                audio_16k,
                language,
            )
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "text": text,
            "duration": round(duration, 4),
            "language": detected_lang,
            "engine": backend,
            "latency_ms": latency_ms,
            "words": words,
        }


def parse_sample_rate_param(raw: Any, default: int) -> int:
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return default
    try:
        value = int(raw)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid sample_rate: {raw}") from exc
    if value not in VALID_SAMPLE_RATES:
        raise HTTPException(status_code=400, detail=f"Unsupported sample_rate: {value}")
    return value


def parse_float_param(raw: Any, default: float, name: str) -> float:
    if raw is None:
        return default
    try:
        value = float(raw)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid {name}: {raw}") from exc
    if not math.isfinite(value):
        raise HTTPException(status_code=400, detail=f"Invalid {name}: {raw}")
    return value


async def read_upload_bounded(upload: UploadFile, max_bytes: int, label: str) -> bytes:
    buf = bytearray()
    while True:
        chunk = await upload.read(65536)
        if not chunk:
            break
        if len(buf) + len(chunk) > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"{label} exceeds maximum size ({max_bytes} bytes)",
            )
        buf.extend(chunk)
    return bytes(buf)


async def read_body_bounded(request: Request, max_bytes: int, label: str) -> bytes:
    cl = request.headers.get("content-length")
    if cl is not None:
        try:
            if int(cl) > max_bytes:
                raise HTTPException(
                    status_code=413,
                    detail=f"{label} exceeds maximum size ({max_bytes} bytes)",
                )
        except ValueError:
            pass
    buf = bytearray()
    async for chunk in request.stream():
        if len(buf) + len(chunk) > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"{label} exceeds maximum size ({max_bytes} bytes)",
            )
        buf.extend(chunk)
    return bytes(buf)


def write_bytes_0600(target: Path, data: bytes) -> None:
    fd = os.open(str(target), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, data)
    finally:
        os.close(fd)
    try:
        os.chmod(target, 0o600)
    except OSError:
        pass


async def parse_json_object(request: Request) -> dict[str, Any]:
    raw = await read_body_bounded(request, 256 * 1024, "JSON request body")
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid JSON body") from exc
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=400, detail="Request body must be a JSON object")
    return parsed


def verify_auth(state: VoiceDaemonState, api_key_header: str | None, auth_header: str | None, query_key: str | None = None) -> None:
    if not state.api_key:
        return
    provided = api_key_header or query_key or ""
    if not provided and auth_header and auth_header.lower().startswith("bearer "):
        provided = auth_header[7:].strip()
    if not provided or not hmac.compare_digest(provided, state.api_key):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")


def is_loopback_url(url: str) -> bool:
    try:
        return urlsplit(url).hostname in {"127.0.0.1", "localhost", "::1"}
    except ValueError:
        return False


class LocalCallersOnly:
    """Refuses websites and other computers; the Bluebox server is the only public door."""

    def __init__(self, app: Any) -> None:
        self.app = app

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] in {"http", "websocket"}:
            headers = {key.decode("latin-1").lower(): value.decode("latin-1") for key, value in scope["headers"]}
            origin = headers.get("origin")
            if not is_loopback_url(f"//{headers.get('host', '')}") or (origin is not None and not is_loopback_url(origin)):
                if scope["type"] == "websocket":
                    await receive()
                    await send({"type": "websocket.close", "code": 1008})
                else:
                    await send({"type": "http.response.start", "status": 403, "headers": [(b"content-type", b"application/json")]})
                    await send({"type": "http.response.body", "body": b'{"detail":"This voice worker only answers programs on this computer"}'})
                return
        await self.app(scope, receive, send)


def create_app(data_dir: Path, api_key: str | None = None, skip_warmup: bool = False) -> FastAPI:
    allow_test_synth = parse_bool_flag(os.environ.get("BLUEBOX_VOICE_TEST_SYNTH", "0"))
    state = VoiceDaemonState(
        data_dir=data_dir,
        api_key=api_key,
        allow_test_synth=allow_test_synth,
    )
    state.init_voices()

    def present_voice(voice: dict[str, Any]) -> dict[str, Any]:
        if not voice.get("cloned"):
            return voice
        out = dict(voice)
        out["clone_ready"] = state.is_clone_capable()
        return out

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if allow_test_synth:
            state.add_test_engines()
        if skip_warmup:
            state.status = "ready" if allow_test_synth else "degraded"
        else:
            state.warmup_task = asyncio.create_task(state.warmup())
        try:
            yield
        finally:
            if state.warmup_task and not state.warmup_task.done():
                state.warmup_task.cancel()
            state.tts_executor.shutdown(wait=False, cancel_futures=True)
            state.stt_executor.shutdown(wait=False, cancel_futures=True)

    app = FastAPI(title="Bluebox Local Voice Daemon", version="0.1.0", lifespan=lifespan)
    app.add_middleware(LocalCallersOnly)

    @app.middleware("http")
    async def cartesia_headers(request: Request, call_next):
        raw_version = (request.headers.get("Cartesia-Version") or "").strip()
        version = raw_version if CARTESIA_VERSION_RE.fullmatch(raw_version) else CARTESIA_DEFAULT_VERSION
        response = await call_next(request)
        response.headers["Cartesia-Version"] = version
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Cache-Control", "no-store")
        return response

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "ok": state.status in {"warming", "ready"},
            "status": state.status,
            "engines": {
                "tts": [s.to_dict() for s in state.tts_statuses.values()],
                "stt": [s.to_dict() for s in state.stt_statuses.values()],
            },
            "warmupMs": state.warmup_ms,
            "activeVoices": len(state.voices),
            "defaultTtsEngine": state.default_tts_engine(),
            "defaultSttEngine": state.default_stt_engine(),
            "cloneCapable": state.is_clone_capable(),
        }

    async def handle_tts_bytes(request: Request) -> Response:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        body = await parse_json_object(request)
        fmt = body.get("output_format") if isinstance(body.get("output_format"), dict) else {}
        gen = body.get("generation_config") if isinstance(body.get("generation_config"), dict) else {}
        result = await state.synthesize(
            transcript=str(body.get("transcript", "")),
            voice_spec=body.get("voice", "af_heart"),
            model_id=body.get("model_id"),
            language=body.get("language"),
            speed=parse_float_param(gen.get("speed"), 1.0, "speed"),
            volume=parse_float_param(gen.get("volume"), 1.0, "volume"),
            container=str(fmt.get("container", "wav")),
            encoding=str(fmt.get("encoding", "pcm_s16le")),
            sample_rate=parse_sample_rate_param(fmt.get("sample_rate"), 24000),
            want_timestamps=False,
        )
        return Response(
            content=result["audio"],
            media_type=result["mime_type"],
            headers={
                "X-Bluebox-Engine": str(result["engine"]),
                "X-Bluebox-Voice-Id": str(result["voice_id"]),
                "X-Bluebox-Latency-Ms": str(result["latency_ms"]),
            },
        )

    app.add_api_route("/tts/bytes", handle_tts_bytes, methods=["POST"])
    app.add_api_route("/v1/tts/bytes", handle_tts_bytes, methods=["POST"])

    @app.post("/v1/audio/speech")
    async def openai_speech(request: Request) -> Response:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        body = await parse_json_object(request)
        resp_fmt = str(body.get("response_format", "wav") or "wav").strip().lower()
        if resp_fmt == "pcm":
            container, encoding = "raw", "pcm_s16le"
        elif resp_fmt == "mp3":
            container, encoding = "mp3", "pcm_s16le"
        elif resp_fmt == "wav":
            container, encoding = "wav", "pcm_s16le"
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported response_format: {resp_fmt}")
        result = await state.synthesize(
            transcript=str(body.get("input", "")),
            voice_spec=body.get("voice", "af_heart"),
            model_id=body.get("model"),
            speed=parse_float_param(body.get("speed"), 1.0, "speed"),
            container=container,
            encoding=encoding,
            sample_rate=parse_sample_rate_param(body.get("sample_rate"), 24000),
        )
        return Response(
            content=result["audio"],
            media_type=result["mime_type"],
            headers={
                "X-Bluebox-Engine": str(result["engine"]),
                "X-Bluebox-Voice-Id": str(result["voice_id"]),
                "X-Bluebox-Latency-Ms": str(result["latency_ms"]),
            },
        )

    async def handle_list_voices(request: Request) -> dict[str, Any]:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        return {"data": [present_voice(v) for v in state.voices.values()]}

    app.add_api_route("/voices", handle_list_voices, methods=["GET"])
    app.add_api_route("/v1/voices", handle_list_voices, methods=["GET"])

    async def handle_get_voice(voice_id: str, request: Request) -> dict[str, Any]:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        if voice_id not in state.voices:
            raise HTTPException(status_code=404, detail=f"Voice not found: {voice_id}")
        return present_voice(state.voices[voice_id])

    app.add_api_route("/voices/{voice_id}", handle_get_voice, methods=["GET"])
    app.add_api_route("/v1/voices/{voice_id}", handle_get_voice, methods=["GET"])

    async def handle_delete_voice(voice_id: str, request: Request) -> Response:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        if voice_id not in state.voices:
            raise HTTPException(status_code=404, detail=f"Voice not found: {voice_id}")
        removed = state.voices.pop(voice_id)
        state.deleted_voice_ids.add(voice_id)
        if removed.get("cloned") and SAFE_VOICE_ID_RE.fullmatch(voice_id):
            voices_root = state.voices_dir.resolve()
            target_dir = (state.voices_dir / voice_id).resolve()
            if target_dir.is_dir() and target_dir != voices_root and target_dir.is_relative_to(voices_root):
                shutil.rmtree(target_dir, ignore_errors=True)
        return Response(status_code=204)

    app.add_api_route("/voices/{voice_id}", handle_delete_voice, methods=["DELETE"])
    app.add_api_route("/v1/voices/{voice_id}", handle_delete_voice, methods=["DELETE"])

    async def handle_clone_voice(
        request: Request,
        clip: UploadFile = File(...),
        name: str = Form(...),
        description: str = Form(""),
        language: str = Form("en-US"),
        access: str = Form("private"),
        mode: str = Form(""),
        consent: str = Form(""),
        speaker_consent: str = Form(""),
        ref_text: str = Form(""),
    ) -> JSONResponse:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        has_consent = parse_bool_flag(speaker_consent) or parse_bool_flag(consent)
        if not has_consent:
            raise HTTPException(
                status_code=400,
                detail="Explicit speaker consent is required to clone a voice (set speaker_consent=true).",
            )
        clean_name = name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Voice name must be non-empty.")

        raw_clip = await read_upload_bounded(clip, MAX_CLONE_CLIP_BYTES, "Voice clone clip")
        if not raw_clip or len(raw_clip) < 64:
            raise HTTPException(status_code=400, detail="Voice clone clip is empty or too short.")

        samples_24k, duration = await asyncio.to_thread(decode_audio_to_float32, raw_clip, target_rate=24000)
        if duration < 0.25 or duration > 65.0:
            raise HTTPException(
                status_code=400,
                detail=f"Voice clone clip duration ({duration:.2f}s) must be between 0.25s and 60s.",
            )

        voice_id = f"clone_{slugify(clean_name, 'voice')}_{uuid.uuid4().hex[:8]}"
        resolved_access = "public" if (access or mode).strip().lower() == "public" else "private"
        voice_obj: dict[str, Any] = {
            "id": voice_id,
            "name": clean_name,
            "description": description.strip() or f"Cloned local voice ({duration:.1f}s clip)",
            "language": language.strip() or "en-US",
            "is_public": resolved_access == "public",
            "access": resolved_access,
            "created_at": now_iso(),
            "engine": "EngineQwenClone",
            "cloned": True,
            "consent_recorded": True,
            "clone_ready": state.is_clone_capable(),
        }
        if ref_text.strip():
            voice_obj["ref_text"] = ref_text.strip()

        voice_dir = state.voices_dir / voice_id
        voice_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(voice_dir, 0o700)

        wav_bytes, _ = await asyncio.to_thread(encode_audio_output, samples_24k, 24000, "wav", "pcm_s16le", 24000)
        clip_path = voice_dir / "clip.wav"
        meta_path = voice_dir / "voice.json"
        write_bytes_0600(clip_path, wav_bytes)
        write_bytes_0600(meta_path, json.dumps(voice_obj, indent=2).encode("utf-8"))

        state.voices[voice_id] = voice_obj
        return JSONResponse(status_code=201, content=voice_obj)

    app.add_api_route("/voices/clone", handle_clone_voice, methods=["POST"])
    app.add_api_route("/v1/voices/clone", handle_clone_voice, methods=["POST"])

    @app.post("/stt/transcribe")
    @app.post("/v1/stt/transcribe")
    async def stt_transcribe(request: Request) -> dict[str, Any]:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        ctype = (request.headers.get("content-type") or "").lower()
        model = request.query_params.get("model")
        language = request.query_params.get("language")
        encoding = validate_encoding(request.query_params.get("encoding"), "pcm_s16le")
        sample_rate = parse_sample_rate_param(request.query_params.get("sample_rate"), 16000)

        if "multipart/form-data" in ctype:
            form = await request.form()
            upload = form.get("file") or form.get("audio")
            if upload is None or not hasattr(upload, "read"):
                raise HTTPException(status_code=400, detail="Missing audio file field in multipart form")
            raw_audio = await read_upload_bounded(upload, MAX_STT_BUFFER_BYTES, "STT audio upload")  # type: ignore[arg-type]
            model = str(form.get("model") or model or "") or None
            language = str(form.get("language") or language or "") or None
        else:
            raw_audio = await read_body_bounded(request, MAX_STT_BUFFER_BYTES, "STT audio payload")

        if not raw_audio:
            raise HTTPException(status_code=400, detail="Empty audio payload")
        return await state.transcribe(
            raw_audio=raw_audio,
            encoding=encoding,
            sample_rate=sample_rate,
            model=model,
            language=language,
        )

    @app.post("/v1/audio/transcriptions")
    async def openai_transcriptions(
        request: Request,
        file: UploadFile = File(...),
        model: str = Form("phonon-2"),
        language: str = Form("en"),
        response_format: str = Form("json"),
    ) -> Response:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        raw_audio = await read_upload_bounded(file, MAX_STT_BUFFER_BYTES, "Uploaded audio file")
        if not raw_audio:
            raise HTTPException(status_code=400, detail="Uploaded audio file is empty")
        result = await state.transcribe(raw_audio=raw_audio, model=model, language=language)
        if response_format == "text":
            return PlainTextResponse(content=result["text"])
        if response_format == "verbose_json":
            return JSONResponse(content=result)
        return JSONResponse(content={"text": result["text"]})

    async def handle_tts_ws(websocket: WebSocket) -> None:
        try:
            verify_auth(
                state,
                websocket.headers.get("X-API-Key"),
                websocket.headers.get("Authorization"),
                websocket.query_params.get("api_key"),
            )
        except HTTPException:
            await websocket.close(code=4401)
            return

        await websocket.accept()
        ws_send_lock = asyncio.Lock()
        flush_counters: dict[str, int] = {}
        context_defaults: dict[str, dict[str, Any]] = {}
        context_runners: dict[str, tuple[asyncio.Event, asyncio.Queue[dict[str, Any] | None], asyncio.Task[None]]] = {}

        async def send_frame(data: dict[str, Any]) -> None:
            async with ws_send_lock:
                await websocket.send_json(data)

        async def run_context_worker(
            ctx_id: str,
            cancel_event: asyncio.Event,
            queue: asyncio.Queue[dict[str, Any] | None],
        ) -> None:
            try:
                while True:
                    item = await queue.get()
                    if item is None or cancel_event.is_set():
                        return
                    transcript: str = item["transcript"]
                    is_continue: bool = item["is_continue"]
                    flush_id: int | None = item["flush_id"]
                    want_timestamps: bool = item["want_timestamps"]
                    if transcript.strip():
                        try:
                            res = await state.synthesize(
                                transcript=transcript,
                                voice_spec=item["voice_spec"],
                                model_id=item["model_id"],
                                language=item["language"],
                                speed=item["speed"],
                                volume=item["volume"],
                                container=item["container"],
                                encoding=item["encoding"],
                                sample_rate=item["sample_rate"],
                                want_timestamps=want_timestamps,
                            )
                        except HTTPException as exc:
                            if not cancel_event.is_set():
                                await send_frame(
                                    {
                                        "type": "error",
                                        "context_id": ctx_id,
                                        "status_code": exc.status_code,
                                        "done": True,
                                        "error": str(exc.detail),
                                    }
                                )
                            if not is_continue:
                                flush_counters.pop(ctx_id, None)
                                return
                            continue

                        if cancel_event.is_set():
                            return

                        audio_bytes: bytes = res["audio"]
                        chunk_size = 8192
                        step_time = res["latency_ms"]
                        for offset in range(0, len(audio_bytes), chunk_size):
                            if cancel_event.is_set():
                                return
                            piece = audio_bytes[offset : offset + chunk_size]
                            frame: dict[str, Any] = {
                                "type": "chunk",
                                "context_id": ctx_id,
                                "status_code": 206,
                                "done": False,
                                "data": base64.b64encode(piece).decode("ascii"),
                                "step_time": step_time if offset == 0 else 0.0,
                            }
                            if flush_id is not None:
                                frame["flush_id"] = flush_id
                            await send_frame(frame)

                        if want_timestamps and res["words"] and not cancel_event.is_set():
                            ts_frame: dict[str, Any] = {
                                "type": "timestamps",
                                "context_id": ctx_id,
                                "status_code": 206,
                                "done": False,
                                "word_timestamps": {
                                    "words": [w["word"] for w in res["words"]],
                                    "start": [w["start"] for w in res["words"]],
                                    "end": [w["end"] for w in res["words"]],
                                },
                            }
                            if flush_id is not None:
                                ts_frame["flush_id"] = flush_id
                            await send_frame(ts_frame)

                    if flush_id is not None and not cancel_event.is_set():
                        await send_frame(
                            {
                                "type": "flush_done",
                                "context_id": ctx_id,
                                "status_code": 200,
                                "done": False,
                                "flush_id": flush_id,
                            }
                        )

                    if not is_continue:
                        flush_counters.pop(ctx_id, None)
                        if not cancel_event.is_set():
                            await send_frame(
                                {"type": "done", "context_id": ctx_id, "status_code": 200, "done": True}
                            )
                        return
            except asyncio.CancelledError:
                return
            finally:
                current = context_runners.get(ctx_id)
                if current is not None and current[0] is cancel_event:
                    context_runners.pop(ctx_id, None)

        try:
            while True:
                raw_msg = await websocket.receive_text()
                if len(raw_msg.encode("utf-8")) > MAX_TTS_WS_FRAME_BYTES:
                    await send_frame(
                        {
                            "type": "error",
                            "status_code": 413,
                            "done": True,
                            "error": f"WebSocket frame exceeds maximum size ({MAX_TTS_WS_FRAME_BYTES} bytes)",
                        }
                    )
                    continue
                try:
                    payload = json.loads(raw_msg)
                except json.JSONDecodeError:
                    await send_frame(
                        {"type": "error", "status_code": 400, "done": True, "error": "Invalid JSON frame"}
                    )
                    continue
                if not isinstance(payload, dict):
                    await send_frame(
                        {"type": "error", "status_code": 400, "done": True, "error": "JSON frame must be an object"}
                    )
                    continue

                context_id = str(payload.get("context_id") or uuid.uuid4().hex)
                if payload.get("cancel"):
                    runner = context_runners.pop(context_id, None)
                    context_defaults.pop(context_id, None)
                    flush_counters.pop(context_id, None)
                    if runner is not None:
                        cancel_event, _, task = runner
                        cancel_event.set()
                        task.cancel()
                        try:
                            await task
                        except asyncio.CancelledError:
                            pass
                    await send_frame(
                        {"type": "done", "context_id": context_id, "status_code": 200, "done": True}
                    )
                    continue

                prev_defaults = context_defaults.get(context_id, {})
                raw_fmt = payload.get("output_format") if isinstance(payload.get("output_format"), dict) else {}
                raw_gen = payload.get("generation_config") if isinstance(payload.get("generation_config"), dict) else {}
                fmt = {**prev_defaults.get("output_format", {}), **raw_fmt}
                gen = {**prev_defaults.get("generation_config", {}), **raw_gen}
                voice_spec = payload["voice"] if "voice" in payload and payload["voice"] is not None else prev_defaults.get("voice", "af_heart")
                model_id = payload["model_id"] if "model_id" in payload and payload["model_id"] is not None else prev_defaults.get("model_id")
                language = payload["language"] if "language" in payload and payload["language"] is not None else prev_defaults.get("language")
                want_timestamps = bool(
                    payload["add_timestamps"] if "add_timestamps" in payload else prev_defaults.get("add_timestamps", False)
                )
                is_continue = bool(payload.get("continue", False))
                want_flush = bool(payload.get("flush", False))

                try:
                    speed = parse_float_param(gen.get("speed"), 1.0, "speed")
                    volume = parse_float_param(gen.get("volume"), 1.0, "volume")
                    sample_rate = parse_sample_rate_param(fmt.get("sample_rate"), 24000)
                    container = str(fmt.get("container", "raw"))
                    encoding = validate_encoding(str(fmt.get("encoding", "pcm_s16le")), "pcm_s16le")
                except HTTPException as exc:
                    await send_frame(
                        {
                            "type": "error",
                            "context_id": context_id,
                            "status_code": exc.status_code,
                            "done": True,
                            "error": str(exc.detail),
                        }
                    )
                    continue

                if is_continue:
                    if context_id not in context_defaults and len(context_defaults) >= MAX_TTS_WS_CONTEXTS:
                        oldest_key = next(iter(context_defaults))
                        context_defaults.pop(oldest_key, None)
                        flush_counters.pop(oldest_key, None)
                    context_defaults[context_id] = {
                        "voice": voice_spec,
                        "model_id": model_id,
                        "language": language,
                        "output_format": fmt,
                        "generation_config": gen,
                        "add_timestamps": want_timestamps,
                    }
                else:
                    context_defaults.pop(context_id, None)

                flush_id: int | None = None
                if want_flush:
                    flush_counters[context_id] = flush_counters.get(context_id, 0) + 1
                    flush_id = flush_counters[context_id]

                runner = context_runners.get(context_id)
                if runner is None or runner[2].done():
                    if context_id not in context_runners and len(context_runners) >= MAX_TTS_WS_CONTEXTS:
                        await send_frame(
                            {
                                "type": "error",
                                "context_id": context_id,
                                "status_code": 429,
                                "done": True,
                                "error": f"Too many concurrent TTS contexts (max {MAX_TTS_WS_CONTEXTS})",
                            }
                        )
                        continue
                    cancel_event = asyncio.Event()
                    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue(maxsize=MAX_TTS_WS_QUEUE_ITEMS)
                    task = asyncio.create_task(run_context_worker(context_id, cancel_event, queue))
                    runner = (cancel_event, queue, task)
                    context_runners[context_id] = runner

                try:
                    runner[1].put_nowait(
                        {
                            "transcript": str(payload.get("transcript", "")),
                            "is_continue": is_continue,
                            "flush_id": flush_id,
                            "want_timestamps": want_timestamps,
                            "voice_spec": voice_spec,
                            "model_id": model_id,
                            "language": language,
                            "speed": speed,
                            "volume": volume,
                            "container": container,
                            "encoding": encoding,
                            "sample_rate": sample_rate,
                        }
                    )
                except asyncio.QueueFull:
                    await send_frame(
                        {
                            "type": "error",
                            "context_id": context_id,
                            "status_code": 429,
                            "done": True,
                            "error": "TTS context queue is full",
                        }
                    )
        except WebSocketDisconnect:
            return
        finally:
            for cancel_event, _, task in list(context_runners.values()):
                cancel_event.set()
                task.cancel()
            context_runners.clear()

    app.add_api_websocket_route("/tts/websocket", handle_tts_ws)
    app.add_api_websocket_route("/v1/tts/websocket", handle_tts_ws)

    async def handle_stt_ws(websocket: WebSocket) -> None:
        try:
            verify_auth(
                state,
                websocket.headers.get("X-API-Key"),
                websocket.headers.get("Authorization"),
                websocket.query_params.get("api_key"),
            )
        except HTTPException:
            await websocket.close(code=4401)
            return

        await websocket.accept()
        request_id = f"stt_{uuid.uuid4().hex[:12]}"
        model = websocket.query_params.get("model")
        try:
            encoding = validate_encoding(websocket.query_params.get("encoding"), "pcm_s16le")
            sample_rate = parse_sample_rate_param(websocket.query_params.get("sample_rate"), 16000)
        except HTTPException as exc:
            await websocket.send_json(
                {
                    "type": "error",
                    "request_id": request_id,
                    "status_code": exc.status_code,
                    "error": str(exc.detail),
                }
            )
            await websocket.close(code=4400)
            return
        language = websocket.query_params.get("language", "en")
        buf = bytearray()

        async def flush_transcript(is_final: bool) -> None:
            if not buf:
                return
            raw = bytes(buf)
            if is_final:
                buf.clear()
            try:
                res = await state.transcribe(
                    raw_audio=raw,
                    encoding=encoding,
                    sample_rate=sample_rate,
                    model=model,
                    language=language,
                    allow_container=False,
                )
                await websocket.send_json(
                    {
                        "type": "transcript",
                        "request_id": request_id,
                        "is_final": is_final,
                        "text": res["text"],
                        "duration": res["duration"],
                        "language": res["language"],
                        "words": res["words"],
                    }
                )
            except HTTPException as exc:
                await websocket.send_json(
                    {
                        "type": "error",
                        "request_id": request_id,
                        "status_code": exc.status_code,
                        "error": str(exc.detail),
                    }
                )

        try:
            while True:
                message = await websocket.receive()
                if message.get("type") == "websocket.disconnect":
                    break
                if message.get("bytes") is not None:
                    incoming = message["bytes"]
                    if len(buf) + len(incoming) > MAX_STT_BUFFER_BYTES:
                        buf.clear()
                        await websocket.send_json(
                            {
                                "type": "error",
                                "request_id": request_id,
                                "status_code": 413,
                                "error": f"STT audio buffer exceeded maximum size ({MAX_STT_BUFFER_BYTES} bytes)",
                            }
                        )
                        await websocket.close(code=1009)
                        return
                    buf.extend(incoming)
                    continue
                text_frame = message.get("text")
                if text_frame is None:
                    continue
                trimmed = text_frame.strip()
                cmd = trimmed.lower()
                if trimmed.startswith("{"):
                    try:
                        parsed = json.loads(trimmed)
                        cmd = str(parsed.get("type", "")).lower()
                        if cmd == "config" and isinstance(parsed.get("language_hints"), list) and parsed["language_hints"]:
                            language = str(parsed["language_hints"][0])
                            continue
                    except json.JSONDecodeError:
                        pass
                if cmd == "finalize":
                    await flush_transcript(is_final=True)
                elif cmd in {"done", "close"}:
                    await flush_transcript(is_final=True)
                    await websocket.send_json({"type": "done", "request_id": request_id})
                    await websocket.close(code=1000)
                    return
        except WebSocketDisconnect:
            return

    app.add_api_websocket_route("/stt/websocket", handle_stt_ws)
    app.add_api_websocket_route("/v1/stt/websocket", handle_stt_ws)

    return app


def main() -> None:
    parser = argparse.ArgumentParser(description="Bluebox Unified Local Voice Daemon")
    parser.add_argument("--host", default=os.environ.get("BLUEBOX_VOICE_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("BLUEBOX_VOICE_PORT", "4291")))
    parser.add_argument("--data-dir", default=os.environ.get("BLUEBOX_DATA_DIR", str(Path.home() / ".bluebox")))
    parser.add_argument("--no-warmup", action="store_true", help="Skip background engine warmup on startup")
    args = parser.parse_args()

    import uvicorn

    api_key = os.environ.get("BLUEBOX_API_KEY", "").strip() or None
    app = create_app(data_dir=Path(args.data_dir).expanduser(), api_key=api_key, skip_warmup=args.no_warmup)
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
