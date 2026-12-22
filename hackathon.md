# Hackathon log

- **Project:** HOTSEAT
- **Event:** Build Break
- **What it does:** Paste any startup or product URL to launch a 3-round AI VC interrogation with live market receipts, voice synthesis and push-to-talk defense, cross-round contradiction detection, and real-time multiplayer audience voting.
- **Live app:** https://hotseat-tan.vercel.app
- **Repo:** https://github.com/dhrubasumatary/hotseat
- **Frontend:** Vercel
- **Convex deployment:** https://cool-lemming-327.convex.cloud
- **Components:** none
- **Partner stack:** convex, workos, treg, photon, assemblyai, supermemory, sentry, anchorbrowser
- **Convex features:** schema, tables, indexes, full-text search, queries, mutations, actions, HTTP actions, scheduled functions, file storage, realtime queries
- **Auth:** WorkOS
- **AI models:** gemini-2.5-flash, gemini-2.5-flash-lite, gemini-3.1-flash-lite, assemblyai-tts-1-1, assemblyai-stt-3-7-realtime-agent
- **Started:** 2026-12-22T07:21:25Z
- **Last updated:** 2026-12-22T12:34:55Z

## Partner evidence

- **Convex:** schema, tables, indexes, full-text search, queries, mutations, actions, HTTP actions, scheduled functions, file storage, and realtime queries (`convex/schema.ts`, `convex/arenas.ts`, `convex/pipeline.ts`, `convex/http.ts`, `src/components/Home.tsx`, `src/components/Arena.tsx`)
- **WorkOS:** optional AuthKit sign-in with production and localhost callback redirects and CORS configured, SPA `/callback` state preservation (`?claim=1`), auto-claim upon authenticated Convex socket sync, and server-side verified user lookup via `claimArenaVerified` (`convex/auth.config.ts`, `src/auth/AuthBridge.tsx`, `src/App.tsx`, `src/components/Arena.tsx`, `convex/arenas.ts`, `package.json`)
- **Treg:** live Reddit post search and Google competitor/pricing SERP lookups via `X-Treg-Token` with `X-Treg-Cost-Micro` tracking (`convex/partners/treg.ts`, `convex/pipeline.ts`, `src/components/ReceiptsPanel.tsx`)
- **Photon:** pure-HTTP inbound webhook (`POST /webhooks/photon`) with Standard Webhooks and shared-secret verification plus outbound reply action (`convex/http.ts`, `convex/partners/photon.ts`)
- **AssemblyAI:** short-lived streaming STT token minting, browser WebSocket PCM16 capture with release and 20s silence guards, and `assemblyai-tts-1-1` WAV synthesis stored in Convex Storage (`convex/partners/assemblyai.ts`, `src/hooks/useVoiceDefense.ts`, `src/components/VoiceDesk.tsx`)
- **Supermemory:** per-arena namespace claim ingestion and cross-round hybrid search for contradiction detection (`convex/partners/supermemory.ts`, `convex/pipeline.ts`)
- **Sentry:** wired in with an error boundary, client tracing, `environment` tagging, and `Sentry.captureException` across voice/UI error paths (`src/main.tsx`, `src/hooks/useVoiceDefense.ts`, `src/components/VoiceDesk.tsx`, `src/components/Arena.tsx`, `src/components/Home.tsx`, `package.json`), inactive until `VITE_SENTRY_DSN` is set in Vercel prod
- **Anchor Browser:** stealth headful cloud browser session creation (`proxy` + `captcha_solver` + `headless: false`, recording disabled) returning live `live_view_url` embedded via CDP `viewer=3` canvas iframe with `STREAM` / `VIEW DOSSIER` switcher, Web Unlocker DOM extraction, and automatic session teardown on Round 3 verdict (`convex/partners/anchor.ts`, `convex/pipeline.ts`, `src/components/LiveBrowserPane.tsx`)

## Log

### 2026-12-22 - working tree
Built the initial HOTSEAT workspace before any Git commits (timestamps reflect local file creation and live deployments). Shipped the 5-table Convex schema with full-text hostname search, SSRF-safe URL validation, per-session rate limits, real-time queries/mutations, scheduled 3-round interrogation pipeline, and `POST /webhooks/photon` (`convex/schema.ts`, `convex/arenas.ts`, `convex/pipeline.ts`, `convex/http.ts`).

Wired live partner integrations for Treg, Anchor Browser, AssemblyAI streaming STT and TTS-1.1, Supermemory v5, Gemini structured JSON grading with retry/model fallback, pure-HTTP Photon replies, optional WorkOS AuthKit founder verification, and optional Sentry error boundary (`convex/partners/`, `convex/auth.config.ts`, `src/auth/AuthBridge.tsx`, `src/hooks/useVoiceDefense.ts`, `src/main.tsx`).

Built the dark broadcast-studio UI with zero login wall at `/`, 3-column live arena layout with real extracted Site Dossier preview (`og:image`, favicon, fetch latency, subheadlines), Canvas waveform visualizer, explicit TTS-1.1 audio playback bar, push-to-talk + keyboard defense toggle, Supermemory claim graph, live multiplayer `FUND`/`PASS` voting, thermal micro-cost ledger, and wrapped PNG verdict scorecard export, then deployed Convex production and Vercel (`src/components/`, `src/styles.css`, `vercel.json`).

Verified 9/9 live production evals (SSRF guard, AssemblyAI WebSocket handshake & close, calibrated `FUNDED` and `COOKED` AI/Supermemory rounds, and Photon webhook auth) plus desktop (`1440x900`) and mobile (`390x844`) visual audits with zero horizontal overflow and zero console errors.

