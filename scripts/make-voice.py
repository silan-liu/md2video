#!/usr/bin/env python3
"""Generate local narration WAV clips, aligned short subtitle cues, and manifest."""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import struct
import subprocess
import sys
import wave
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
BOARD = ROOT / "storyboard.json"
VOICE_DIR = ROOT / "public" / "voice"
MANIFEST = ROOT / "src" / "voice-manifest.json"

DEFAULT_VOICE = os.environ.get("MD2VIDEO_VOICE", "Tingting")
DEFAULT_RATE = os.environ.get("MD2VIDEO_RATE", "185")

CLAUSE_SPLIT_RE = re.compile(r"[^，。！？；：、,!?;:\n]+[，。！？；：、,!?;:]?")
TRAILING_SOFT_PUNCT_RE = re.compile(r"[，。；：、,;:]+$")
MAX_CLAUSE_WEIGHT = 22.0


def text_weight(text: str) -> float:
    """Estimate spoken/visual length weight: CJK ~1.0, ASCII word chars ~0.55."""
    weight = 0.0
    for ch in text:
        if ch.isspace():
            continue
        if ord(ch) < 128:
            weight += 0.55
        else:
            weight += 1.0
    return max(1.0, weight)


def clean_clause(clause: str) -> str:
    cleaned = TRAILING_SOFT_PUNCT_RE.sub("", clause.strip()).strip()
    return cleaned


def split_long_clause(clause: str, max_weight: float = MAX_CLAUSE_WEIGHT) -> list[str]:
    if text_weight(clause) <= max_weight:
        return [clause]

    # Prefer splitting near the midpoint at whitespace when available.
    total = text_weight(clause)
    target = total / 2.0
    best_idx = -1
    best_diff = float("inf")
    acc = 0.0

    for idx, ch in enumerate(clause):
        if ch.isspace() and 0 < idx < len(clause) - 1:
            diff = abs(acc - target)
            if diff < best_diff:
                best_diff = diff
                best_idx = idx
        acc += 0.55 if ord(ch) < 128 else 1.0

    if best_idx > 0 and best_diff <= total * 0.25:
        left = clause[:best_idx].strip()
        right = clause[best_idx + 1 :].strip()
        if left and right:
            return split_long_clause(left, max_weight) + split_long_clause(
                right, max_weight
            )

    # Otherwise split near midpoint while avoiding breaking inside an ASCII token.
    acc = 0.0
    split_at = len(clause) // 2
    for idx, ch in enumerate(clause):
        acc += 0.55 if ord(ch) < 128 else 1.0
        if acc >= target:
            split_at = idx + 1
            break

    while 0 < split_at < len(clause) and (
        clause[split_at - 1].isascii()
        and clause[split_at - 1].isalnum()
        and clause[split_at].isascii()
        and clause[split_at].isalnum()
    ):
        split_at += 1

    if split_at <= 0 or split_at >= len(clause):
        return [clause]

    left = clause[:split_at].strip()
    right = clause[split_at:].strip()
    if not left or not right:
        return [clause]
    return [left, right]


def split_clauses(text: str) -> list[str]:
    """Split a narration sentence into short single-line subtitle clauses."""
    raw_parts = [m.group(0) for m in CLAUSE_SPLIT_RE.finditer(text.strip())]
    if not raw_parts:
        cleaned = clean_clause(text)
        return [cleaned] if cleaned else []

    clauses: list[str] = []
    for part in raw_parts:
        cleaned = clean_clause(part)
        if not cleaned:
            continue
        clauses.extend(split_long_clause(cleaned))

    return clauses if clauses else [text.strip()]


def clip_duration(path: Path) -> float:
    with wave.open(str(path)) as handle:
        return handle.getnframes() / handle.getframerate()


def detect_pauses(
    path: Path,
    window_sec: float = 0.02,
    rms_threshold: float = 180.0,
    min_pause_sec: float = 0.16,
    edge_margin_sec: float = 0.15,
) -> list[tuple[float, float]]:
    """Detect internal low-energy pauses (startSec, endSec) in a 16-bit PCM WAV."""
    with wave.open(str(path)) as handle:
        if handle.getsampwidth() != 2:
            return []
        channels = handle.getnchannels()
        sample_rate = handle.getframerate()
        n_frames = handle.getnframes()
        raw = handle.readframes(n_frames)

    if n_frames == 0:
        return []

    total_sec = n_frames / sample_rate
    samples = struct.unpack(f"<{n_frames * channels}h", raw)
    if channels > 1:
        samples = samples[::channels]

    win = max(1, int(sample_rate * window_sec))
    pauses: list[tuple[float, float]] = []
    in_pause = False
    pause_start_idx = 0

    total_windows = len(samples) // win
    for idx in range(total_windows):
        chunk = samples[idx * win : (idx + 1) * win]
        rms = math.sqrt(sum(s * s for s in chunk) / len(chunk))
        if rms < rms_threshold and not in_pause:
            in_pause = True
            pause_start_idx = idx
        elif rms >= rms_threshold and in_pause:
            in_pause = False
            start_sec = pause_start_idx * window_sec
            end_sec = idx * window_sec
            if (
                end_sec - start_sec >= min_pause_sec
                and start_sec >= edge_margin_sec
                and end_sec <= total_sec - edge_margin_sec
            ):
                pauses.append((start_sec, end_sec))

    return pauses


