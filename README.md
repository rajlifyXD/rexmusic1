# REX — Connected Edition

REX is a mobile-first music web app with a React/Vite frontend, a FastAPI API, Supabase Auth/PostgreSQL for user accounts and private libraries, and a Node.js `@distube/ytdl-core` streaming sidecar. It is a web app, not a native APK.

**Live website:** https://rexmusic.site  
**Admin console:** https://rexmusic.site/admin (requires the private backend admin token)

## Features

- Username/password accounts with one-time recovery codes.
- Separate user profiles, likes, playlists, history, saved items, settings, and playback offsets protected by Supabase Row Level Security.
- Search/catalogue, lyrics, artwork proxy, and audio streaming through the FastAPI backend.
- Original REX player, queue, lyrics, seeking, quality selection, and artwork presentation.
- Windows and Android/Termux setup and LAN access.
- Private admin console with Oracle service health, resource usage, systemd logs, and locally captured browser console diagnostics.

## Quick start — Windows

Requirements: Python 3.11+, Node.js 22.22.2+, 24.15.0+, or 26+.

```powershell
Copy-Item .env.example .env
# Add your Supabase Project URL, publishable key, and backend-only secret key to .env.
powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1
.\run-windows.bat
```

For same-Wi-Fi phone access, run `.\run-lan.bat` and open the Network URL printed in the terminal.

## Android / Termux

```bash
bash termux-setup.sh
bash termux-run.sh
```

## Production architecture

- Frontend: Vercel, served at https://rexmusic.site.
- API and streaming sidecar: Oracle Ubuntu server, exposed at https://api.rexmusic.site.
- Database and authentication: Supabase.

The frontend Vercel project uses `frontend` as its Root Directory and `VITE_API_BASE_URL=https://api.rexmusic.site`. The Oracle backend runs FastAPI under systemd and starts the local Node `@distube/ytdl-core` sidecar. See [docs/VERCEL-DEPLOYMENT.md](docs/VERCEL-DEPLOYMENT.md) for frontend deployment settings.

## Admin console setup

Set a long random `REX_ADMIN_TOKEN` in the Oracle backend `.env` file. Never put this value in a `VITE_*` variable or commit it to GitHub. The admin console is served at https://admin.rexmusic.site (also https://rexmusic.site/admin) and asks for this token and stores it only in the current browser tab. Server logs are read from `journalctl -u rex-backend.service`; browser console diagnostics are captured locally on the device that opens REX. The private dashboard also shows signed-in users, active listener heartbeats (90-second window), and concurrent audio responses. Presence requires a signed-in client to keep the app open; stream counts are per active backend response and reset on server restart.

## Supabase setup

See [docs/SUPABASE-SETUP.md](docs/SUPABASE-SETUP.md). For a new Supabase project, run `database/001_schema.sql` followed by `database/002_security_hardening.sql` in the SQL Editor. If your existing REX project already has the schema and hardening patch, do not rerun them.

## Repository hygiene and private data

The source bundle intentionally excludes `.env`, SQLite databases, build output, dependency folders, obsolete one-off patch installers, and backup copies of source files. Keep private local database backups outside the Git repository. Never commit the Supabase secret/service-role key or the admin token.

## Playback engine notes

The local audio path is `HTMLAudioElement → /api/stream/{video_id} → FastAPI → Node @distube/ytdl-core v5 sidecar`. The extractor is unofficial and the source may rate-limit or reject requests. The quality selector chooses from the available formats; it does not guarantee lossless audio.

## License

See [LICENSE](LICENSE).
