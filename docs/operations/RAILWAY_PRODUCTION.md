# StudyTogether production handover ? 2026-12-11

## Scope and architecture

Classroom MVP for about 10?20 concurrent call participants, intended for short-term use. Keep the existing single backend replica/worker and avoid provisioning additional paid resources.

- GitHub: Tanh6969/StudyTogether, PR #15 (performance and recording release).
- Frontend: https://frontend-production-bb66bee5.up.railway.app/
- Backend: https://backend-production-94071a7a.up.railway.app/
- Railway backend and Supabase database: Singapore; frontend served by Railway Website/CDN. Singapore edge was observed in production checks, not guaranteed for every network.
- Supabase: existing Postgres/Auth/Realtime and resource storage.
- LiveKit Cloud: media and RoomComposite Egress; private Railway S3-compatible bucket stores MP4.
- Gemini Live: Vietnamese microphone transcription, using the existing configured server credentials.
- No new replica, Redis, VM or separate recording backend.

## Changes in this release

| Commit | Change |
| --- | --- |
| e00556f | Prior main baseline, Vietnamese live captions (PR #14) |
| 4373da0 | Combined explicit room-connect request, query hydration, clock isolation, lazy features |
| c1350f5 | Production Dockerfile, Railway configuration and S3 addressing |
| a82af18 | Room snapshot, redundant request reduction, adaptive media |
| 6c98f91 | SPA deep-link fallback and immutable asset caching |
| 918d848 | Database connection starvation fix, recording lifecycle and owner deletion |
| 477d14b | Permanent game entry; dedicated recording template, shared canvas/game composition |
| 8e7073b | Browser translation opt-out on recording template |

The connect endpoint preserves explicit takeover and ownership checks. It replaces the sequential join/claim/token flow for normal real-service lobby confirmation. Snapshot combines roster, membership and group roles; legacy endpoints remain compatible. Release the membership read transaction before borrowing another coordinator connection. Do not hold both connections while waiting.

Recording supports durable stop requests during startup, automatic end when the last participant leaves, periodic reconciliation, capture generations, storage existence checks before signing downloads, and separate owner-only deletion of terminal video and ended transcript. The custom template renders microphone audio, camera/avatar tiles, screen share and public shared whiteboard/slide/game projections. It does not record arbitrary desktop or private UI. Shared canvas sampling is 2 FPS while recording, with sender election, bounded JPEG frames and expiry; content must be rendered by a participating updated client. It is not a pixel-perfect recording of every user's screen. Game private words are excluded from the public projection until revealed. The recorder page opts out of translation and is not cached.

## Configuration and secrets

Never commit production .env files, credentials, access tokens, private media, signed URLs, local virtual environments or QA account passwords. Use Railway Variables and local ignored frontend build configuration. Existing demo credentials are for isolated demos only; do not reuse them for production.

Backend variable names are in backend/.env.example. For the deployed stack:
- DATABASE_URL: existing Supabase pooler connection; MEETING_SESSION_DATABASE_URL optional, defaults to the same database.
- SUPABASE_URL, SUPABASE_SECRET_KEY and SUPABASE_PUBLISHABLE_KEY: existing project credentials.
- LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET: existing LiveKit project. Configure signed webhook to backend /livekit/webhook.
- LIVE_CAPTIONS_ENABLED=true; GEMINI_LIVE_API_KEY configured. Confirm quota and data-use terms before sending real audio.
- MEETING_RECORDING_ENABLED=true; MEETING_RECORDING_TEMPLATE_URL=https://frontend-production-bb66bee5.up.railway.app/recording.html
- MEETING_RECORDING_S3_BUCKET, REGION, ENDPOINT, ACCESS_KEY, SECRET_KEY (with MEETING_RECORDING_S3_ prefix): existing private storage. MEETING_RECORDING_S3_URL_STYLE=virtual for the current Railway storage; use path only when required by the provider.
- CORS_ALLOWED_ORIGINS and FRONTEND_BASE_URL: match deployed frontend.
- Keep one worker for the caption/recording lifecycle processes. Do not enable autoscaling without revisiting process ownership.

Frontend build settings: VITE_API_BASE_URL, VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (publishable only), VITE_USE_MOCK=false. Set VITE_SHOW_DEMO_ACCOUNTS according to classroom policy. Never expose a server credential in VITE_*.

## Database migrations

For a new database, apply backend/db/migrations/001 through 018 in order, following the existing Supabase schema instructions. For an existing deployment, apply only migrations not already present; inspect the database and back up before changing it. Do not rerun initialization on production.

Meeting coordinator migration 011 and capture migrations 016?018 belong in the database used by the meeting coordinator. Migrations 017 and 018 add stop/failure/transcript-deletion metadata and allow a new capture after a previous call with the same provider SID ends. The production migrations have already been applied. The database is private; do not expose meeting_internal tables to browser roles.

## Rebuild and deploy

1. Check out the intended Git revision and review the diff. Configure secrets outside Git.
2. Apply pending compatible database migrations.
3. Build frontend with npm ci and npm run build from frontend/. The full dist directory must include recording.html, _headers and _redirects. Publish it to the existing Railway frontend Website service (railway up <absolute-dist-directory> --path-as-root --website --service frontend --environment production).
4. Check the actual recording.html response has recording-root, translation opt-out and no-store, and that all linked assets return 200. Check a deep room URL returns the SPA.
5. Set MEETING_RECORDING_TEMPLATE_URL only after the template is available. Deploy backend/ to the existing backend service using railway up <absolute-backend-directory> --path-as-root --service backend --environment production. The committed Dockerfile starts one Uvicorn worker; railway.toml defines /health.
6. Check deployment status, /health, /openapi.json, logs, auth rejection and authorized classroom workflows. Verify captions, stop/auto-stop, MP4 playback, game and archive deletion using separate consented QA data. Refresh participating browsers after release.
7. If a regression is found, roll back to a compatible known-good frontend/backend release. Do not blindly undo migrations or delete user media. Review schema compatibility, especially the capture uniqueness changes, before rollback.

## Evidence and limitations

Observed production release IDs at handover:
- frontend e857b5a3-f6dc-40b1-81a5-e35e327cdfb3 (translation opt-out, SUCCESS)
- backend 7a13c37d-676c-4598-92a0-deeb885c763b (custom recorder, SUCCESS)
- Both public URLs returned HTTP 200. Recording HTML translation opt-out was verified on production.

Recorded prior test runs (not a new CI certification):
- Backend: 808 non-integration tests passed; earlier six targeted real-local-Postgres tests passed.
- Frontend: 400 tests in the last full run; seven dedicated game/recording tests passed separately (overlapping tests; do not add counts). Subsequent translation-only build and HTML checks passed.
- Local PostgreSQL with synthetic identities: pre-fix 20 simultaneous join workflows timed out; post-fix 20/20 and 30/30 completed, P95 392 ms and 334 ms. This is API/token throughput, not 30 concurrent real video calls.
- Production public groups read load: 72 requests, 100% success, at 1/3/5 requests per second for eight seconds each; P95 80.2 ms at 5 req/s. This is not a capacity ceiling.
- Local 100-user snapshot comparison: P95 663 ms vs 1306 ms old flow; 300 vs 900 HTTP requests and 2070 vs 4140 SQL statements across three rounds.
- User reported faster join and provided a downloaded MP4 showing shared game/whiteboard and camera. A translation popup was embedded in the MP4; the opt-out was deployed but another fresh MP4 has not yet been verified.
- Real 10?20 participant WebRTC call, sustained load, full recording/slide/audio transitions and post-opt-out MP4 are not yet completely certified. Some browser/production QA actions were blocked by tool restrictions; no claim of full end-to-end coverage.

## Troubleshooting

- Missing game: confirm the new frontend bundle is loaded and the game tab is visible before starting an activity.
- Recording stuck: inspect provider Egress status and backend reconciliation logs; do not label a missing or empty file as successful.
- Black video: confirm the custom template URL and active shared/camera tracks; avatar rendering should still show participants without camera.
- Translation overlay: verify recording.html has translate=no, notranslate class and google notranslate meta; create a new recording. Already encoded overlays cannot be removed by updating the app.
- Captions: confirm Gemini credentials/model/quota and microphone publication. Do not log keys or transcript contents.
- Capacity: test in an isolated environment before increasing production load. No need to increase server size for the classroom without evidence.
