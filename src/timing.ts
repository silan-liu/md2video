import storyboardJson from "../storyboard.json";
import manifestJson from "./voice-manifest.json";

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const TRANSITION_FRAMES = Math.round(0.5 * FPS);

const FIRST_LEAD_FRAMES = 8;
const SENTENCE_GAP_FRAMES = 8;
const TAIL_FRAMES = 10;

export type Scene = {
  id: string;
  eyebrow: string;
  title: string;
  lines: string[];
  narration: string[];
  durationSec: number;
};

export type Storyboard = {
  source: string;
  scenes: Scene[];
};

export type VoiceCue = {
  text: string;
  startSec: number;
  endSec: number;
};

export type VoiceClip = {
  file: string;
  text: string;
  durationSec: number;
  voice?: string;
  rate?: string;
  cues?: VoiceCue[];
};

export type TimedCue = {
  text: string;
  start: number;
  end: number;
};

export type TimedClip = Omit<VoiceClip, "cues"> & {
  start: number;
  duration: number;
  cues: TimedCue[];
};

export type LineSlot = {
  text: string;
  start: number;
  end: number;
};

export type SceneVoicePlan = {
  duration: number;
  voiceStart: number;
  voiceEnd: number;
  clips: TimedClip[];
  cues: TimedCue[];
  lineSlots: LineSlot[];
  synced: boolean;
};

export type CaptionState = {
  text: string;
  cueIndex: number;
  framesSinceStart: number;
};

export type VoiceManifest = Record<string, VoiceClip[]>;

export const storyboard = storyboardJson as Storyboard;
const defaultVoiceManifest = manifestJson as VoiceManifest;

const CLAUSE_SPLIT_RE = /[^，。！？；：、,!?;:\n]+[，。！？；：、,!?;:]?/g;
const TRAILING_SOFT_PUNCT_RE = /[，。；：、,;:]+$/;

const textWeight = (text: string): number => {
  let weight = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) {
      continue;
    }
    weight += ch.charCodeAt(0) < 128 ? 0.55 : 1;
  }
  return Math.max(1, weight);
};

export const splitSubtitleClauses = (text: string): string[] => {
  const matches = text.trim().match(CLAUSE_SPLIT_RE) ?? [];
  const clauses = matches
    .map((part) => part.trim().replace(TRAILING_SOFT_PUNCT_RE, "").trim())
    .filter((part) => part.length > 0);
  if (clauses.length > 0) {
    return clauses;
  }
  const fallback = text.trim().replace(TRAILING_SOFT_PUNCT_RE, "").trim();
  return fallback ? [fallback] : [];
};

const fallbackCuesForSpan = (
  text: string,
  startFrame: number,
  durationFrames: number,
): TimedCue[] => {
  const clauses = splitSubtitleClauses(text);
  if (clauses.length === 0) {
    return [];
  }
  if (clauses.length === 1) {
    return [
      {
        text: clauses[0],
        start: startFrame,
        end: startFrame + Math.max(1, durationFrames),
      },
    ];
  }

  const weights = clauses.map(textWeight);
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);
  let cursor = startFrame;
  let accWeight = 0;

  return clauses.map((clause, index) => {
    accWeight += weights[index];
    const isLast = index === clauses.length - 1;
    const rawEnd = isLast
      ? startFrame + durationFrames
      : startFrame + Math.round((durationFrames * accWeight) / totalWeight);
    const minRemaining = clauses.length - 1 - index;
    const end = isLast
      ? Math.max(cursor + 1, startFrame + durationFrames)
      : Math.min(
          Math.max(cursor + 1, rawEnd),
          startFrame + durationFrames - minRemaining,
        );
    const cue: TimedCue = { text: clause, start: cursor, end };
    cursor = end;
    return cue;
  });
};

