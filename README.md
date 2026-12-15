# Gündem: daily news, argued 🗞️💬

A plain HTML/CSS/JS **website** (works in any browser, desktop or phone; no build step) that:

- collects **global politics**, **Turkey** and **weird & interesting** news from several RSS sources,
- uses Claude to group headlines into events and **summarise each one in 2–4 sentences** (English + Turkish),
- adds humour: a witty **hot take** per story, a 🌶️ **spice level**, a daily **chaos meter**, reaction **GIFs**, emoji stickers, flairs and confetti,
- gives each story a **forum-style comment section** (replies, up/down votes, Hot/New sorting, GIF comments),
- **refreshes every day at 03:00 GMT (UTC+0)** through a scheduled GitHub Action.

```
scripts/fetch_news.py      daily job: RSS -> Claude -> web/data/news.json (+ archive)
scripts/feeds.json         RSS sources per section (edit freely)
.github/workflows/         cron "0 3 * * *" -> fetch, commit data, deploy to GitHub Pages
web/                       the app (plain HTML/CSS/JS, no build step)
supabase/schema.sql        database for the shared comment forum
```

## 1. Run it locally

```bash
cd web && python3 -m http.server 8000
```

Open http://localhost:8000. It starts with sample content and "local mode" comments (saved in your browser only).

To build real news locally:

```bash
pip install -r scripts/requirements.txt
```

```bash
export ANTHROPIC_API_KEY=sk-ant-...   # optional: without it you get raw headlines instead of AI summaries
python scripts/fetch_news.py
```

## 2. Turn on the daily 03:00 GMT refresh

1. Push this repo to GitHub and merge to `main`.
2. **Settings → Pages → Source: GitHub Actions.**
3. **Settings → Secrets and variables → Actions → New secret:** `ANTHROPIC_API_KEY` (from https://platform.claude.com).
4. **Actions → Daily news refresh → Run workflow** once to get the first real edition.

From then on the workflow runs at 03:00 UTC every day. GitHub may start scheduled jobs a few minutes late at busy times; the app checks for new data 10 minutes after 03:00 and shows a countdown to the next edition. Past days stay browsable (last 60) from the date picker.

The summariser uses `claude-opus-5-5` with server-side refusal fallbacks enabled, and only publishes stories it can link back to a real source article. Set a `NEWS_MODEL` env var in the workflow to use another model.

## 3. Turn on the shared comment forum (Supabase, free tier)

1. Create a project at https://supabase.com.
2. **SQL Editor →** paste `supabase/schema.sql` → Run.
3. **Project Settings → API:** copy the Project URL and the `anon` public key into `web/js/config.js`.

Without this, comments only live on each person's device.

## 4. Turn on GIFs (GIPHY)

Create an app at https://developers.giphy.com, copy its API key into `GIPHY_API_KEY` in `web/js/config.js`. That enables the GIF picker in comments and a "mood GIF" on every story. Emoji stickers work without it.

> Keys in `config.js` are public by design (they run in the browser). Only use the Supabase **anon** key and a GIPHY key there, never the Anthropic key.

## 5. Later: make it an iOS / Android app

For now this is a website. On phones it can already be added to the home screen: open the site on a phone → Share → *Add to Home Screen* (iOS) or *Install app* (Android).

For App Store / Play Store builds, wrap `web/` with [Capacitor](https://capacitorjs.com):

```bash
npm init -y && npm i @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
```

```bash
npx cap init Gundem com.example.gundem --web-dir web
```

```bash
npx cap add ios && npx cap add android
```

Set `server.url` in `capacitor.config.json` to your GitHub Pages URL so the app always loads the latest daily edition, then open the projects with `npx cap open ios` (needs a Mac with Xcode) or `npx cap open android`.

## Known limits / next steps

- Comments are anonymous with no login or moderation tools yet; add Supabase Auth plus a report button before going public.
- Votes are limited to one per device by the app, not by the server.
- Push notifications for the morning edition would need Capacitor's push plugin.
