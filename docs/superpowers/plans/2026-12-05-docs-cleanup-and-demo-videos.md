# Docs Cleanup and Demo Videos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Short, structured docs with an enforced limit, and three demo videos in the README.

**Architecture:** A Node check script enforces the doc rules from the pre-commit hook. The videos come from the app's
own MP4 export, driven in Chrome with mock data, then compressed with ffmpeg.

**Tech Stack:** Markdown, Node, git hooks, playwright-core (scratch only), ffmpeg.

**Spec:** `docs/superpowers/specs/2026-12-05-docs-cleanup-and-demo-videos-design.md`

## Global Constraints

- ASD-STE100. No em dashes.
- Keep all binding rules, invariants and measured costs.
- No app behavior change. No change to `docs/superpowers/` apart from this spec and plan.
- No real photos or people.

## Review Focus

- A rewrite drops a binding rule or a measured cost: compare identifiers and numbers, old against new.
- A rewrite breaks a link or a heading anchor: check all relative links and anchors.
- A docs-only commit skips the hook gate: the doc check runs before the early exit.
- A video has no audio track or is silent: check with `ffprobe` and `volumedetect`.
- A video is too large for a repository: each MP4 is 5 MB at most, each preview 4 MB at most.

### Task 1: Doc rules and check

**Files:** Create `docs/style.md`, `scripts/check-docs.mjs`. Modify `.githooks/pre-commit`, `AGENTS.md`.

- [ ] `check-docs.mjs [files]`: word limit for each file, prose line 120 characters at most, table row 300 at most,
  no em dash, relative links and anchors resolve. It skips `docs/superpowers/` and code blocks.
- [ ] Word limits: `AGENTS.md` 2000, `README.md` 800, `docs/agents/*` 1600, other docs 1500.
- [ ] Run it. Expected: FAIL on the current docs.
- [ ] Call it in the hook before the docs-only exit. Commit with Task 2 to 4 (the check must pass first).

### Task 2: Architecture and development guide

- [ ] Rewrite `docs/architecture.md` as a map: parts, data flow, config. Move details to `docs/agents/`.
- [ ] Rewrite `docs/development.md`. Split rollout and deploy steps to `docs/deployment.md`.

### Task 3: Agent notes

- [ ] Rewrite each `docs/agents/*.md` in the structure of `docs/style.md`.
- [ ] Move the shared player, music and export notes to `docs/agents/shows.md`.

### Task 4: Human docs

- [ ] Rewrite the guides, `README.md`, package READMEs and `AGENTS.md`.
- [ ] Run `node scripts/check-docs.mjs`. Expected: PASS.
- [ ] Compare identifiers and numbers, old against new. Restore each lost fact. Commit.

### Task 5: Demo videos

**Files:** Create `docs/screenshots/{galaxy,slideshow,mosaic}.mp4` and `.webp`. Modify `README.md`.

- [ ] Record each show with its "Save video" action. Slideshow: 16 photos. Mosaic: 3 people. Music on.
- [ ] Compress with ffmpeg. Verify the streams, the audio level, the sizes, and look at frames.
- [ ] Add the previews with links to the README. Commit.

### Task 6: Finish

- [ ] Run the doc check and the hook. Push the branch and open a pull request.