def align_clauses(
    clauses: list[str],
    duration_sec: float,
    pauses: list[tuple[float, float]],
) -> list[dict[str, Any]]:
    """Build monotonic [startSec, endSec] subtitle cues aligned to speech pauses."""
    if not clauses:
        return []
    if len(clauses) == 1:
        return [
            {
                "text": clauses[0],
                "startSec": 0.0,
                "endSec": round(duration_sec, 3),
            }
        ]

    needed = len(clauses) - 1
    boundaries: list[float] = []

    if len(pauses) == needed:
        boundaries = [start + (end - start) * 0.6 for start, end in pauses]
    else:
        weights = [text_weight(c) for c in clauses]
        total_weight = sum(weights)
        acc = 0.0
        expected: list[float] = []
        for weight in weights[:-1]:
            acc += weight
            expected.append(duration_sec * (acc / total_weight))

        used: set[int] = set()
        for target in expected:
            best_idx = -1
            best_dist = 0.65
            for idx, (p_start, p_end) in enumerate(pauses):
                if idx in used:
                    continue
                anchor = p_start + (p_end - p_start) * 0.6
                dist = abs(anchor - target)
                if dist < best_dist:
                    best_dist = dist
                    best_idx = idx
            if best_idx >= 0:
                used.add(best_idx)
                p_start, p_end = pauses[best_idx]
                boundaries.append(p_start + (p_end - p_start) * 0.6)
            else:
                boundaries.append(target)

    # Ensure strictly monotonic boundaries within (0, duration_sec).
    clamped: list[float] = []
    min_step = 0.1
    prev = 0.0
    for idx, value in enumerate(boundaries):
        remaining = needed - idx
        upper = max(prev + min_step, duration_sec - remaining * min_step)
        point = min(max(value, prev + min_step), upper)
        clamped.append(round(point, 3))
        prev = point

    cues: list[dict[str, Any]] = []
    points = [0.0, *clamped, round(duration_sec, 3)]
    for idx, clause in enumerate(clauses):
        cues.append(
            {
                "text": clause,
                "startSec": points[idx],
                "endSec": points[idx + 1],
            }
        )
    return cues


def build_cues_for_wav(path: Path, text: str, duration_sec: float) -> list[dict[str, Any]]:
    clauses = split_clauses(text)
    pauses = detect_pauses(path)
    return align_clauses(clauses, duration_sec, pauses)


def load_existing_manifest(path: Path) -> dict[str, list[dict[str, Any]]]:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else {}
    except json.JSONDecodeError:
        return {}


def check_sync(
    board_path: Path = BOARD,
    voice_dir: Path = VOICE_DIR,
    manifest_path: Path = MANIFEST,
) -> list[str]:
    """Return a list of sync errors between storyboard, manifest, and WAV files."""
    errors: list[str] = []
    if not board_path.exists():
        return [f"missing storyboard: {board_path}"]
    if not manifest_path.exists():
        return [f"missing manifest: {manifest_path} (run `npm run voice`)"]

    board = json.loads(board_path.read_text())
    manifest = load_existing_manifest(manifest_path)

    expected_scene_ids = [scene["id"] for scene in board.get("scenes", [])]
    extra_scenes = set(manifest.keys()) - set(expected_scene_ids)
    for scene_id in sorted(extra_scenes):
        errors.append(f"stale scene in manifest: {scene_id}")

    expected_files: set[str] = set()
    for scene in board.get("scenes", []):
        scene_id = scene["id"]
        narration = scene.get("narration", [])
        clips = manifest.get(scene_id)
        if clips is None:
            errors.append(f"scene '{scene_id}' missing from manifest")
            continue
        if len(clips) != len(narration):
            errors.append(
                f"scene '{scene_id}' clip count mismatch: manifest={len(clips)}, storyboard={len(narration)}"
            )
            continue

        for idx, (text, clip) in enumerate(zip(narration, clips), start=1):
            expected_rel = f"voice/{scene_id}-{idx}.wav"
            expected_files.add(f"{scene_id}-{idx}.wav")
            if clip.get("file") != expected_rel:
                errors.append(
                    f"scene '{scene_id}' clip {idx} file mismatch: {clip.get('file')} != {expected_rel}"
                )
            if clip.get("text") != text:
                errors.append(f"scene '{scene_id}' clip {idx} text out of sync")
            wav_path = voice_dir / f"{scene_id}-{idx}.wav"
            if not wav_path.exists():
                errors.append(f"missing audio file: public/voice/{wav_path.name}")
            elif clip_duration(wav_path) <= 0:
                errors.append(f"empty audio file (0s): public/voice/{wav_path.name}")
            if not isinstance(clip.get("durationSec"), (int, float)) or clip["durationSec"] <= 0:
                errors.append(f"scene '{scene_id}' clip {idx} has non-positive durationSec")
            cues = clip.get("cues")
            if not isinstance(cues, list) or len(cues) == 0:
                errors.append(f"scene '{scene_id}' clip {idx} missing subtitle cues")

    if voice_dir.exists():
        for wav in sorted(voice_dir.glob("*.wav")):
            if wav.name not in expected_files:
                errors.append(f"orphan audio file: public/voice/{wav.name}")

    return errors


