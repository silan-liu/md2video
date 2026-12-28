# md2video

用 Remotion 把分镜与旁白做成可预览、可渲染的 1080p MP4 视频工程。当前默认 Composition 为 `MyComp`（1920×1080，30 fps），已接入 `storyboard.json` 分镜、本地配音、波形静音对齐短字幕、要点联动动效和 BGM 自动闪避。

## 核心功能

- 分镜驱动时间轴：根据 `storyboard.json` 与 `src/voice-manifest.json` 真实语音时长反推各场景与整片时长
- 本地旁白增量生成与同步校验：`scripts/make-voice.py` 复用未改动音频、清理孤儿 WAV，并通过波形静音检测生成子句短字幕时间轴
- 短字幕与要点联动：底部按子句单行居中切换字幕（无闪断），屏幕要点随旁白子句逐条入场，当前全亮、看过的自动变暗
- 场景转场与混音：相邻场景使用半秒淡入滑动转场，BGM 首尾淡入淡出并在旁白发声时自动压低音量

## 快速开始

运行前提：Node.js `^20.19.0 || ^22.13.0 || >=24`、npm、Python 3（生成本地旁白依赖 macOS `say`）。

```bash
npm install --registry=https://registry.npmjs.org
npm run voice
npm run dev
```

`public/voice/` 不入库，首次拉取或修改 `storyboard.json` 后先执行 `npm run voice` 生成本地旁白，再运行 `npm run dev` 打开 Remotion Studio。

## 常用命令

修改 `storyboard.json` 旁白后，增量生成 WAV 并刷新字幕时间轴：

```bash
npm run voice
```

可按需指定本地语音与语速，或强制全部重跑：

```bash
python3 scripts/make-voice.py --voice Tingting --rate 185 --force
```

校验分镜、语音清单和 WAV 是否同步：

```bash
npm run voice:check
```

代码检查与行为测试：

```bash
npm run lint
npm test
```

查看 Composition、渲染静帧或整片：

```bash
npx remotion compositions
npx remotion still MyComp out/preview.png --frame=540
npx remotion render MyComp out/video.mp4
```

升级 Remotion 时，保持所有 `@remotion/*` 与 `remotion` 为同一精确版本：

```bash
npx remotion upgrade
```

## 配置说明

- `storyboard.json`：场景标题、屏幕要点与旁白文案
- `scripts/make-voice.py`：本地 TTS 生成、静音对齐子句切分与同步校验
- `src/timing.ts`：旁白时间轴、短字幕帧同步、失步安全回退与要点激活区间
- `src/PreviewVideo.tsx` / `src/scenes.tsx`：音频轨、BGM 闪避、转场与场景视觉呈现
- `remotion.config.ts`：CLI 渲染默认项（用 Node API 渲染时需手动传参）
- Remotion 许可证：个人和不超过 3 人的团队可按官方免费条款使用；更大团队或自动化出片需核对 [Remotion License](https://www.remotion.dev/docs/license)

## 相关文档

- [项目进度与验证](ROADMAP.md)
- [文档索引](docs/README.md)
