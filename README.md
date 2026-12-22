# HOTSEAT

**Live App:** https://hotseat-tan.vercel.app  
**Build Log:** [`hackathon.md`](./hackathon.md)

Paste any startup or product URL and step into the **HOTSEAT** — an AI VC opens your live site on screen in a stealth cloud browser, pulls real Reddit & competitor receipts, grills your weakest claim by voice, and scores your live push-to-talk defense in front of a real-time multiplayer audience.

## Architecture & Partner Stack

- **Convex** (`convex/schema.ts`, `convex/arenas.ts`, `convex/pipeline.ts`, `convex/http.ts`): Realtime database, full-text search index, File Storage for VC TTS audio, scheduled 3-round background pipeline, HTTP webhook router.
- **Anchor Browser** (`convex/partners/anchor.ts`, `src/components/LiveBrowserPane.tsx`): Stealth headful cloud browser session embedded via CDP `viewer=3` `live_view_url`, plus Web Unlocker page extraction (`STREAM` / `VIEW DOSSIER` toggle) and automatic Round-3 teardown.
- **Treg** (`convex/partners/treg.ts`, `src/components/ReceiptsPanel.tsx`): Live Reddit thread & Google SERP competitor lookups authenticated with `X-Treg-Token`, partial-resilient timeout handling, and per-call `X-Treg-Cost-Micro` ledger tracking.
- **AssemblyAI** (`convex/partners/assemblyai.ts`, `src/hooks/useVoiceDefense.ts`, `src/components/VoiceDesk.tsx`): `assemblyai-tts-1-1` voice generation for VC grilling + temporary-token WebSocket Streaming STT (`assemblyai-stt-3-7-realtime-agent`) with strict release and 20s silence socket-close guards.
- **Supermemory** (`convex/partners/supermemory.ts`): Per-arena namespace (`hotseat_<slug>`) storing founder claims across rounds and catching contradictions in Rounds 2–3.
- **Gemini (`gemini-2.5-flash`)** (`convex/partners/llm.ts`): Structured JSON opening grill generation, defense grading, contradiction detection, and final verdict.
- **Photon** (`convex/http.ts`, `convex/partners/photon.ts`): Pure-HTTP inbound webhook (`POST /webhooks/photon`) + outbound reply with live Arena URL.
- **WorkOS AuthKit** (`convex/auth.config.ts`, `src/auth/AuthBridge.tsx`, `convex/arenas.ts`): Optional founder verification (`Claim Badge`) without gating `/` behind a login wall.
- **Sentry** (`src/main.tsx`): Client error boundary and performance tracing when `VITE_SENTRY_DSN` is set.

## Local Development

```bash
npm install
npx convex dev
npm run dev
```

Set frontend variables from `.env.example` and configure backend secrets with `npx convex env set <KEY> <VALUE>`.
