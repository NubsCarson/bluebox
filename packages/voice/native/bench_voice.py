#!/usr/bin/env python3
"""Reproducible live per-model and per-voice latency benchmark for Bluebox."""

from __future__ import annotations

import argparse
import io
import json
import os
import platform
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import wave

DEFAULT_URL = "http://127.0.0.1:4290"
EN_PROMPT = "Bluebox local voice synthesis and transcription benchmark on Apple Silicon."
CLONE_PROMPT = "The quick brown fox jumps over the lazy dog with local zero-shot cloning."

TTS_BENCH_CASES = [
    ("paradee-8m", "af_heart", EN_PROMPT),
    ("paradee-8m", "bf_isabella", EN_PROMPT),
    ("paradee-8m", "am_puck", EN_PROMPT),
    ("paradee-8m", "bm_fable", EN_PROMPT),
    ("paradee-8m", "ff_siwis", "Bonjour, ceci est un test vocal local avec Bluebox."),
    ("paradee-8m", "em_alex", "Hola, esta es una prueba local de voz con Bluebox."),
    ("kokoro-82m", "af_heart", EN_PROMPT),
    ("kokoro-82m", "bf_isabella", EN_PROMPT),
    ("kokoro-82m", "am_puck", EN_PROMPT),
]


def http_request(
    url: str,
    method: str = "GET",
    body: bytes | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 60.0,
) -> tuple[int, dict[str, str], bytes, float]:
    req = urllib.request.Request(url, data=body, headers=headers or {}, method=method)
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            hdrs = {k.lower(): v for k, v in resp.headers.items()}
            return resp.status, hdrs, raw, elapsed_ms
    except urllib.error.HTTPError as err:
        raw = err.read()
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        hdrs = {k.lower(): v for k, v in err.headers.items()}
        return err.code, hdrs, raw, elapsed_ms


def wav_duration_seconds(wav_bytes: bytes) -> float:
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        frames = wf.getnframes()
        rate = wf.getframerate()
        return frames / float(rate) if rate else 0.0


def hardware_summary() -> str:
    sys_name = platform.system()
    arch = platform.machine()
    chip = platform.processor() or arch
    mem_gb = ""
    if sys_name == "Darwin":
        try:
            chip = subprocess.check_output(
                ["sysctl", "-n", "machdep.cpu.brand_string"], text=True
            ).strip()
        except Exception:
            pass
        try:
            mem_bytes = int(
                subprocess.check_output(["sysctl", "-n", "hw.memsize"], text=True).strip()
            )
            mem_gb = f" · {round(mem_bytes / (1024 ** 3))} GB RAM"
        except Exception:
            pass
        mac_ver = platform.mac_ver()[0]
        return f"{chip} ({arch}){mem_gb} · macOS {mac_ver}"
    return f"{chip} ({arch}) · {sys_name} {platform.release()}"


def synth_once(base_url: str, model_id: str, voice_id: str, text: str) -> tuple[bytes, float, float]:
    payload = json.dumps(
        {
            "model_id": model_id,
            "transcript": text,
            "voice": {"mode": "id", "id": voice_id},
            "output_format": {
                "container": "wav",
                "encoding": "pcm_s16le",
                "sample_rate": 24000,
            },
        }
    ).encode("utf-8")
    status, hdrs, raw, client_ms = http_request(
        f"{base_url}/tts/bytes",
        method="POST",
        body=payload,
        headers={
            "Content-Type": "application/json",
            "Cartesia-Version": "2026-08-14",
        },
    )
    if status != 200:
        raise RuntimeError(f"TTS {model_id}/{voice_id} failed HTTP {status}: {raw[:200]!r}")
    server_ms = float(hdrs.get("x-bluebox-latency-ms", client_ms))
    return raw, server_ms, client_ms


def stt_once(base_url: str, model: str, wav_bytes: bytes) -> tuple[str, float, float]:
    query = urllib.parse.urlencode({"model": model, "language": "en"})
    status, _hdrs, raw, client_ms = http_request(
        f"{base_url}/stt/transcribe?{query}",
        method="POST",
        body=wav_bytes,
        headers={"Content-Type": "audio/wav"},
    )
    if status != 200:
        raise RuntimeError(f"STT {model} failed HTTP {status}: {raw[:200]!r}")
    data = json.loads(raw.decode("utf-8"))
    server_ms = float(data.get("latencyMs", data.get("latency_ms", client_ms)))
    return str(data.get("text", "")), server_ms, client_ms


