# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Recordly is an Electron + React (Vite, TypeScript, HeroUI/Tailwind) screen recorder and editor, licensed AGPL-3.0. Native capture is done by platform helpers (Swift/ScreenCaptureKit on macOS, C++/WGC on Windows, a Rust portal helper on Linux) driven from the Electron main process.

## This fork

`origin` is `skezu/Recordly` (GitHub fork of `webadderallorg/Recordly`). It merges two sources, kept as remotes:

- `upstream`: https://github.com/webadderallorg/Recordly (official)
- `kevin`: https://github.com/Kevin-Liu-01/Recordly (macOS fork: native ScreenCaptureKit `sourceRect` cropping for window/area capture, AAC priming trim on export, auto-updates hard-disabled in `electron/updater.ts`, Inter font, red icon)

Sync with `git fetch upstream kevin && git merge upstream/main` (or `kevin/main`). Kevin has rewritten his history once already (see his `fork-1.4` branch), so merges from `kevin` can conflict. Work on a feature branch per change and merge into `main` once the user has validated it.

Because auto-updates are disabled, rebuilding is the only way to update the installed app.

### Fork features and how they stay merge-friendly

- **Auto edit** (AI cuts of retakes, gaps and fillers): `electron/autoEdit/` (analysis pipeline, IPC, Claude Code / Antigravity / Ollama providers), `src/shared/autoEdit/` (pure planning core, tested), `src/components/video-editor/autoEdit/` (panel). It is exposed to the renderer as `window.recordlyAutoEdit`, separate from `electron/preload.ts`'s `electronAPI`.
- **Recording bar appearance** (size, layout, background opacity of the HUD): `src/components/launch/hudAppearance/`, edited in Settings → Recording. Stored in `localStorage` (`recordly.hudAppearance`) and synced to the HUD window through the `storage` event, like the interface language. The bar is scaled with CSS `zoom`, so click-through bounds (built from `getBoundingClientRect`) stay right; layout widths must be read with `offsetWidth`, not bounding rects, and HUD menus (portaled, unzoomed) get an extra `sideOffset`.
- Put fork code in its own folders and touch upstream files only to wire it in (a registration call, a sidebar entry, a props field), marked with a `// Fork:` comment.
- Fork UI strings live next to the feature (French and English), not in `src/i18n/locales/`: adding keys there means editing every locale and conflicts on every upstream sync.
- Claude Code is driven with `claude -p --output-format json --json-schema … --tools "" --strict-mcp-config --setting-sources "" --no-session-persistence`. Never `--bare`, which drops the subscription login. `agy` takes its prompt as the value of `-p`, not from stdin.
- The editor's undo history records one entry per synchronous batch of state setters: apply a multi-part edit in one handler without `await` between setters.

### Build and install the macOS app (Apple Silicon)

Requires `brew install pkgconf cmake` and full Xcode.

```bash
npm ci
npm run build:native-helpers        # recompile Swift helpers into electron/native/bin/
npx tsc && npx vite build --config vite.config.ts \
  && npm run normalize:electron-main-cjs && npm run smoke:electron-main-cjs
npx electron-builder --mac dir --arm64 --publish never -c.mac.notarize=false \
  -c.mac.identity="7B206BE6445D31527F9076F20646C17FE8B8AD33"
```

Then quit Recordly and replace `/Applications/Recordly.app` with `release/mac-arm64/Recordly.app`.

