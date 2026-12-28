#!/usr/bin/env python3
"""Unit tests for scripts/make-voice.py."""

from __future__ import annotations

import importlib.util
import json
import struct
import tempfile
import unittest
import wave
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parent / "make-voice.py"
SPEC = importlib.util.spec_from_file_location("make_voice", MODULE_PATH)
assert SPEC and SPEC.loader
make_voice = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(make_voice)


def write_synthetic_wav(path: Path, segments: list[tuple[float, int]], sr: int = 8000) -> None:
    """Write a mono 16-bit PCM WAV from (duration_sec, amplitude) segments."""
    samples: list[int] = []
    for dur, amp in segments:
        count = int(dur * sr)
        if amp == 0:
            samples.extend([0] * count)
        else:
            samples.extend([amp if i % 2 == 0 else -amp for i in range(count)])

    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sr)
        handle.writeframes(struct.pack(f"<{len(samples)}h", *samples))


class MakeVoiceTests(unittest.TestCase):
    def test_split_clauses_basic_and_punctuation(self) -> None:
        self.assertEqual(
            make_voice.split_clauses("同样是用 AI 做视频，有人做出发布会的质感，有人做出 PPT 录像。"),
            ["同样是用 AI 做视频", "有人做出发布会的质感", "有人做出 PPT 录像"],
        )
        self.assertEqual(
            make_voice.split_clauses("为什么总像 PPT？其实很简单！"),
            ["为什么总像 PPT？", "其实很简单！"],
        )
        self.assertEqual(make_voice.split_clauses("   "), [])

    def test_split_long_clause_keeps_ascii_words_intact(self) -> None:
        long_text = "这是一段没有任何标点但是包含 RemotionFramework 并且超过二十二个字的测试长句"
        parts = make_voice.split_clauses(long_text)
        self.assertGreaterEqual(len(parts), 2)
        self.assertIn("RemotionFramework", "".join(parts))
        self.assertTrue(any("RemotionFramework" in part for part in parts))

    def test_detect_pauses_and_align_clauses(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            wav_path = Path(tmp) / "sample.wav"
            write_synthetic_wav(
                wav_path,
                [
                    (1.0, 2000),
                    (0.3, 0),
                    (1.2, 2000),
                    (0.3, 0),
                    (1.0, 2000),
                ],
            )
            dur = round(make_voice.clip_duration(wav_path), 3)
            pauses = make_voice.detect_pauses(wav_path)
            self.assertEqual(len(pauses), 2)

            clauses = ["第一句", "第二句稍微长一点", "第三句"]
            cues = make_voice.align_clauses(clauses, dur, pauses)
            self.assertEqual([c["text"] for c in cues], clauses)
            self.assertEqual(cues[0]["startSec"], 0.0)
            self.assertEqual(cues[-1]["endSec"], dur)
            self.assertGreater(cues[0]["endSec"], 1.0)
            self.assertLess(cues[0]["endSec"], 1.35)
            self.assertEqual(cues[0]["endSec"], cues[1]["startSec"])
            self.assertEqual(cues[1]["endSec"], cues[2]["startSec"])

    def test_align_clauses_fallback_when_pause_count_differs(self) -> None:
        cues = make_voice.align_clauses(["短句一", "短句二", "短句三"], 3.0, [])
        self.assertEqual(len(cues), 3)
        self.assertEqual(cues[0]["startSec"], 0.0)
        self.assertEqual(cues[-1]["endSec"], 3.0)
        self.assertLess(cues[0]["endSec"], cues[1]["endSec"])
        self.assertLess(cues[1]["endSec"], cues[2]["endSec"])

    def test_check_sync_detects_drift_and_orphans(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            board = root / "storyboard.json"
            voice_dir = root / "voice"
            manifest = root / "voice-manifest.json"
            voice_dir.mkdir()

            board.write_text(
                json.dumps(
                    {
                        "source": "demo.md",
                        "scenes": [
                            {"id": "s1", "narration": ["你好，世界。"]},
                        ],
                    },
                    ensure_ascii=False,
                )
            )
            wav_path = voice_dir / "s1-1.wav"
            write_synthetic_wav(wav_path, [(1.0, 1500)])
            manifest.write_text(
                json.dumps(
                    {
                        "s1": [
                            {
                                "file": "voice/s1-1.wav",
                                "text": "你好，世界。",
                                "durationSec": 1.0,
                                "voice": "Tingting",
                                "rate": "185",
                                "cues": [
                                    {"text": "你好", "startSec": 0.0, "endSec": 0.5},
                                    {"text": "世界", "startSec": 0.5, "endSec": 1.0},
                                ],
                            }
                        ]
                    },
                    ensure_ascii=False,
                )
            )

            self.assertEqual(make_voice.check_sync(board, voice_dir, manifest), [])

            # Drift: text changed + orphan wav added.
            board.write_text(
                json.dumps(
                    {
                        "source": "demo.md",
                        "scenes": [
                            {"id": "s1", "narration": ["文案已修改。"]},
                        ],
                    },
                    ensure_ascii=False,
                )
            )
            write_synthetic_wav(voice_dir / "stale-1.wav", [(0.5, 1000)])
            errors = make_voice.check_sync(board, voice_dir, manifest)
            self.assertTrue(any("text out of sync" in err for err in errors))
            self.assertTrue(any("orphan audio file" in err for err in errors))

    def test_check_sync_rejects_empty_wav(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            board = root / "storyboard.json"
            voice_dir = root / "voice"
            manifest = root / "voice-manifest.json"
            voice_dir.mkdir()

            board.write_text(
                json.dumps(
                    {
                        "source": "demo.md",
                        "scenes": [{"id": "s1", "narration": ["空音频测试。"]}],
                    },
                    ensure_ascii=False,
                )
            )
            write_synthetic_wav(voice_dir / "s1-1.wav", [])
            manifest.write_text(
                json.dumps(
                    {
                        "s1": [
                            {
                                "file": "voice/s1-1.wav",
                                "text": "空音频测试。",
                                "durationSec": 0.0,
                                "cues": [{"text": "空音频测试", "startSec": 0.0, "endSec": 0.0}],
                            }
                        ]
                    },
                    ensure_ascii=False,
                )
            )
            errors = make_voice.check_sync(board, voice_dir, manifest)
            self.assertTrue(any("empty audio file" in err for err in errors))
            self.assertTrue(any("non-positive durationSec" in err for err in errors))

    def test_generate_voice_reuses_unchanged_and_removes_orphans(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            board = root / "storyboard.json"
            voice_dir = root / "voice"
            manifest = root / "voice-manifest.json"
            voice_dir.mkdir()

            board.write_text(
                json.dumps(
                    {
                        "source": "demo.md",
                        "scenes": [
                            {"id": "s1", "narration": ["保持不变，继续复用。"]},
                        ],
                    },
                    ensure_ascii=False,
                )
            )
            write_synthetic_wav(
                voice_dir / "s1-1.wav", [(0.8, 2000), (0.28, 0), (0.8, 2000)]
            )
            write_synthetic_wav(voice_dir / "old-1.wav", [(0.5, 1000)])
            manifest.write_text(
                json.dumps(
                    {
                        "s1": [
                            {
                                "file": "voice/s1-1.wav",
                                "text": "保持不变，继续复用。",
                                "durationSec": 1.88,
                                "voice": "Tingting",
                                "rate": "185",
                            }
                        ]
                    },
                    ensure_ascii=False,
                )
            )

            synthesized, reused, removed = make_voice.generate_voice(
                voice="Tingting",
                rate="185",
                board_path=board,
                voice_dir=voice_dir,
                manifest_path=manifest,
            )
            self.assertEqual((synthesized, reused, removed), (0, 1, 1))
            self.assertFalse((voice_dir / "old-1.wav").exists())
            self.assertEqual(make_voice.check_sync(board, voice_dir, manifest), [])


if __name__ == "__main__":
    unittest.main()