const toTimedCues = (
  clip: VoiceClip,
  clipStart: number,
  clipDuration: number,
): TimedCue[] => {
  if (!clip.cues || clip.cues.length === 0) {
    return fallbackCuesForSpan(clip.text, clipStart, clipDuration);
  }

  const clipEnd = clipStart + clipDuration;
  const timed: TimedCue[] = [];
  let prevStart = clipStart;

  clip.cues.forEach((cue, index) => {
    const isLast = index === clip.cues!.length - 1;
    const start =
      index === 0
        ? clipStart
        : Math.min(
            Math.max(prevStart + 1, clipStart + Math.round(cue.startSec * FPS)),
            clipEnd - (clip.cues!.length - index),
          );
    const rawEnd = isLast
      ? clipEnd
      : clipStart + Math.round(cue.endSec * FPS);
    const end = isLast
      ? Math.max(start + 1, clipEnd)
      : Math.min(Math.max(start + 1, rawEnd), clipEnd - (clip.cues!.length - 1 - index));
    timed.push({ text: cue.text, start, end });
    prevStart = start;
  });

  // Keep consecutive cues gapless inside one clip so subtitles never blink.
  for (let i = 0; i < timed.length - 1; i++) {
    timed[i].end = timed[i + 1].start;
  }

  return timed;
};

const buildLineSlots = (
  lines: string[],
  cues: TimedCue[],
  spanStart: number,
  spanEnd: number,
): LineSlot[] => {
  if (lines.length === 0) {
    return [];
  }

  const effectiveEnd = Math.max(spanStart + lines.length, spanEnd);
  let starts: number[];

  if (cues.length >= lines.length) {
    starts = lines.map((_, index) => {
      const cueIndex = Math.floor((index * cues.length) / lines.length);
      return cues[cueIndex].start;
    });
  } else {
    const span = effectiveEnd - spanStart;
    starts = lines.map((_, index) => {
      return spanStart + Math.round((span * index) / lines.length);
    });
  }

  return lines.map((text, index) => {
    const start = starts[index];
    const end =
      index === lines.length - 1
        ? effectiveEnd
        : Math.max(start + 1, starts[index + 1]);
    return { text, start, end };
  });
};

export const buildSceneVoicePlan = (
  scene: Scene,
  sceneIndex: number,
  totalScenes: number,
  manifest: VoiceManifest = defaultVoiceManifest,
): SceneVoicePlan => {
  const lead = sceneIndex <= 0 ? FIRST_LEAD_FRAMES : TRANSITION_FRAMES;
  const trail =
    sceneIndex === totalScenes - 1
      ? TAIL_FRAMES
      : TRANSITION_FRAMES + TAIL_FRAMES;
  const minFrames = Math.round(scene.durationSec * FPS);

  const manifestClips = manifest[scene.id];
  const synced =
    Array.isArray(manifestClips) &&
    manifestClips.length === scene.narration.length &&
    manifestClips.every((clip, idx) => clip.text === scene.narration[idx]);

  if (Array.isArray(manifestClips) && manifestClips.length > 0) {
    let cursor = lead;
    const timedClips: TimedClip[] = manifestClips.map((clip) => {
      const duration = Math.max(1, Math.round(clip.durationSec * FPS));
      const cues = toTimedCues(clip, cursor, duration);
      const item: TimedClip = { ...clip, start: cursor, duration, cues };
      cursor += duration + SENTENCE_GAP_FRAMES;
      return item;
    });

    const voiceEnd = cursor - SENTENCE_GAP_FRAMES;
    const duration = Math.max(
      TRANSITION_FRAMES + 1,
      minFrames,
      voiceEnd + trail,
    );
    const cues = timedClips.flatMap((clip) => clip.cues);
    const lineSlots = buildLineSlots(scene.lines, cues, lead, voiceEnd);

    return {
      duration,
      voiceStart: lead,
      voiceEnd,
      clips: timedClips,
      cues,
      lineSlots,
      synced,
    };
  }

  // Fallback when audio has not been generated yet: keep captions readable from storyboard narration.
  const duration = Math.max(TRANSITION_FRAMES + 1, minFrames, lead + trail + 1);
  const voiceSpan = Math.max(1, duration - lead - trail);
  const weights = scene.narration.map(textWeight);
  const totalWeight = weights.reduce((sum, value) => sum + value, 0) || 1;
  const fallbackCues: TimedCue[] = [];
  let cursor = lead;

  scene.narration.forEach((text, index) => {
    const isLast = index === scene.narration.length - 1;
    const clipFrames = isLast
      ? Math.max(1, lead + voiceSpan - cursor)
      : Math.max(1, Math.round((voiceSpan * weights[index]) / totalWeight));
    fallbackCues.push(...fallbackCuesForSpan(text, cursor, clipFrames));
    cursor += clipFrames;
  });

  const voiceEnd =
    fallbackCues.length > 0
      ? fallbackCues[fallbackCues.length - 1].end
      : lead + voiceSpan;
  const lineSlots = buildLineSlots(scene.lines, fallbackCues, lead, voiceEnd);

  return {
    duration,
    voiceStart: lead,
    voiceEnd,
    clips: [],
    cues: fallbackCues,
    lineSlots,
    synced: scene.narration.length === 0,
  };
};

