import { linearTiming, TransitionSeries } from "@remotion/transitions";
import {
  AbsoluteFill,
  Audio,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { fadeSlide } from "./fade-slide";
import { SceneView } from "./scenes";
import { sceneTimeline, TRANSITION_FRAMES } from "./timing";

const FADE_SEC = 1.5;
const BGM_VOLUME = 0.5;
const BGM_UNDER_VOICE = 0.16;

const TIMELINE = sceneTimeline();
const DRY_SLOT = TIMELINE.find((slot) => slot.scene.id === "dry");
const VOICE_RANGES: Array<[number, number]> = TIMELINE.flatMap((slot) =>
  slot.plan.clips.map((clip) => {
    const start = slot.start + clip.start;
    return [start, start + clip.duration] as [number, number];
  }),
);

export const PreviewVideo: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const fadeFrames = Math.round(FADE_SEC * fps);
  const bgmVolume = interpolate(
    frame,
    [0, fadeFrames, durationInFrames - fadeFrames, durationInFrames - 1],
    [0, BGM_VOLUME, BGM_VOLUME, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const dryGain = DRY_SLOT
    ? interpolate(
        frame,
        [
          DRY_SLOT.start,
          DRY_SLOT.start + 8,
          DRY_SLOT.start + DRY_SLOT.duration - 8,
          DRY_SLOT.start + DRY_SLOT.duration,
        ],
        [1, 0, 0, 1],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
      )
    : 1;
  const voiceGain = VOICE_RANGES.reduce((gain, [start, end]) => {
    const ducked = interpolate(
      frame,
      [start - 6, start, end, end + 8],
      [1, BGM_UNDER_VOICE / BGM_VOLUME, BGM_UNDER_VOICE / BGM_VOLUME, 1],
      { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
    );
    return Math.min(gain, ducked);
  }, 1);

  return (
    <AbsoluteFill style={{ backgroundColor: "#08080E" }}>
      <Audio
        src={staticFile("bgm.mp3")}
        loop
        volume={bgmVolume * dryGain * voiceGain}
      />
      {TIMELINE.flatMap((slot) =>
        slot.plan.clips
          .filter((clip) => clip.file.length > 0)
          .map((clip) => (
            <Sequence
              key={clip.file}
              from={slot.start + clip.start}
              durationInFrames={clip.duration + 2}
            >
              <Audio src={staticFile(clip.file)} />
            </Sequence>
          )),
      )}
      <TransitionSeries>
        {TIMELINE.flatMap((slot, index) => {
          const sequence = (
            <TransitionSeries.Sequence
              key={slot.scene.id}
              durationInFrames={slot.duration}
              style={{
                translate: "8px 0px",
                scale: 1.002,
              }}
            >
              <SceneView scene={slot.scene} plan={slot.plan} />
            </TransitionSeries.Sequence>
          );

          if (index === TIMELINE.length - 1) {
            return [sequence];
          }

          return [
            sequence,
            <TransitionSeries.Transition
              key={`${slot.scene.id}-transition`}
              presentation={fadeSlide()}
              timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
            />,
          ];
        })}
      </TransitionSeries>
    </AbsoluteFill>
  );
};
