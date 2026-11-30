# REX YTDL sidecar

## Player solver compatibility patch

The `postinstall` hook runs `patch-solver.mjs` after npm installs dependencies. The script changes the solver's player bundle URL from the standard `player_ias` bundle to YouTube's TV player bundle, which fixes the current player-solver incompatibility.

The patch is idempotent. It checks whether the patch is already present and refuses to modify the file if the installed upstream source does not match the expected text. If a future package update changes that source, inspect the new solver before updating this patch.

## YouTube cookies

Cookies must remain outside Git. The service reads the cookie export from `/home/ubuntu/rexmusic1/secrets/cookies.txt` by default. Set `REX_YTDL_COOKIES_FILE` to use another path. The cookie file is optional at startup, but YouTube extraction may fail without a valid export.

Never commit exported browser cookies, `.env` files, or authentication tokens.

## Oracle update procedure

From the repository root:

```bash
git pull --ff-only
cd backend/ytdl-service
npm ci
cd ../..
sudo systemctl restart rex-backend
sudo systemctl is-active rex-backend
```

`npm ci` runs the guarded solver patch automatically. Keep the production cookie file in its external secrets directory; Git updates should not overwrite it.
