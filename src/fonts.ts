import { loadFont } from "@remotion/fonts";
import { staticFile } from "remotion";

export const fontFamily = "Noto Sans SC";

const weights = [
  ["400", "fonts/NotoSansSC-Regular.ttf"],
  ["500", "fonts/NotoSansSC-Medium.ttf"],
  ["700", "fonts/NotoSansSC-Bold.ttf"],
] as const;

for (const [weight, path] of weights) {
  void loadFont({
    family: fontFamily,
    url: staticFile(path),
    weight,
  });
}
