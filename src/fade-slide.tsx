import type {
  TransitionPresentation,
  TransitionPresentationComponentProps,
} from "@remotion/transitions";
import type { FC } from "react";
import { AbsoluteFill, interpolate } from "remotion";

type FadeSlideProps = {
  distance: number;
};

const FadeSlidePresentation: FC<
  TransitionPresentationComponentProps<FadeSlideProps>
> = ({ children, presentationDirection, presentationProgress, passedProps }) => {
  const entering = presentationDirection === "entering";
  const opacity = entering ? presentationProgress : 1 - presentationProgress;
  const translateX = entering
    ? interpolate(presentationProgress, [0, 1], [passedProps.distance, 0])
    : interpolate(presentationProgress, [0, 1], [0, -passedProps.distance]);

  return (
    <AbsoluteFill
      style={{
        opacity,
        transform: `translateX(${translateX}px)`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

export const fadeSlide = (
  props: FadeSlideProps = { distance: 72 },
): TransitionPresentation<FadeSlideProps> => {
  return {
    component: FadeSlidePresentation,
    props,
  };
};