- Always sign with that identity (the user's personal "Apple Development" certificate). It keeps macOS Screen Recording and Accessibility grants across rebuilds. Never use the "Developer ID Application: YUDRAB" identity that is also in the keychain.
- If permissions are toggled on but not honored (signature changed), quit the app, run `tccutil reset ScreenCapture dev.recordly.app && tccutil reset Accessibility dev.recordly.app`, relaunch and re-grant. Screen Recording only takes effect after an app restart.
- Recordly ignores AppleScript quit and SIGTERM; ask the user to quit it rather than killing it.
- A backup of the previous official 1.4.0 app and its user data is in `~/Recordly-backup-1.4.0`.

## Commands

```bash
npm run dev                  # Vite dev server + Electron (vite-plugin-electron)
npm test                     # vitest --run (unit + integration, src/** and electron/**)
npx vitest run path/to/file.test.ts -t "test name"   # single file / single test
npm run typecheck            # tsc --noEmit
npm run lint                 # biome lint (lint:fix to apply)
npm run format               # biome format --write (tabs, width 100)
npm run i18n:check           # validate locale catalogs
npm run test:ui              # Playwright UI tests (tests/ui)
```

CI (`.github/workflows/quality.yml`) runs typecheck, lint, tests and, as advisory, format:check and i18n:check.

`ffprobe-static` ships an x86_64 binary in its `darwin/arm64` folder. Without Rosetta, the `ScreenCaptureKitRecorder.audio.test.ts` tests fail with a `null` exit status. Fix locally with `ln -sf /opt/homebrew/bin/ffprobe node_modules/ffprobe-static/bin/darwin/arm64/ffprobe` (after moving the original away). The packaged app is unaffected: it probes each FFmpeg/FFprobe candidate and falls back to the system binary (`electron/ipc/ffmpeg/binary.ts`).

## Architecture

### Processes and windows

- `electron/main.ts` boots the app. `electron/windows.ts` creates the BrowserWindows. All windows load the same renderer bundle; `src/App.tsx` switches on the `?windowType=` query param (`hud-overlay`, `source-selector`, `countdown`, `editor`, `capture-picker`, `onboarding`, `permission-accessory`, `update-toast`, ...).
- `electron/preload.ts` exposes the whole bridge as `window.electronAPI`. Adding a renderer → main call means touching the preload, the types in `electron/electron-env.d.ts`, and a handler.
- IPC handlers are grouped by domain in `electron/ipc/register/*.ts` and wired by `registerIpcHandlers` in `electron/ipc/handlers.ts`. Shared main-process state lives in `electron/ipc/state.ts`.
- Vite builds the main process to `dist-electron/main.cjs`; `scripts/normalize-electron-main-cjs.mjs` and the smoke script must run after `vite build` or the packaged app won't start.

### Recording

- The renderer drives recording through hooks in `src/hooks/` (`useScreenRecorder`, `startNativeRecorder`, `startBrowserRecorder`, ...). The native path is preferred; the browser `getDisplayMedia` path is the fallback.
- Main-process recording logic is in `electron/ipc/recording/` (per-platform files: `mac.ts`, `windows.ts`, `linuxPortal.ts`; start handlers in `recording/handlers/`).
- macOS: `electron/native/ScreenCaptureKitRecorder.swift` is a standalone CLI. It takes a JSON `CaptureConfig` as argv[1] (display/window/region, fps, audio outputs) and reads commands on stdin (`pause`, `resume`, `stop`, `hud-exclusions <json>`). It writes MP4 with inline AAC plus optional separate system/mic `.m4a` files. The other Swift helpers (window list, cursor monitor, system cursors, permission drag) follow the same pattern.
- Helper resolution (`electron/ipc/paths/binaries.ts`): packaged builds always use the prebuilt binary in `electron/native/bin/<platform-arch>/` (shipped in `app.asar.unpacked`). In dev, the prebuilt is used if newer than the `.swift` source; otherwise the source is compiled with `swiftc` into `userData/native-tools/`. **After editing a `.swift` file, run `npm run build:native-helpers` before packaging**, or the app ships the stale committed binary. The prebuilt binaries are committed.

### Editor and export

- The editor UI lives in `src/components/video-editor/` (`EditorWindow.tsx` is the root). Timeline operations (clip split/trim/speed/merge, captions, zoom, cursor effects, annotations) are pure modules with colocated `*.test.ts`.
- Export has two families:
  - Renderer-side WebCodecs pipelines in `src/lib/exporter/` (`modernExport*` and the older `legacy*` pipeline, plus a GIF exporter). Audio mixing lives in `audioMediaProcessor` / `audioTimelineProcessor`.
  - Native FFmpeg routes in the main process (`electron/ipc/export/`, `electron/ipc/nativeVideoExport.ts`, plus Windows GPU and NVIDIA CUDA helpers).
  - `exportRouteProbes` / `exportRouteHealth` choose between them.
- FFmpeg is built from source at install time (`scripts/install-pinned-ffmpeg.mjs`, hence the `pkgconf`/`cmake` requirement). Whisper (auto-captions) is built by `scripts/build-whisper-runtime.mjs`.

### Other

- i18n: catalogs in `src/i18n/locales/<code>/`. Add keys to `en` first, then mirror them to every locale (see `TRANSLATION_GUIDE.md`).
- `services/` holds the cloud backends (Supabase, the `recordly-share` Worker, emails, browser return pages). These are separate from the desktop app and need `.env.local` values (`.env.example`); they are not required to build or run the recorder locally.
- Tests are colocated next to sources. Many `electron/native/*.test.ts` compile and run the real Swift helpers, so they need macOS and Xcode.
