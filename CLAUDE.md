# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**Katman** (`katman-ofis`): Electron desktop "office" for local AI agent teams. Agents are wrappers around installed coding CLIs (Codex, Claude Code, Gemini CLI, OpenCode) shown in a 3D/pixel office scene (three.js). UI strings and error messages are Turkish; keep new user-facing text in Turkish.

## Commands

```bash
npm start                         # builds ui/sketch (esbuild) then launches electron .
npm test                          # unit tests: node --test tests/*.test.cjs
node --test tests/engine.test.cjs # single unit test file
npm run package                   # builds dist/Katman/ (portable); installer.iss needs Inno Setup
node tests/desktop-smoke.cjs      # one Playwright smoke test
```

- `*-smoke.cjs` tests are not part of `npm test`. They launch the **packaged** `dist/Katman/Katman.exe` through `playwright-core`, so run `npm run package` first. Each test gets an isolated, pre-seeded profile from `tests/seeded-profile.cjs`. Screenshots go to `.smoke/`.
- `KATMAN_PROFILE=<dir>` overrides Electron `userData`. Use it to run against a throwaway profile.
- `ui/sketch/` is build output from `sketch-build.cjs` (Excalidraw bundle from `ui/sketch-entry.js`). Do not edit it by hand.

## Architecture

Plain CommonJS main process (no TS, no bundler except the sketch editor). The renderer is native ES modules loaded straight from `ui/index.html`, with `../node_modules` referenced directly.

- **IPC is one channel.** `preload.cjs` exposes `window.katman` with `do(op, payload)` → `ipcRenderer.invoke('office', op, payload)`, plus `onState` and `onTerminal` listeners. In `main.cjs`, `action(op, p)` is a big `switch(op)` that validates input (`required`/`str` with length caps), mutates state, and returns `snapshot()`. To add a renderer feature, add a `case` in `action` and call `katman.do('<op>')` from `ui/`.
- **State push.** `main.cjs` emits the full `snapshot()` on the `state` channel after changes. The renderer re-renders from it. There is no fine-grained store.
- **Persistence (in `userData`):** `preferences.json` holds projects and shared agent/team/role profiles. `office-<sha256(folder)[:24]>.json` holds per-project office state. Writes use the tmp-file + rename pattern (`flag:'wx'`).
- **`office.cjs` / `Office` class:** task orchestration. `turn()` builds the agent prompt (role, project memory context, tool guide) and calls the runner. Team runs: a leader produces a JSON job plan that `validatePlan` checks (≤30 jobs, members only, DAG without cycles, `requireEdge` permissions). Agents can ask blocking questions (`decisions`). Native CLI session ids are cached in `nativeSessions`.
- **`engine.cjs`:** CLI engine registry (`engines`). Covers detection/inventory of each CLI's skills, plugins and MCP config (reads `~/.codex/config.toml`, Claude/Gemini/OpenCode configs), invocation building, and output decoding. It also covers quota parsing (`parseClaudeLimits`, `observedQuota`).
- **`profiles.cjs`:** role/agent templates, palette, and access rules (`accessOf`, `maySend`, `requireEdge`) that gate who can message or hand off to whom.
- **`memory.cjs` / `memory-tools.cjs`:** Katman's per-project memory lives in the *target* project at `<project>/Katman Office/hafiza/` (`index.json` + generated `MEMORY.md`). Symlinked memory paths are rejected. Agents may end answers with `Karar:` / `Ders:` lines, which become memory suggestions. `memory-tools.cjs` manages optional external memory/graph tools.
- **`projects.cjs`:** detects project type and ops in a folder (`detectOps`).
- **Terminals:** `node-pty` backs room terminals. Output streams on the `terminal` channel to xterm in the renderer.

## Notes

- `devam.md` is a session-resume scratch file ("Özet" + "Son olanlar"). Read it when continuing earlier work.
- Git repo exists but has no commits yet.

<!-- kavrix-second-brain:start -->
## Kavrix Second Brain (proje hafızası)
- Konum: `Kavrix-Code/kavrix-second-brain/` — `MEMORY.md` (özet), `index.json` (tüm notların kısa dökümü), `entries/*.md` (notlar).
- Göreve başlamadan önce `MEMORY.md` dosyasını oku; ayrıntı gerekiyorsa `index.json` içinden ilgili notu bulup yalnız o `entries/<id>.md` dosyasını aç. Projeyi baştan tarama.
- Kavrix ajan takımında notları uygulama yazar: kalıcı bilgi, karar, uyarı veya dersleri rapordaki `memory` alanıyla öner; görev bitince değişiklik kaydı otomatik eklenir.
- Takım dışında elle çalışıyorsan önemli değişikliği aynı biçimde (`---` arasında JSON değerli başlık + metin) `entries/` altına yeni bir `.md` olarak ekleyebilirsin. Mevcut notları silme.
<!-- kavrix-second-brain:end -->
