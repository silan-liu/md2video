# md2video 项目规范

## 项目定位与核心功能

用 Remotion 把分镜与旁白做成可预览、可渲染的 1080p MP4。当前已跑通分镜 JSON、本地配音生成与同步校验、波形对齐短字幕、要点联动动效与 BGM 闪避；Markdown 自动转分镜和浅色讲义视觉模板尚未接入。

- Remotion Studio 预览与 Composition 注册
- 本地旁白增量合成、波形对齐短字幕与同步检查
- 命令行渲染静帧和视频

## 核心目录结构

```text
md2video/
├── src/                 # Remotion 入口、时间轴、场景组件与语音清单
├── scripts/             # 本地旁白生成/校验脚本与定向行为测试
├── docs/                # 现行产品与视觉风格文档
├── public/              # 静态资源（字体、BGM、生成的旁白 WAV）
└── out/                 # 渲染产物，不入库
```

## 文档入口

- 项目说明与使用手册：`README.md`
- 当前进度与验证快照：`ROADMAP.md`
- 其他现行文档：`docs/README.md`

## 约定与注意事项

- 包管理器用 npm。`remotion`、`@remotion/cli`、`@remotion/eslint-config-flat` 等 Remotion 系列包必须锁定同一精确版本，不要加 `^`。
- 画面入口是 `src/index.ts`，Composition 在 `src/Composition.tsx` 注册。
- 修改 `storyboard.json` 旁白后必须运行 `npm run voice` 更新 `public/voice/` 与 `src/voice-manifest.json`，并用 `npm run voice:check` 核验同步。
- `remotion.config.ts` 只作用于 CLI；用 Node API 渲染时要把选项直接传给 API。
- 渲染产物写到 `out/`。不要改 `node_modules/`。
- 本机 npm registry 若仍是 `http://registry.npmjs.org`，安装时改用 `https://registry.npmjs.org`。GitHub 主站不可达时，不要依赖 `npx create-video` 拉模板。

## 项目红线

- 密钥、token 不进代码、不进 Git。
- 不把 `.tmp/`、`out/`、`node_modules/`、`public/voice/` 提交入库（本地旁白由 `npm run voice` 生成）。

## 常用命令与验证

安装与开发启动：

```bash
npm install --registry=https://registry.npmjs.org
npm run dev
```

旁白同步与日常局部改动（定向快验）：

```bash
npm run voice
npm run voice:check
npm run lint
npm test
npx remotion compositions
```

跨模块核心改动或发布前（全量校验）：

```bash
npm run voice:check
npm run lint
npm test
npx remotion still MyComp out/preview.png --frame=540
npx remotion render MyComp out/video.mp4
```
