# Stream Local

[Open Stream Local](https://streamlocal.github.io/) · [ChatGPT-hosted version](https://stream-local.akuszewski28.chatgpt.site)

A browser interface for discovering movies, TV shows, and live sports. This GitHub Pages version uses its own dedicated Supabase backend (`pgpmhrziivpojomnzkav`) for username accounts and cloud sync.

![Stream Local Home Page](docs/screenshots/home.png)

## Install on iPhone

1. Open [Stream Local](https://streamlocal.github.io/) **in Safari**, not the GitHub file preview. If you have lists saved only in Safari, first sign in and sync under **Settings**, or use **Data Management → Export Data** to keep a copy.
2. Tap **Share** (under **More** on some layouts) → **Add to Home Screen**. Turn on **Open as Web App** if it appears, and tap **Add**.
3. Launch **Stream Local** from its Home Screen icon. It opens in its own window, without a Safari address bar. If you do not see your saved items, sign in to the same Stream Local account or import your exported profile.

This is the live GitHub Pages web app. No App Store account, signing, configuration profile, or IPA download is required. Browsing and streaming need an internet connection.

## Features

- Dark and Light modes with Classic, Glassy · Mac, Redesign, and Editorial styles. Saved Chill preferences migrate to Dark.
- Search suggestions with arrow-key, Enter, and Escape controls; recent searches, genre shortcuts, and Cmd/Ctrl+K focus.
- Movie/show type and year labels, relevant title matching, and explicit load-more results.
- Username accounts with separate sign-in and create-account forms, password visibility, confirmation, validation, and sync feedback. Existing accounts remain compatible.
- My List filters titles by Want to Watch, Watching, and Finished. Supported playback events update saved titles automatically, with a manual override on each title.
- Favorites, continue watching, configurable movie and TV sources, and profile import/export.
- Continue Watching shows saved progress and opens the last watched episode. CineSrc resumes at the saved timestamp for that movie or episode.
- Source fallback with playback monitoring where providers expose compatible events. Loading an iframe alone does not prove playback, and automatic attempts stop after one pass.

## Files and local preview

`index.html` is the GitHub Pages entry point. `StreamLocal.html` is a matching alternate entry point. Both use `appearance.css`, `ui.js`, `account.js`, `playback.js`, `sports.js`, and `sports-teams.json` in the same directory.

Serve the repository with a static HTTP server, for example:

```sh
python3 -m http.server 4173
```

Run all regression checks with Node.js:

```sh
node --test tests/*.test.cjs
```

The checks cover account behavior, search, profile migration, playback, My List status, sports favorites, and broadcast links. The suite uses mocks for the account service and player events. Real-account login and third-party playback require live checks.

## Accounts and browser data

Account sync uses the dedicated `streamlocal` Supabase project (`public.user_data` with per-user RLS and the `account-signup` Edge Function for instant username accounts). Everything stored in `localStorage` on your device (My List, Continue Watching, custom sources, sports favorites, playback settings, theme, style, avatar, and recent searches) is preserved and automatically synced when you create a new account or merged when signing into an existing account on another device. Profile exports can also transfer local data and may contain your TMDB key; keep exports private.

## Playback maintenance

Edit the managed catalog in `playback.js`, increase its `revision`, assign that revision to genuinely new entries' `added` value, and update the script version in both HTML entry points. Stable source IDs preserve custom sources, ordering, and intentional removals when lists migrate.

Provider availability, video quality, and language tracks vary by title. For players that do not expose compatible playback events, use manual source switching and the embedded player's own playback controls.


## Sports schedules and viewing links

My Teams pins live and upcoming games for teams you follow, with local start times and broadcaster listings. Where to Watch groups official U.S. viewing options, including some free channels and subscription services. Links open the provider or league guide in a separate tab. Game availability depends on the broadcaster and your location.

Sports uses ESPN scoreboards and team schedules. The bundled `sports-teams.json` is an ESPN team directory snapshot used by the team picker. Refresh team IDs when league membership changes. `sports.js` defines the feed paths, viewing links, and broadcaster mappings.

Custom sports players in Settings receive the ESPN event ID in the `{game_id}` template.

## Disclaimer

Stream Local does not host or upload media. It displays metadata and third-party players. Content availability and the operation of third-party sites are outside this project's control; legal issues should be directed to the relevant hosting provider.
