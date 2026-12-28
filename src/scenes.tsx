import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { fontFamily } from "./fonts";
import {
  captionStateAt,
  sceneVoicePlan,
  type Scene,
  type SceneVoicePlan,
} from "./timing";

const COLORS = {
  bg: "#08080E",
  text: "#FFFFFF",
  accent: "#49E87F",
};

const DIMMED_LINE_OPACITY = 0.42;

const enter = (frame: number, start: number, span = 10): number => {
  return interpolate(frame, [start, start + span], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
};

export const SceneView: React.FC<{
  scene: Scene;
  plan?: SceneVoicePlan;
}> = ({ scene, plan }) => {
  const frame = useCurrentFrame();
  const voicePlan = plan ?? sceneVoicePlan(scene);
  const eyebrowShown = enter(frame, 0, 8);
  const titleShown = enter(frame, 4, 10);
  const subtitleShown = enter(frame, 8, 10);
  const caption = captionStateAt(voicePlan, frame);
  const cueEnter =
    caption.cueIndex <= 0
      ? subtitleShown
      : enter(caption.framesSinceStart, 0, 4);
  const captionOpacity =
    caption.cueIndex <= 0 ? subtitleShown : subtitleShown * cueEnter;
  const captionLift = caption.cueIndex <= 0 ? 0 : (1 - cueEnter) * 4;
  const captionFontSize = caption.text.length > 26 ? 34 : 42;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.bg,
        color: COLORS.text,
        fontFamily,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 248,
          left: 220,
          right: 160,
        }}
      >
        <div
          style={{
            color: COLORS.accent,
            fontSize: 42,
            fontWeight: 500,
            lineHeight: 1.15,
            opacity: eyebrowShown,
          }}
        >
          {scene.eyebrow}
        </div>
        <div
          style={{
            marginTop: 36,
            maxWidth: 1480,
            fontSize: scene.title.length > 16 ? 64 : 78,
            fontWeight: 700,
            lineHeight: 1.2,
            opacity: titleShown,
            transform: `translateY(${(1 - titleShown) * 12}px)`,
          }}
        >
          {scene.title}
        </div>
        <div
          style={{
            marginTop: 72,
            display: "flex",
            flexDirection: "column",
            gap: 40,
          }}
        >
          {voicePlan.lineSlots.map((slot, index) => {
            const shown = enter(frame, slot.start, 10);
            const isLast = index === voicePlan.lineSlots.length - 1;
            const dimmed = isLast ? 0 : enter(frame, slot.end, 10);
            const opacity =
              shown * (1 - (1 - DIMMED_LINE_OPACITY) * dimmed);
            return (
              <div
                key={slot.text}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 30,
                  opacity,
                  transform: `translateY(${(1 - shown) * 10}px)`,
                }}
              >
                <div
                  style={{
                    width: 6,
                    height: 38,
                    backgroundColor: COLORS.accent,
                    flexShrink: 0,
                  }}
                />
                <div
                  style={{
                    fontSize: 38,
                    fontWeight: 500,
                    lineHeight: 1.2,
                  }}
                >
                  {slot.text}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {caption.text ? (
        <div
          style={{
            position: "absolute",
            left: 160,
            right: 160,
            bottom: 72,
            textAlign: "center",
            fontSize: captionFontSize,
            fontWeight: 500,
            lineHeight: 1.3,
            whiteSpace: "nowrap",
            opacity: captionOpacity,
            transform: `translateY(${captionLift}px)`,
          }}
        >
          {caption.text}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
