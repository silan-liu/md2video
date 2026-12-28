import { CalculateMetadataFunction, Composition } from "remotion";
import { PreviewVideo } from "./PreviewVideo";
import { FPS, HEIGHT, previewDurationInFrames, WIDTH } from "./timing";

const calculateMetadata: CalculateMetadataFunction<Record<string, unknown>> = () => {
  return {
    durationInFrames: previewDurationInFrames(),
    fps: FPS,
    width: WIDTH,
    height: HEIGHT,
  };
};

export const MyComposition = () => {
  return (
    <Composition
      id="MyComp"
      component={PreviewVideo}
      durationInFrames={previewDurationInFrames()}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
      calculateMetadata={calculateMetadata}
    />
  );
};