def encode_multipart(fields: dict[str, str], file_field: str, filename: str, data: bytes) -> tuple[bytes, str]:
    boundary = f"----BlueboxBench{uuid.uuid4().hex}"
    parts: list[bytes] = []
    for key, val in fields.items():
        parts.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{key}"\r\n\r\n'
            f"{val}\r\n".encode("utf-8")
        )
    parts.append(
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
        f"Content-Type: audio/wav\r\n\r\n".encode("utf-8")
        + data
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def benchmark_all(base_url: str, runs: int, include_clone: bool) -> dict[str, object]:
    base_url = base_url.rstrip("/")
    status, _h, raw, _ms = http_request(f"{base_url}/health")
    if status != 200:
        raise RuntimeError(f"Bluebox daemon not healthy at {base_url}/health (HTTP {status})")

    voice_health_url = os.environ.get("BLUEBOX_VOICE_URL", "http://127.0.0.1:4291")
    v_status, _vh, v_raw, _vms = http_request(f"{voice_health_url}/health")
    voice_health = json.loads(v_raw.decode("utf-8")) if v_status == 200 else {}

    ready_tts = {
        e["id"] for e in voice_health.get("engines", {}).get("tts", []) if e.get("ready")
    } or {"paradee-8m", "kokoro-82m"}
    ready_stt = {
        e["id"] for e in voice_health.get("engines", {}).get("stt", []) if e.get("ready")
    } or {"phonon-2", "faster-whisper"}

    tts_rows: list[dict[str, object]] = []
    stt_sample_wav: bytes | None = None

    for model_id, voice_id, text in TTS_BENCH_CASES:
        if model_id not in ready_tts:
            continue
        warm_wav, _s0, _c0 = synth_once(base_url, model_id, voice_id, text)
        if stt_sample_wav is None and model_id == "paradee-8m" and voice_id == "af_heart":
            stt_sample_wav = warm_wav
        server_times: list[float] = []
        client_times: list[float] = []
        last_wav = warm_wav
        for _ in range(runs):
            last_wav, s_ms, c_ms = synth_once(base_url, model_id, voice_id, text)
            server_times.append(s_ms)
            client_times.append(c_ms)
        audio_s = wav_duration_seconds(last_wav)
        med_ms = statistics.median(server_times)
        tts_rows.append(
            {
                "model": model_id,
                "voice": voice_id,
                "runs": runs,
                "audioSec": round(audio_s, 2),
                "medianMs": round(med_ms, 1),
                "minMs": round(min(server_times), 1),
                "maxMs": round(max(server_times), 1),
                "clientMedianMs": round(statistics.median(client_times), 1),
                "rtfx": round((audio_s * 1000.0) / med_ms, 1) if med_ms > 0 else 0.0,
            }
        )

    clone_wav: bytes | None = None
    if include_clone and voice_health.get("cloneCapable") and stt_sample_wav is not None:
        clone_id: str | None = None
        try:
            mp_body, mp_ct = encode_multipart(
                {"name": "bench-ephemeral-clone", "language": "en", "speaker_consent": "true"},
                "clip",
                "bench-clip.wav",
                stt_sample_wav,
            )
            c_status, _ch, c_raw, clone_create_ms = http_request(
                f"{base_url}/voices/clone",
                method="POST",
                body=mp_body,
                headers={"Content-Type": mp_ct},
            )
            if c_status in (200, 201):
                clone_id = json.loads(c_raw.decode("utf-8"))["id"]
                cold_wav, cold_s_ms, _cold_c_ms = synth_once(
                    base_url, "pocket-tts", clone_id, CLONE_PROMPT
                )
                server_times = []
                client_times = []
                last_wav = cold_wav
                for _ in range(runs):
                    last_wav, s_ms, c_ms = synth_once(
                        base_url, "pocket-tts", clone_id, CLONE_PROMPT
                    )
                    server_times.append(s_ms)
                    client_times.append(c_ms)
                clone_wav = last_wav
                audio_s = wav_duration_seconds(last_wav)
                med_ms = statistics.median(server_times)
                tts_rows.append(
                    {
                        "model": "pocket-tts (clone)",
                        "voice": "ephemeral zero-shot",
                        "runs": runs,
                        "audioSec": round(audio_s, 2),
                        "medianMs": round(med_ms, 1),
                        "minMs": round(min(server_times), 1),
                        "maxMs": round(max(server_times), 1),
                        "clientMedianMs": round(statistics.median(client_times), 1),
                        "rtfx": round((audio_s * 1000.0) / med_ms, 1) if med_ms > 0 else 0.0,
                        "coldFirstMs": round(cold_s_ms, 1),
                        "cloneCreateMs": round(clone_create_ms, 1),
                    }
                )
        finally:
            if clone_id:
                http_request(f"{base_url}/voices/{clone_id}", method="DELETE")

    stt_rows: list[dict[str, object]] = []
    if stt_sample_wav is not None:
        stt_cases = [
            ("phonon-2", "paradee-8m wav", stt_sample_wav, runs),
            ("faster-whisper", "paradee-8m wav", stt_sample_wav, runs),
            ("parakeet-v3", "paradee-8m wav", stt_sample_wav, min(runs, 3)),
        ]
        if clone_wav is not None:
            stt_cases.append(("phonon-2", "pocket-tts clone wav", clone_wav, runs))
        for model_id, source_label, wav_bytes, n_runs in stt_cases:
            if model_id not in ready_stt:
                continue
            _warm_txt, _ws, _wc = stt_once(base_url, model_id, wav_bytes)
            server_times = []
            client_times = []
            transcript = ""
            for _ in range(n_runs):
                transcript, s_ms, c_ms = stt_once(base_url, model_id, wav_bytes)
                server_times.append(s_ms)
                client_times.append(c_ms)
            audio_s = wav_duration_seconds(wav_bytes)
            med_ms = statistics.median(server_times)
            stt_rows.append(
                {
                    "model": model_id,
                    "input": source_label,
                    "runs": n_runs,
                    "audioSec": round(audio_s, 2),
                    "medianMs": round(med_ms, 1),
                    "minMs": round(min(server_times), 1),
                    "maxMs": round(max(server_times), 1),
                    "clientMedianMs": round(statistics.median(client_times), 1),
                    "rtfx": round((audio_s * 1000.0) / med_ms, 1) if med_ms > 0 else 0.0,
                    "transcript": transcript,
                }
            )

    return {
        "timestampUtc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "hardware": hardware_summary(),
        "url": base_url,
        "runs": runs,
        "tts": tts_rows,
        "stt": stt_rows,
    }


def format_markdown(report: dict[str, object]) -> str:
    lines = [
        f"### Voice Benchmark Evidence (`{report['timestampUtc']}`)",
        f"- **Hardware:** {report['hardware']}",
        f"- **Endpoint:** `{report['url']}` (`{report['runs']}` warm runs per row after warmup, at most `3` for `parakeet-v3`)",
        "",
        "#### Text-to-Speech (TTS)",
        "| Model | Voice | Audio | Median | Min / Max | Client RTT | Speed |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for row in report["tts"]:  # type: ignore[index]
        extra = f" *(first encode {row['coldFirstMs']} ms)*" if "coldFirstMs" in row else ""
        lines.append(
            f"| `{row['model']}` | `{row['voice']}`{extra} | {row['audioSec']:.2f}s | **{row['medianMs']:.1f} ms** | "
            f"{row['minMs']:.1f} / {row['maxMs']:.1f} ms | {row['clientMedianMs']:.1f} ms | **{row['rtfx']:.1f}x RT** |"
        )
    lines.extend(
        [
            "",
            "#### Speech-to-Text (STT)",
            "| Model | Input | Audio | Median | Min / Max | Client RTT | Speed | Transcript |",
            "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |",
        ]
    )
    for row in report["stt"]:  # type: ignore[index]
        safe_txt = str(row["transcript"]).replace("|", "\\|")
        lines.append(
            f"| `{row['model']}` | {row['input']} | {row['audioSec']:.2f}s | **{row['medianMs']:.1f} ms** | "
            f"{row['minMs']:.1f} / {row['maxMs']:.1f} ms | {row['clientMedianMs']:.1f} ms | **{row['rtfx']:.1f}x RT** | `{safe_txt}` |"
        )
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Benchmark Bluebox TTS and STT models/voices.")
    parser.add_argument("--url", default=DEFAULT_URL, help="Bluebox base URL")
    parser.add_argument("--runs", type=int, default=5, help="Warm iterations per model/voice")
    parser.add_argument("--no-clone", action="store_true", help="Skip ephemeral clone benchmark")
    parser.add_argument("--json", action="store_true", help="Emit JSON output")
    parser.add_argument("--markdown", action="store_true", help="Emit GitHub Markdown table")
    args = parser.parse_args()

    report = benchmark_all(args.url, max(1, args.runs), include_clone=not args.no_clone)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(format_markdown(report))
    return 0


if __name__ == "__main__":
    sys.exit(main())