export const sceneVoicePlan = (
  scene: Scene,
  manifest: VoiceManifest = defaultVoiceManifest,
  scenes: Scene[] = storyboard.scenes,
): SceneVoicePlan => {
  const index = scenes.findIndex((item) => item.id === scene.id);
  return buildSceneVoicePlan(
    scene,
    index < 0 ? 0 : index,
    scenes.length,
    manifest,
  );
};

export const sceneDurationInFrames = (
  scene: Scene,
  manifest: VoiceManifest = defaultVoiceManifest,
  scenes: Scene[] = storyboard.scenes,
): number => {
  return sceneVoicePlan(scene, manifest, scenes).duration;
};

export type SceneSlot = {
  scene: Scene;
  start: number;
  duration: number;
  plan: SceneVoicePlan;
};

export const sceneTimeline = (
  scenes: Scene[] = storyboard.scenes,
  manifest: VoiceManifest = defaultVoiceManifest,
): SceneSlot[] => {
  let start = 0;
  return scenes.map((scene, index) => {
    const plan = buildSceneVoicePlan(scene, index, scenes.length, manifest);
    const slot: SceneSlot = { scene, start, duration: plan.duration, plan };
    const overlap = index === scenes.length - 1 ? 0 : TRANSITION_FRAMES;
    start += plan.duration - overlap;
    return slot;
  });
};

export const previewDurationInFrames = (
  scenes: Scene[] = storyboard.scenes,
  manifest: VoiceManifest = defaultVoiceManifest,
): number => {
  const timeline = sceneTimeline(scenes, manifest);
  if (timeline.length === 0) {
    return 1;
  }
  const last = timeline[timeline.length - 1];
  return last.start + last.duration;
};

export const captionStateAt = (
  plan: SceneVoicePlan,
  frame: number,
): CaptionState => {
  const { cues } = plan;
  if (cues.length === 0) {
    return { text: "", cueIndex: -1, framesSinceStart: 0 };
  }

  const activeIndex = cues.findIndex(
    (cue) => frame >= cue.start && frame < cue.end,
  );
  if (activeIndex >= 0) {
    const active = cues[activeIndex];
    return {
      text: active.text,
      cueIndex: activeIndex,
      framesSinceStart: frame - active.start,
    };
  }

  if (frame < cues[0].start) {
    return {
      text: cues[0].text,
      cueIndex: 0,
      framesSinceStart: Math.max(0, frame),
    };
  }

  let lastSpokenIndex = 0;
  for (let i = 0; i < cues.length; i++) {
    if (frame >= cues[i].start) {
      lastSpokenIndex = i;
    }
  }
  const lastSpoken = cues[lastSpokenIndex];
  return {
    text: lastSpoken.text,
    cueIndex: lastSpokenIndex,
    framesSinceStart: frame - lastSpoken.start,
  };
};

export const captionAt = (scene: Scene, frame: number): string => {
  return captionStateAt(sceneVoicePlan(scene), frame).text;
};

export const voiceSyncIssues = (
  scenes: Scene[] = storyboard.scenes,
  manifest: VoiceManifest = defaultVoiceManifest,
): string[] => {
  const issues: string[] = [];
  for (const scene of scenes) {
    const clips = manifest[scene.id];
    if (!Array.isArray(clips)) {
      issues.push(`scene '${scene.id}' missing in voice-manifest.json`);
      continue;
    }
    if (clips.length !== scene.narration.length) {
      issues.push(
        `scene '${scene.id}' clip count mismatch (${clips.length} vs ${scene.narration.length})`,
      );
      continue;
    }
    scene.narration.forEach((text, index) => {
      if (clips[index].text !== text) {
        issues.push(`scene '${scene.id}' clip ${index + 1} text out of sync`);
      }
    });
  }
  return issues;
};
