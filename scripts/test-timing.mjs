import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const bundled = await build({
  entryPoints: [path.join(root, "src/timing.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});

const code = bundled.outputFiles[0].text;
const timing = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);

test("storyboard and voice-manifest are fully synced", () => {
  assert.deepEqual(timing.voiceSyncIssues(), []);
  const timeline = timing.sceneTimeline();
  assert.equal(timeline.length, timing.storyboard.scenes.length);
  for (const slot of timeline) {
    assert.equal(slot.plan.synced, true);
    assert.ok(slot.plan.cues.length > 0);
  }
});

test("captionStateAt switches across short cues and holds during gaps", () => {
  const hook = timing.storyboard.scenes[0];
  const plan = timing.sceneVoicePlan(hook);
  assert.ok(plan.cues.length >= 4);
  assert.ok(plan.clips.length >= 2);

  // Before first voice clip starts, preview first short cue.
  const pre = timing.captionStateAt(plan, 0);
  assert.equal(pre.text, plan.cues[0].text);
  assert.equal(pre.cueIndex, 0);

  // At second cue start, text updates and framesSinceStart resets to 0.
  const second = plan.cues[1];
  const atSecond = timing.captionStateAt(plan, second.start);
  assert.equal(atSecond.text, second.text);
  assert.equal(atSecond.cueIndex, 1);
  assert.equal(atSecond.framesSinceStart, 0);

  // During 8-frame gap between clip 1 and clip 2, hold the last spoken cue without blinking empty.
  const clip1LastCueIndex = plan.clips[0].cues.length - 1;
  const clip1End = plan.clips[0].start + plan.clips[0].duration;
  const gapState = timing.captionStateAt(plan, clip1End + 2);
  assert.equal(gapState.text, plan.cues[clip1LastCueIndex].text);
  assert.equal(gapState.cueIndex, clip1LastCueIndex);

  // During tail frames after last clip, keep final cue visible.
  const lastCueIndex = plan.cues.length - 1;
  const tailState = timing.captionStateAt(plan, plan.duration - 1);
  assert.equal(tailState.text, plan.cues[lastCueIndex].text);
  assert.equal(tailState.cueIndex, lastCueIndex);
});

test("lineSlots bind screen bullet points to cue boundaries in order", () => {
  const allLit = timing.storyboard.scenes.find((s) => s.id === "all-lit");
  const plan = timing.sceneVoicePlan(allLit);
  assert.equal(plan.lineSlots.length, allLit.lines.length);
  plan.lineSlots.forEach((slot, index) => {
    const expectedCueIndex = Math.floor(
      (index * plan.cues.length) / allLit.lines.length,
    );
    assert.equal(slot.start, plan.cues[expectedCueIndex].start);
    if (index < plan.lineSlots.length - 1) {
      assert.equal(slot.end, plan.lineSlots[index + 1].start);
    } else {
      assert.equal(slot.end, plan.voiceEnd);
    }
  });

  const hook = timing.storyboard.scenes[0];
  assert.deepEqual(timing.sceneVoicePlan(hook).lineSlots, []);
});

test("missing manifest falls back cleanly to storyboard narration without audio clips", () => {
  const draftScene = {
    id: "unsynced-scene",
    eyebrow: "草稿",
    title: "未配音场景",
    lines: ["要点一", "要点二"],
    narration: ["第一句还没配音，先展示字幕。", "第二句也按时长均分。"],
    durationSec: 6,
  };
  const plan = timing.buildSceneVoicePlan(draftScene, 0, 1, {});
  assert.equal(plan.synced, false);
  assert.deepEqual(plan.clips, []);
  assert.equal(plan.cues.length, 3);
  assert.equal(plan.cues[0].text, "第一句还没配音");
  assert.equal(plan.lineSlots.length, 2);
  assert.equal(timing.voiceSyncIssues([draftScene], {}).length, 1);
});

test("legacy manifest clip without cues still splits into short clauses", () => {
  const scene = {
    id: "legacy",
    eyebrow: "旧格式",
    title: "无 cues 兜底",
    lines: ["要点"],
    narration: ["前一句，后一句。"],
    durationSec: 3,
  };
  const legacyManifest = {
    legacy: [
      {
        file: "voice/legacy-1.wav",
        text: "前一句，后一句。",
        durationSec: 3.0,
      },
    ],
  };
  const plan = timing.buildSceneVoicePlan(scene, 0, 1, legacyManifest);
  assert.equal(plan.synced, true);
  assert.equal(plan.cues.length, 2);
  assert.equal(plan.cues[0].text, "前一句");
  assert.equal(plan.cues[1].text, "后一句");
  assert.equal(plan.cues[0].end, plan.cues[1].start);
});