Enabled live Anchor Browser video streaming by funding project credits and switching `LiveBrowserPane` (`src/components/LiveBrowserPane.tsx`, `src/styles.css`) to Anchor's CDP canvas viewer (`viewer=3`, dark canvas matching `#070809`) with a responsive 16:11 frame and `STREAM` / `VIEW DOSSIER` toggle, confirming `stripe.com` and `linear.app` live streams render without dark desktop overlays.

Configured WorkOS AuthKit redirect URIs and CORS origins, fixed `/callback` OAuth state preservation and auto-claim flow (`src/App.tsx`, `src/auth/AuthBridge.tsx`, `src/components/Arena.tsx`), and added server-side `claimArenaVerified` user resolution (`convex/arenas.ts`). Redeployed Convex production and Vercel, verified live Claim Badge flow on `https://hotseat-tan.vercel.app/arena/h3fbbr` (`FOUNDER: dhru`, `VERIFIED` mobile pill, `[workos]` telemetry event), and passed 11/11 expanded production evals including live Anchor `live_view_url`, automatic Round-3 Anchor session cleanup, and WorkOS founder badge persistence.

### 2026-12-22 - 169d193
Fixed partial-timeout failure handling in `convex/partners/treg.ts` (`callTregEndpoint` now catches timeouts up to 22s cleanly per endpoint instead of aborting sibling search calls via `Promise.all`) after observing a 15s timeout during live voice interrogation testing, redeployed Convex production, verified privacy exclusions (`.gitignore`), and pushed the clean repository to `https://github.com/dhrubasumatary/hotseat`.

### 2026-12-22 - 9e5a1f0
Shipped the HOTSEAT v2 overhaul across UI/UX, audio/PTT state management, and backend latency/reliability:
- **UI/UX:** Rebuilt `/arena/:slug` into a focused 2-column Broadcast Stage (`1.65fr / 1fr`, `22–28px` hero VC question, collapsible idle waveform, accordion prior rounds) with state-specific `scouting`, `live`, `finished` (verdict-first replay), and `error` views; quarantined all developer telemetry (`X-Treg-Cost-Micro`, `hotseat_{slug}`, Convex stream, Supermemory index status) into the slide-over `InspectorDrawer`; stripped vendor/protocol jargon from user-facing chrome; replaced the 4-box vendor strip with a 3-step human strip and clickable status-aware arena cards (`Join Live` / `View Verdict` / `Retry`); raised `--dim` to `#8a92a1`, removed the hero rainbow gradient, fixed `ScoreCardModal` PNG spacing, added dynamic `document.title`, and added stage-first mobile (`< 1024px`) tabs with both the VC question and `Hold to Defend` sitting above the `844px` fold (`src/components/`, `src/styles.css`, `src/App.tsx`).
- **Audio & PTT:** Added `<audio>` `onError` + `NotAllowedError`-only autoplay prompts, `speechSynthesis` fallback and full cancel/cleanup on mute/PTT/round-change/unmount, `getAttribute("src")` & `isFinite(duration)` guards, WAV header check (`> 44` bytes + `audio/*`), `key={arena.slug}` resets, `setPointerCapture` + `touch-action: none`, `sessionGenRef` cancellation across awaits, synchronous `AudioContext` creation/resume, zero-gain mic routing with `SILENCE_RMS_THRESHOLD = 0.018`, `1350ms` WS flush on `Terminate`/`Termination`, Spacebar/blur/visibility cleanup, and `applyRoundGradeAndAdvance` idempotency (`src/hooks/useVoiceDefense.ts`, `src/components/VoiceDesk.tsx`, `convex/partners/assemblyai.ts`, `convex/arenas.ts`).
- **Speed & Partner Reliability:** Decoupled `createAnchorSession` into `startAnchorLiveSession` with cleanup on error/delete, ran fast 5s direct HTTP fetch in parallel with Treg Tier-1 (`9000ms` timeout, brand Reddit query, grouped Google OR query, Tier-2 category keyword fallback, expanded `extractRows`), enabled `thinkingBudget: 0` on `gemini-2.5-flash`, opened Round 1 immediately while attaching TTS-1.1 audio via `attachRoundAudio`, ran Supermemory `storeFounderClaim` in parallel with grading and persisted real `supermemoryStatus` (`indexed` / `queued` / `failed`), expanded Photon URL extraction for `.in` and general ccTLDs, fixed fallback `PUBLIC_APP_URL` to `https://hotseat-tan.vercel.app`, and added `WORKOS_API_KEY` to `.env.example` (`convex/schema.ts`, `convex/pipeline.ts`, `convex/http.ts`, `convex/partners/`).
- **Verification:** Redeployed Convex prod (`cool-lemming-327.convex.cloud`) and Vercel prod (`https://hotseat-tan.vercel.app`); verified `miithii.in` opens Round 1 in `6.72s` (`6` Treg receipts, `$0.00138`, live Anchor stream + TTS `200`), `convex.dev` opens Round 1 in `9.75s` (`9` Treg receipts, `$0.00138`, `geminiStartOffsetS: 1.61s`, real `supermemoryStatus: "queued"`), Photon `.in` webhook returns `HTTP 200` with `https://hotseat-tan.vercel.app/arena/...`, desktop (`1440x900`) and mobile (`390x844`) audits show zero overflow, zero jargon leaks, and `Hold to Defend` ending at `724.56px` while VC audio auto-plays.
