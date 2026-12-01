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
import hmac
import io
import json
import math
import os
import re
import shutil
import struct
import subprocess
import tempfile
import time
import uuid
import wave
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, PlainTextResponse

CARTESIA_DEFAULT_VERSION = "2026-08-14"
VALID_SAMPLE_RATES = {8000, 16000, 22050, 24000, 44100, 48000}
VALID_ENCODINGS = {"pcm_s16le", "pcm_f32le", "pcm_mulaw", "pcm_alaw"}
VALID_CONTAINERS = {"wav", "raw", "mp3"}
MAX_STT_BUFFER_BYTES = 10 * 1024 * 1024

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


def kokoro_lang_for_voice(voice_id: str, requested_lang: str | None) -> str:
    if requested_lang:
        low = requested_lang.strip().lower()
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
    prefix = voice_id[:1].lower()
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


def decode_audio_to_float32_16k(
    raw: bytes,
    encoding: str = "pcm_s16le",
    sample_rate: int = 16000,
) -> tuple[np.ndarray, float]:
    if not raw:
        return np.zeros(0, dtype=np.float32), 0.0

    # Auto-detect container formats (WAV, FLAC, OGG, MP3, M4A)
    is_container = (
        raw[:4] in {b"RIFF", b"fLaC", b"OggS", b"ID3\x03", b"ID3\x04"}
        or (len(raw) >= 8 and raw[4:8] == b"ftyp")
        or (len(raw) >= 2 and raw[0] == 0xFF and (raw[1] & 0xE0) == 0xE0)
    )
    if is_container:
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
                proc = subprocess.run(
                    [ffmpeg_bin, "-v", "error", "-i", "pipe:0", "-f", "f32le", "-ac", "1", "-ar", "16000", "pipe:1"],
                    input=raw,
                    capture_output=True,
                    check=False,
                )
                if proc.returncode != 0:
                    raise HTTPException(status_code=400, detail="Failed to decode uploaded audio")
                samples_f32 = np.frombuffer(proc.stdout, dtype="<f4").copy()
                sr = 16000
        duration = float(len(samples_f32)) / float(max(sr, 1))
        return resample_float32(samples_f32, sr, 16000), duration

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
    return resample_float32(samples_f32, sample_rate, 16000), duration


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
            check=False,
        )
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
    phonon: Any = None
    whisper: Any = None
    fluidaudio_bin: str | None = None
    tts_statuses: dict[str, EngineStatus] = field(default_factory=dict)
    stt_statuses: dict[str, EngineStatus] = field(default_factory=dict)
    voices: dict[str, dict[str, Any]] = field(default_factory=dict)
    deleted_voice_ids: set[str] = field(default_factory=set)
    tts_executor: concurrent.futures.ThreadPoolExecutor = field(
        default_factory=lambda: concurrent.futures.ThreadPoolExecutor(max_workers=1, thread_name_prefix="bluebox-tts")
    )
    stt_executor: concurrent.futures.ThreadPoolExecutor = field(
        default_factory=lambda: concurrent.futures.ThreadPoolExecutor(max_workers=1, thread_name_prefix="bluebox-stt")
    )
    tts_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    stt_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    warmup_task: asyncio.Task[None] | None = None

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
        for entry in sorted(self.voices_dir.iterdir()):
            if not entry.is_dir():
                continue
            meta_file = entry / "voice.json"
            if not meta_file.is_file():
                continue
            try:
                meta = json.loads(meta_file.read_text(encoding="utf-8"))
                vid = str(meta.get("id", "")).strip()
                if vid and meta.get("consent_recorded", False):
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
        found = shutil.which("fluidaudiocli")
        if not found:
            return None
        resolved = os.path.realpath(found)
        if os.path.isfile(resolved) and os.access(resolved, os.X_OK):
            return resolved
        return None

    def _load_tts_engines_sync(self) -> None:
        # 1. Paradee-8M-v1.3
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

        # 2. Kokoro-82M ONNX
        kokoro_status = EngineStatus(id="kokoro-82m")
        t0 = time.perf_counter()
        try:
            paths = self._discover_kokoro_paths()
            if paths is None:
                kokoro_status.detail = "model files not cached (kokoro-v1.0*.onnx + voices-v1.0.bin)"
            else:
                from kokoro_onnx import Kokoro

                model_path, voices_path = paths
                kokoro = Kokoro(str(model_path), str(voices_path))
                kokoro.create("Ready.", voice="af_heart", speed=1.0, lang="en-us")
                self.kokoro = kokoro
                kokoro_status.available = True
                kokoro_status.ready = True
                kokoro_status.warmup_ms = (time.perf_counter() - t0) * 1000.0
                kokoro_status.detail = f"{model_path.name} (24kHz)"
        except (Exception, SystemExit) as exc:
            kokoro_status.detail = f"unavailable: {exc}"
        self.tts_statuses["kokoro-82m"] = kokoro_status

        # 3. Optional MLX cloning model (only if explicitly configured via BLUEBOX_CLONE_MODEL)
        clone_status = EngineStatus(id="qwen3-tts")
        clone_spec = os.environ.get("BLUEBOX_CLONE_MODEL", "").strip()
        if clone_spec:
            t0 = time.perf_counter()
            try:
                from mlx_audio.tts.utils import load_model

                self.clone_model = load_model(clone_spec)
                self.clone_model_id = clone_spec
                clone_status.available = True
                clone_status.ready = True
                clone_status.warmup_ms = (time.perf_counter() - t0) * 1000.0
                clone_status.detail = clone_spec
            except (Exception, SystemExit) as exc:
                clone_status.detail = f"unavailable: {exc}"
        else:
            clone_status.detail = "optional (set BLUEBOX_CLONE_MODEL for local voice cloning)"
        self.tts_statuses["qwen3-tts"] = clone_status

        if self.allow_test_synth:
            self.tts_statuses["test-synth"] = EngineStatus(
                id="test-synth",
                available=True,
                ready=True,
                warmup_ms=0.1,
                detail="explicit BLUEBOX_VOICE_TEST_SYNTH=1 mode",
            )

    def _load_stt_engines_sync(self) -> None:
        # Pre-import resampler so first audio request pays zero import overhead
        try:
            resample_float32(np.zeros(2400, dtype=np.float32), 24000, 16000)
        except Exception:
            pass

        # 1. Phonon-2 MLX (Apple Silicon offline cached)
        phonon_status = EngineStatus(id="phonon-2")
        t0 = time.perf_counter()
        try:
            from fermion import load_speech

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

        # 3. Optional FluidAudio Parakeet-v3 CLI
        fluid_status = EngineStatus(id="parakeet-v3")
        fluid_bin = self._discover_fluidaudio()
        if fluid_bin:
            self.fluidaudio_bin = fluid_bin
            fluid_status.available = True
            fluid_status.ready = True
            fluid_status.warmup_ms = 0.0
            fluid_status.detail = fluid_bin
        else:
            fluid_status.detail = "fluidaudiocli not built/found on PATH"
        self.stt_statuses["parakeet-v3"] = fluid_status

    async def warmup(self) -> None:
        t0 = time.perf_counter()
        loop = asyncio.get_running_loop()
        await asyncio.gather(
            loop.run_in_executor(self.tts_executor, self._load_tts_engines_sync),
            loop.run_in_executor(self.stt_executor, self._load_stt_engines_sync),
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
            if self.clone_model is not None:
                return "qwen3-tts"
            raise HTTPException(
                status_code=501,
                detail=(
                    "Cloned voice synthesis requires a local cloning model (e.g. mlx-audio Qwen3-TTS or Pocket-TTS) "
                    "configured via BLUEBOX_CLONE_MODEL. Refusing to silently substitute another voice."
                ),
            )
        normalized = (model_id or "").strip().lower()
        if normalized in {"qwen3-tts", "pocket-tts", "clone"}:
            if self.clone_model is not None:
                return "qwen3-tts"
            raise HTTPException(
                status_code=501,
                detail="Local voice cloning model is not loaded. Configure BLUEBOX_CLONE_MODEL to enable it.",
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

        if backend == "qwen3-tts":
            clip_path = self.voices_dir / voice_id / "clip.wav"
            ref_audio = str(clip_path) if clip_path.is_file() else None
            results = list(
                self.clone_model.generate(
                    text=transcript,
                    ref_audio=ref_audio,
                    speed=clamped_speed,
                )
            )
            if not results:
                raise HTTPException(status_code=500, detail="Cloning model produced no audio")
            first = results[0]
            audio_data = getattr(first, "audio", first)
            sr = int(getattr(first, "sample_rate", 24000))
            arr = np.asarray(audio_data, dtype=np.float32).reshape(-1)
            return arr, sr, []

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
        audio_bytes, mime_type = encode_audio_output(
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
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
                tmp_path = tmp.name
                wav_bytes, _ = encode_audio_output(audio, 16000, "wav", "pcm_s16le", 16000)
                tmp.write(wav_bytes)
            try:
                proc = subprocess.run(
                    [self.fluidaudio_bin, "transcribe", tmp_path],
                    capture_output=True,
                    text=True,
                    check=False,
                )
                if proc.returncode != 0:
                    raise HTTPException(status_code=500, detail=f"fluidaudiocli failed: {proc.stderr.strip()}")
                return proc.stdout.strip(), language or "en", []
            finally:
                try:
                    os.unlink(tmp_path)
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
    ) -> dict[str, Any]:
        audio_16k, duration = decode_audio_to_float32_16k(raw_audio, encoding=encoding, sample_rate=sample_rate)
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


def verify_auth(state: VoiceDaemonState, api_key_header: str | None, auth_header: str | None, query_key: str | None = None) -> None:
    if not state.api_key:
        return
    provided = api_key_header or query_key or ""
    if not provided and auth_header and auth_header.lower().startswith("bearer "):
        provided = auth_header[7:].strip()
    if not provided or not hmac.compare_digest(provided, state.api_key):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")


def create_app(data_dir: Path, api_key: str | None = None, skip_warmup: bool = False) -> FastAPI:
    allow_test_synth = parse_bool_flag(os.environ.get("BLUEBOX_VOICE_TEST_SYNTH", "0"))
    state = VoiceDaemonState(
        data_dir=data_dir,
        api_key=api_key,
        allow_test_synth=allow_test_synth,
    )
    state.init_voices()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if skip_warmup:
            state.status = "ready" if allow_test_synth else "degraded"
            if allow_test_synth:
                state.tts_statuses["test-synth"] = EngineStatus(
                    id="test-synth", available=True, ready=True, warmup_ms=0.0, detail="test synth"
                )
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

    @app.middleware("http")
    async def cartesia_headers(request: Request, call_next):
        version = request.headers.get("Cartesia-Version") or CARTESIA_DEFAULT_VERSION
        response = await call_next(request)
        response.headers["Cartesia-Version"] = version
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
            "cloneCapable": state.clone_model is not None,
        }

    async def handle_tts_bytes(request: Request) -> Response:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        body = await request.json()
        fmt = body.get("output_format") or {}
        gen = body.get("generation_config") or {}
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
        body = await request.json()
        resp_fmt = str(body.get("response_format", "wav")).lower()
        if resp_fmt == "pcm":
            container, encoding = "raw", "pcm_s16le"
        elif resp_fmt == "mp3":
            container, encoding = "mp3", "pcm_s16le"
        else:
            container, encoding = "wav", "pcm_s16le"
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
                "X-Bluebox-Latency-Ms": str(result["latency_ms"]),
            },
        )

    async def handle_list_voices(request: Request) -> dict[str, Any]:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        return {"data": list(state.voices.values())}

    app.add_api_route("/voices", handle_list_voices, methods=["GET"])
    app.add_api_route("/v1/voices", handle_list_voices, methods=["GET"])

    async def handle_get_voice(voice_id: str, request: Request) -> dict[str, Any]:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        if voice_id not in state.voices:
            raise HTTPException(status_code=404, detail=f"Voice not found: {voice_id}")
        return state.voices[voice_id]

    app.add_api_route("/voices/{voice_id}", handle_get_voice, methods=["GET"])
    app.add_api_route("/v1/voices/{voice_id}", handle_get_voice, methods=["GET"])

    async def handle_delete_voice(voice_id: str, request: Request) -> Response:
        verify_auth(state, request.headers.get("X-API-Key"), request.headers.get("Authorization"))
        if voice_id not in state.voices:
            raise HTTPException(status_code=404, detail=f"Voice not found: {voice_id}")
        removed = state.voices.pop(voice_id)
        state.deleted_voice_ids.add(voice_id)
        if removed.get("cloned"):
            target_dir = state.voices_dir / voice_id
            if target_dir.is_dir():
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

        raw_clip = await clip.read()
        if not raw_clip or len(raw_clip) < 64:
            raise HTTPException(status_code=400, detail="Voice clone clip is empty or too short.")

        samples_16k, duration = decode_audio_to_float32_16k(raw_clip)
        if duration < 0.25 or duration > 65.0:
            raise HTTPException(
                status_code=400,
                detail=f"Voice clone clip duration ({duration:.2f}s) must be between 0.25s and 60s.",
            )

        voice_id = f"clone_{slugify(clean_name, 'voice')}_{uuid.uuid4().hex[:8]}"
        resolved_access = "public" if (access or mode).strip().lower() == "public" else "private"
        voice_obj = {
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
            "clone_ready": state.clone_model is not None,
        }

        voice_dir = state.voices_dir / voice_id
        voice_dir.mkdir(parents=True, exist_ok=True)
        os.chmod(voice_dir, 0o700)

        wav_bytes, _ = encode_audio_output(samples_16k, 16000, "wav", "pcm_s16le", 16000)
        clip_path = voice_dir / "clip.wav"
        meta_path = voice_dir / "voice.json"
        clip_path.write_bytes(wav_bytes)
        meta_path.write_text(json.dumps(voice_obj, indent=2), encoding="utf-8")
        os.chmod(clip_path, 0o600)
        os.chmod(meta_path, 0o600)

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
        encoding = request.query_params.get("encoding", "pcm_s16le")
        sample_rate = parse_sample_rate_param(request.query_params.get("sample_rate"), 16000)

        if "multipart/form-data" in ctype:
            form = await request.form()
            upload = form.get("file") or form.get("audio")
            if upload is None or not hasattr(upload, "read"):
                raise HTTPException(status_code=400, detail="Missing audio file field in multipart form")
            raw_audio = await upload.read()
            model = str(form.get("model") or model or "") or None
            language = str(form.get("language") or language or "") or None
        else:
            raw_audio = await request.body()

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
        raw_audio = await file.read()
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
        flush_counters: dict[str, int] = {}
        try:
            while True:
                raw_msg = await websocket.receive_text()
                try:
                    payload = json.loads(raw_msg)
                except json.JSONDecodeError:
                    await websocket.send_json(
                        {"type": "error", "status_code": 400, "done": True, "error": "Invalid JSON frame"}
                    )
                    continue

                context_id = str(payload.get("context_id") or uuid.uuid4().hex)
                if payload.get("cancel"):
                    await websocket.send_json(
                        {"type": "done", "context_id": context_id, "status_code": 200, "done": True}
                    )
                    continue

                transcript = str(payload.get("transcript", ""))
                is_continue = bool(payload.get("continue", False))
                want_flush = bool(payload.get("flush", False))
                want_timestamps = bool(payload.get("add_timestamps", False))
                fmt = payload.get("output_format") or {}
                gen = payload.get("generation_config") or {}
                flush_id: int | None = None
                if want_flush:
                    flush_counters[context_id] = flush_counters.get(context_id, 0) + 1
                    flush_id = flush_counters[context_id]

                if transcript.strip():
                    try:
                        res = await state.synthesize(
                            transcript=transcript,
                            voice_spec=payload.get("voice", "af_heart"),
                            model_id=payload.get("model_id"),
                            language=payload.get("language"),
                            speed=parse_float_param(gen.get("speed"), 1.0, "speed"),
                            volume=parse_float_param(gen.get("volume"), 1.0, "volume"),
                            container=str(fmt.get("container", "raw")),
                            encoding=str(fmt.get("encoding", "pcm_s16le")),
                            sample_rate=parse_sample_rate_param(fmt.get("sample_rate"), 24000),
                            want_timestamps=want_timestamps,
                        )
                    except HTTPException as exc:
                        await websocket.send_json(
                            {
                                "type": "error",
                                "context_id": context_id,
                                "status_code": exc.status_code,
                                "done": True,
                                "error": str(exc.detail),
                            }
                        )
                        continue

                    audio_bytes: bytes = res["audio"]
                    chunk_size = 8192
                    step_time = res["latency_ms"]
                    for offset in range(0, len(audio_bytes), chunk_size):
                        piece = audio_bytes[offset : offset + chunk_size]
                        frame: dict[str, Any] = {
                            "type": "chunk",
                            "context_id": context_id,
                            "status_code": 206,
                            "done": False,
                            "data": base64.b64encode(piece).decode("ascii"),
                            "step_time": step_time if offset == 0 else 0.0,
                        }
                        if flush_id is not None:
                            frame["flush_id"] = flush_id
                        await websocket.send_json(frame)

                    if want_timestamps and res["words"]:
                        await websocket.send_json(
                            {
                                "type": "timestamps",
                                "context_id": context_id,
                                "status_code": 206,
                                "done": False,
                                "word_timestamps": {
                                    "words": [w["word"] for w in res["words"]],
                                    "start": [w["start"] for w in res["words"]],
                                    "end": [w["end"] for w in res["words"]],
                                },
                            }
                        )

                if flush_id is not None:
                    await websocket.send_json(
                        {
                            "type": "flush_done",
                            "context_id": context_id,
                            "status_code": 200,
                            "done": False,
                            "flush_id": flush_id,
                        }
                    )

                if not is_continue:
                    await websocket.send_json(
                        {"type": "done", "context_id": context_id, "status_code": 200, "done": True}
                    )
        except WebSocketDisconnect:
            return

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
        encoding = websocket.query_params.get("encoding", "pcm_s16le")
        try:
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
    parser.add_argument("--port", type=int, default=int(os.environ.get("BLUEBOX_VOICE_PORT", "4191")))
    parser.add_argument("--data-dir", default=os.environ.get("BLUEBOX_DATA_DIR", str(Path.home() / ".bluebox")))
    parser.add_argument("--no-warmup", action="store_true", help="Skip background engine warmup on startup")
    args = parser.parse_args()

    import uvicorn

    api_key = os.environ.get("BLUEBOX_API_KEY", "").strip() or None
    app = create_app(data_dir=Path(args.data_dir).expanduser(), api_key=api_key, skip_warmup=args.no_warmup)
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
