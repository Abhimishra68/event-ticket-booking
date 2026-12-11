# AI Prompts & Raw Transcripts

Per `AGENTS.md` Section 5 and the Incubyte kata specification, this folder contains verbatim, unedited, unsummarised raw Antigravity session transcripts (`transcript.jsonl` and `transcript_full.jsonl`) covering every planning, execution, QA, deployment, and audit conversation for `event-ticket-booking`. Only database credentials/passwords, deploy hooks/tokens/JWTs, personal email addresses, and local machine user paths (`<USER_HOME>`) have been redacted.

## Included Sessions

| Folder | Session ID | Role / Scope |
|---|---|---|
| `01-planning-initial-73603f27/` | `73603f27-530c-46f0-b170-eb7f1b5c7f11` | Initial planning & architecture specification analysis |
| `02-planning-iteration-7877718c/` | `7877718c-f0cb-47a3-8022-b0ef67bc2350` | TDD phase breakdown & `AGENTS.md` planning refinement |
| `03-execution-qa-deploy-audit-50fb3950/` | `50fb3950-af3c-4c48-a3d1-9b8a10ced557` | Main implementation, TDD Red-Green-Refactor execution, QA audit, Render/Vercel/Neon deployment, & final fixes |
| `04-subagent-responsive-ui-68b5e717/` | `68b5e717-3565-4d2e-9e96-ffc72c71e3db` | Browser subagent: Responsive UI Inspector |
| `05-subagent-desktop-tablet-033ee495/` | `033ee495-fab9-43ef-b924-f87cca6b8864` | Browser subagent: Desktop/Tablet UI Verifier |
| `06-subagent-live-viewport-f1340c75/` | `f1340c75-2c65-4529-b92b-7c8988dd4378` | Browser subagent: Live Multi-Viewport Inspector |
| `07-subagent-exploratory-qa-9b5dd5af/` | `9b5dd5af-2485-4dc4-ac92-f879e6195c5c` | Browser subagent: Exploratory Browser QA Tester |
| `08-subagent-cloud-deploy-9cec9428/` | `9cec9428-fea6-4eab-a0b2-e79cdb7a8422` | Browser subagent: Cloud Deploy Browser Operator (Render / Vercel / GitHub) |
| `09-subagent-live-smoke-45d4657b/` | `45d4657b-2f0f-4235-979b-015ca3bde24c` | Browser subagent: Live Production Smoke Tester |
| `10-side-session-neon-audit-18c91cac-lines-619-650/` | `18c91cac-c772-400e-9090-3a4dac0d58c6` *(lines 619–650)* | Verbatim Dec 11 segment checking `NEON_DIRECT_DATABASE_URL` & drafting the audit prompt *(lines 1–618 omitted as unrelated prior workspace history)* |
| `11-subagent-vercel-env-check-b1dc2bb9/` | `b1dc2bb9-e3dd-436f-91f7-fa1e0f697f64` | Browser subagent: Vercel environment variable verification spawned from `18c91cac` |