def generate_voice(
    voice: str = DEFAULT_VOICE,
    rate: str = DEFAULT_RATE,
    force: bool = False,
    board_path: Path = BOARD,
    voice_dir: Path = VOICE_DIR,
    manifest_path: Path = MANIFEST,
) -> tuple[int, int, int]:
    """Generate/reuse WAV clips incrementally and write aligned manifest.

    Returns (synthesized_count, reused_count, removed_orphan_count).
    """
    board = json.loads(board_path.read_text())
    existing = load_existing_manifest(manifest_path)
    voice_dir.mkdir(parents=True, exist_ok=True)

    manifest: dict[str, list[dict[str, Any]]] = {}
    expected_wavs: set[str] = set()
    synthesized = 0
    reused = 0

    for scene in board["scenes"]:
        scene_id = scene["id"]
        old_clips = existing.get(scene_id, [])
        clips: list[dict[str, Any]] = []

        for index, text in enumerate(scene["narration"], start=1):
            name = f"{scene_id}-{index}.wav"
            rel_file = f"voice/{name}"
            path = voice_dir / name
            expected_wavs.add(name)

            prev = old_clips[index - 1] if index - 1 < len(old_clips) else None
            can_reuse = (
                not force
                and path.exists()
                and prev is not None
                and prev.get("file") == rel_file
                and prev.get("text") == text
                and prev.get("voice", DEFAULT_VOICE) == voice
                and str(prev.get("rate", DEFAULT_RATE)) == str(rate)
            )

            if not can_reuse:
                subprocess.check_call(
                    [
                        "say",
                        "-v",
                        voice,
                        "-r",
                        str(rate),
                        "-o",
                        str(path),
                        "--data-format=LEI16@44100",
                        text,
                    ]
                )
                synthesized += 1
            else:
                reused += 1

            duration_sec = round(clip_duration(path), 3)
            if duration_sec <= 0:
                raise RuntimeError(
                    f"generated empty audio for {name} (check macOS speech service / voice '{voice}')"
                )
            cues = build_cues_for_wav(path, text, duration_sec)
            clips.append(
                {
                    "file": rel_file,
                    "text": text,
                    "durationSec": duration_sec,
                    "voice": voice,
                    "rate": str(rate),
                    "cues": cues,
                }
            )

        manifest[scene_id] = clips

    removed = 0
    for wav in sorted(voice_dir.glob("*.wav")):
        if wav.name not in expected_wavs:
            wav.unlink()
            removed += 1

    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    return synthesized, reused, removed


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Generate or verify local narration clips and subtitle cues."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify storyboard, voice-manifest, and WAV files are in sync without writing.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-synthesize all clips even when text and audio already match.",
    )
    parser.add_argument(
        "--voice",
        default=DEFAULT_VOICE,
        help=f"macOS say voice name (default: {DEFAULT_VOICE}).",
    )
    parser.add_argument(
        "--rate",
        default=DEFAULT_RATE,
        help=f"macOS say speech rate in wpm (default: {DEFAULT_RATE}).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)

    if args.check:
        errors = check_sync()
        if errors:
            print("voice manifest out of sync:", file=sys.stderr)
            for item in errors:
                print(f"  - {item}", file=sys.stderr)
            return 1
        print("voice manifest is in sync with storyboard.json")
        return 0

    synthesized, reused, removed = generate_voice(
        voice=args.voice,
        rate=args.rate,
        force=args.force,
    )
    print(
        f"wrote {MANIFEST} (synthesized={synthesized}, reused={reused}, removed_orphans={removed})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
