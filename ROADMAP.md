# md2video ROADMAP

> 本项目进度快照源；同一事项只留一个当前状态，历史「下一步」不构成授权。

## 当前阶段

已完成分镜原型（`storyboard.json`）到 1920×1080 预览视频的闭环，包括本地旁白增量生成与同步校验、波形静音对齐短字幕、要点随旁白逐条亮暗联动、转场与 BGM 自动闪避。Markdown 自动解析成 `storyboard.json` 和浅色讲义视觉主题尚未接入代码。

## 进行中

- 无

## 待办

- 接入 `demo.md` 到 `storyboard.json` 的自动解析流水线
- 按 `docs/visual-style.md` 评估并落地浅色讲义视觉模板
- 按需接入更自然的高质量 TTS 引擎（当前默认使用 macOS `say`）

## 阻塞与待确认

- 无

## 最近完成

- 2026-12-28 16:12：优化旁白、短字幕与口语分镜 -- `scripts/make-voice.py` 增加增量复用、孤儿 WAV 清理、0 秒空音频校验、`--check` 同步检查与波形静音子句切分；`src/timing.ts` 接入短字幕帧同步、缺失清单安全回退与子句对齐要点区间；`src/scenes.tsx` 实现要点「当前亮、看过的暗」及短字幕柔和切句；`src/PreviewVideo.tsx` 缓存静态时间轴计算；重写 `storyboard.json` 为口语播讲版并补齐定向测试；将可重建的 `public/voice/` 与 `__pycache__/` 加入 `.gitignore` 并同步根文档。
- 2026-12-24 15:36：用官方 blank 模板初始化 Remotion 工程，锁定 `4.0.551`，并建立根文档与 Git `main`。

## 最近验证

- 2026-12-28 16:12：运行 `python3 scripts/make-voice.py --force`（13 条口语旁白 WAV 与 35 条短字幕时间轴）、`npm run voice:check`、`npm run lint`、`npm test`（Python 7 项 + Node 5 项全过）、实渲染整片 1080p MP4（`88.90 s`、2667 帧、5.3 MB）及本地 HTML 预览页并截图目检通过。未启动 Studio。
- 2026-12-24 15:36：`npm run lint` 通过；`npx remotion compositions` 列出 `MyComp`（30 fps，1280×720，60 帧）；`npx remotion still MyComp` 渲出 1280×720 PNG。空白模板画面为黑场，属预期。未启动 Studio，也未渲染完整 MP4。
