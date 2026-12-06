# Stream Local

[Open Stream Local](https://streamlocal.github.io/) · [ChatGPT-hosted version](https://stream-local.akuszewski28.chatgpt.site)

A browser interface for discovering movies, TV shows, and live sports. This GitHub Pages version uses the same application files and Supabase project as the ChatGPT-hosted version.

## Features

- Dark and Light modes with Classic, Glassy · Mac, Redesign, and Editorial styles. Saved Chill preferences migrate to Dark.
- Search suggestions with arrow-key, Enter, and Escape controls; recent searches, genre shortcuts, and Cmd/Ctrl+K focus.
- Movie/show type and year labels, relevant title matching, and explicit load-more results.
- Username accounts with separate sign-in and create-account forms, password visibility, confirmation, validation, and sync feedback. Existing accounts remain compatible.
- Favorites, continue watching, configurable movie/TV/sports sources, and profile import/export.
- Continue Watching shows saved progress and opens the last watched episode. CineSrc resumes at the saved timestamp for that movie or episode.
- Source fallback with playback monitoring where providers expose compatible events. Loading an iframe alone does not prove playback, and automatic attempts stop after one pass.

## Files and local preview

`index.html` is the GitHub Pages entry point. `StreamLocal.html` is a matching alternate entry point. Both depend on `appearance.css`, `ui.js`, `account.js`, and `playback.js` in the same directory.

Serve the repository with a static HTTP server, for example:

```sh
python3 -m http.server 4173
```

Run all regression checks with Node.js:

```sh
node --test tests/*.test.cjs
```

The 37 checks cover account validation and session and error behavior, search ordering and pagination, profile migration, source catalogs, playback monitoring, and resume behavior. The suite uses mocks for the account service and player events. Real-account login and third-party playback require live checks.

## Accounts and browser data

Account sync uses the existing Supabase project and `user_data` structure. No database migration is required for this update. GitHub Pages and the ChatGPT-hosted site have separate browser storage; sign in to the same account to retrieve synced lists and preferences on either site. Profile exports can transfer local data and may contain your TMDB key; keep exports private.

## Playback maintenance

Edit the managed catalog in `playback.js`, increase its `revision`, assign that revision to genuinely new entries' `added` value, and update the script version in both HTML entry points. Stable source IDs preserve custom sources, ordering, and intentional removals when lists migrate.

Provider availability, video quality, and language tracks vary by title. For players that do not expose compatible playback events, use manual source switching and the embedded player's own playback controls.

## Disclaimer

Stream Local does not host or upload media. It displays metadata and third-party players. Content availability and the operation of third-party sites are outside this project's control; legal issues should be directed to the relevant hosting provider.
