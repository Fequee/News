#!/usr/bin/env python3
"""Daily news builder.

Pulls RSS feeds (world politics, Turkey, interesting/odd news), asks Claude to
group them into events and write short bilingual (EN/TR) summaries plus a
humorous "hot take", then writes web/data/news.json (and a dated archive copy).

Run by .github/workflows/daily-news.yml every day at 03:00 UTC.
Without ANTHROPIC_API_KEY it still works, using a plain extractive fallback.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import html
import json
import os
import re
import sys
import time
from pathlib import Path

import feedparser

ROOT = Path(__file__).resolve().parent.parent
FEEDS_FILE = Path(os.environ.get("NEWS_FEEDS_FILE", Path(__file__).resolve().parent / "feeds.json"))
DATA_DIR = Path(os.environ.get("NEWS_OUTPUT_DIR", ROOT / "web" / "data"))
ARCHIVE_DIR = DATA_DIR / "archive"

MAX_AGE_HOURS = 36          # only consider items published in the last N hours
MAX_ITEMS_PER_FEED = 12
STORIES_PER_SECTION = {"world": 7, "turkey": 7, "interesting": 5}
MODEL = os.environ.get("NEWS_MODEL", "claude-opus-5-5")

SECTIONS = list(STORIES_PER_SECTION)


# --------------------------------------------------------------------------- #
# Feed collection
# --------------------------------------------------------------------------- #
def clean_text(raw: str, limit: int = 600) -> str:
    text = re.sub(r"<[^>]+>", " ", raw or "")
    text = html.unescape(text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit]


def entry_time(entry) -> dt.datetime | None:
    for key in ("published_parsed", "updated_parsed"):
        value = entry.get(key)
        if value:
            return dt.datetime.fromtimestamp(time.mktime(value), tz=dt.timezone.utc)
    return None


def collect(now: dt.datetime) -> list[dict]:
    feeds = json.loads(FEEDS_FILE.read_text())
    cutoff = now - dt.timedelta(hours=MAX_AGE_HOURS)
    items: list[dict] = []
    seen_titles: set[str] = set()

    for section, urls in feeds.items():
        for url in urls:
            try:
                parsed = feedparser.parse(url, agent="DailyNewsDigest/1.0 (+rss reader)")
            except Exception as exc:  # network / parse problems shouldn't kill the run
                print(f"[warn] {url}: {exc}", file=sys.stderr)
                continue
            source = clean_text(parsed.feed.get("title", url), 80)
            count = 0
            for entry in parsed.entries:
                if count >= MAX_ITEMS_PER_FEED:
                    break
                title = clean_text(entry.get("title", ""), 200)
                link = entry.get("link", "")
                if not title or not link:
                    continue
                published = entry_time(entry)
                if published and published < cutoff:
                    continue
                key = re.sub(r"\W+", "", title.lower())[:80]
                if key in seen_titles:
                    continue
                seen_titles.add(key)
                items.append({
                    "section": section,
                    "title": title,
                    "summary": clean_text(entry.get("summary", "") or entry.get("description", "")),
                    "link": link,
                    "source": source,
                    "published": published.isoformat() if published else None,
                })
                count += 1
            print(f"[info] {section:12s} {count:3d} items  {url}")
    return items


# --------------------------------------------------------------------------- #
# Claude summarisation
# --------------------------------------------------------------------------- #
STORY_SCHEMA = {
    "type": "object",
    "properties": {
        "section": {"type": "string", "enum": SECTIONS},
        "title_en": {"type": "string"},
        "title_tr": {"type": "string"},
        "summary_en": {"type": "string"},
        "summary_tr": {"type": "string"},
        "hot_take_en": {"type": "string"},
        "hot_take_tr": {"type": "string"},
        "spice": {"type": "integer", "enum": [1, 2, 3, 4, 5]},
        "gif_query": {"type": "string"},
        "emoji": {"type": "string"},
        "tags": {"type": "array", "items": {"type": "string"}},
        "source_ids": {"type": "array", "items": {"type": "integer"}},
    },
    "required": [
        "section", "title_en", "title_tr", "summary_en", "summary_tr",
        "hot_take_en", "hot_take_tr", "spice", "gif_query", "emoji", "tags", "source_ids",
    ],
    "additionalProperties": False,
}

DIGEST_SCHEMA = {
    "type": "object",
    "properties": {
        "chaos_score": {"type": "integer", "enum": list(range(1, 11))},
        "chaos_quip_en": {"type": "string"},
        "chaos_quip_tr": {"type": "string"},
        "stories": {"type": "array", "items": STORY_SCHEMA},
    },
    "required": ["chaos_score", "chaos_quip_en", "chaos_quip_tr", "stories"],
    "additionalProperties": False,
}

SYSTEM_PROMPT = """You are the editor of a daily news digest app for young, curious readers in Turkey and abroad.
Readers get the whole picture of an event in a few sentences, then argue about it in a comment forum.

You receive numbered headlines with snippets from several outlets. Your job:
1. Group headlines about the same event into one story. Pick the most significant events per section:
   - "world": global politics, diplomacy, conflicts, elections, economy with political weight.
   - "turkey": news in or about Turkey (politics, economy, society, sports headlines only if huge).
   - "interesting": odd, surprising, science or tech stories people will want to talk about.
   Aim for the requested number of stories per section; fewer is fine if the feeds are thin.
2. For each story write a neutral, factual summary of 2-4 sentences explaining what happened, who is
   involved and why it matters. Use only facts present in the provided items; do not invent numbers,
   quotes or outcomes. Where outlets disagree or the topic is contested, say so briefly and fairly.
3. Write one short, witty "hot take" line (max ~20 words) to kick off discussion. Humour should punch at
   absurdity and power, never at victims, ethnic or religious groups. For tragedies (deaths, disasters,
   violence) make the hot take a sincere, non-joking discussion prompt instead.
4. Provide Turkish versions (natural Turkish, not literal translation) of title, summary and hot take.
5. spice: 1 (calm) to 5 (comment section will be on fire). gif_query: 2-4 English words for a reaction
   GIF that fits the mood (for tragedies use something gentle like "thoughts and prayers candle" or
   "thinking"). emoji: a single emoji. tags: 1-3 short lowercase topic tags.
6. source_ids: the numbers of every input item that the story is based on.
7. chaos_score: how chaotic the day's news is overall (1-10), with a one-line funny quip in EN and TR.
"""


def summarise_with_claude(items: list[dict]) -> dict:
    import anthropic

    client = anthropic.Anthropic()
    lines = []
    for idx, item in enumerate(items):
        lines.append(
            f"[{idx}] ({item['section']}) {item['source']}: {item['title']}\n    {item['summary'][:350]}"
        )
    wanted = ", ".join(f"{k}: {v}" for k, v in STORIES_PER_SECTION.items())
    user_msg = (
        f"Today is {dt.datetime.now(dt.timezone.utc):%A %d %B %Y} (UTC).\n"
        f"Stories wanted per section -> {wanted}.\n\nItems:\n" + "\n".join(lines)
    )

    with client.beta.messages.stream(
        model=MODEL,
        max_tokens=64000,
        system=SYSTEM_PROMPT,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={
            "effort": "medium",
            "format": {"type": "json_schema", "schema": DIGEST_SCHEMA},
        },
        messages=[{"role": "user", "content": user_msg}],
    ) as stream:
        message = stream.get_final_message()

    if message.stop_reason == "refusal":
        raise RuntimeError(f"Claude declined: {message.stop_details}")
    if message.stop_reason == "max_tokens":
        raise RuntimeError("Claude output was cut off (max_tokens)")
    text = next(b.text for b in message.content if b.type == "text")
    print(f"[info] Claude usage: {message.usage.input_tokens} in / {message.usage.output_tokens} out")
    return json.loads(text)


def fallback_digest(items: list[dict]) -> dict:
    """No API key: take the newest items per section and use their RSS snippets."""
    stories = []
    for section, n in STORIES_PER_SECTION.items():
        picked = [i for i, it in enumerate(items) if it["section"] == section][:n]
        for idx in picked:
            it = items[idx]
            summary = it["summary"] or it["title"]
            stories.append({
                "section": section,
                "title_en": it["title"], "title_tr": it["title"],
                "summary_en": summary, "summary_tr": summary,
                "hot_take_en": "Discuss. Politely. Or at least creatively.",
                "hot_take_tr": "Tartışın. Kibarca. Ya da en azından yaratıcı bir şekilde.",
                "spice": 2, "gif_query": "thinking", "emoji": "📰",
                "tags": [section], "source_ids": [idx],
            })
    return {
        "chaos_score": 5,
        "chaos_quip_en": "AI summaries are off today, so you get the raw headlines.",
        "chaos_quip_tr": "Bugün yapay zekâ izinde, ham manşetlerle idare edin.",
        "stories": stories,
    }


# --------------------------------------------------------------------------- #
# Output
# --------------------------------------------------------------------------- #
def story_id(date: str, story: dict) -> str:
    digest = hashlib.sha1(f"{date}:{story['section']}:{story['title_en']}".encode()).hexdigest()[:10]
    return f"{date}-{digest}"


def next_refresh(now: dt.datetime) -> dt.datetime:
    target = now.replace(hour=3, minute=0, second=0, microsecond=0)
    if target <= now:
        target += dt.timedelta(days=1)
    return target


def build(now: dt.datetime) -> dict:
    items = collect(now)
    if not items:
        raise SystemExit("No feed items collected; keeping the previous news.json")

    if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
        try:
            digest = summarise_with_claude(items)
            ai = True
        except Exception as exc:
            print(f"[warn] Claude summarisation failed, using fallback: {exc}", file=sys.stderr)
            digest, ai = fallback_digest(items), False
    else:
        print("[info] No ANTHROPIC_API_KEY set - using extractive fallback")
        digest, ai = fallback_digest(items), False

    date = now.strftime("%Y-%m-%d")
    stories = []
    for story in digest["stories"]:
        sources = []
        for sid in story.pop("source_ids", []):
            if 0 <= sid < len(items):
                it = items[sid]
                if it["link"] not in {s["url"] for s in sources}:
                    sources.append({"name": it["source"], "url": it["link"], "title": it["title"]})
        if not sources:
            continue  # never publish a story we can't trace to a real article
        story["id"] = story_id(date, story)
        story["sources"] = sources
        stories.append(story)

    return {
        "date": date,
        "generated_at": now.isoformat(),
        "next_refresh": next_refresh(now).isoformat(),
        "ai_summaries": ai,
        "chaos": {
            "score": digest["chaos_score"],
            "quip_en": digest["chaos_quip_en"],
            "quip_tr": digest["chaos_quip_tr"],
        },
        "stories": stories,
    }


def main() -> None:
    now = dt.datetime.now(dt.timezone.utc)
    data = build(now)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, ensure_ascii=False, indent=1)
    (DATA_DIR / "news.json").write_text(payload)
    (ARCHIVE_DIR / f"{data['date']}.json").write_text(payload)

    # Keep an index of archived days (newest first, last 60 days)
    days = sorted((p.stem for p in ARCHIVE_DIR.glob("????-??-??.json")), reverse=True)
    for old in days[60:]:
        (ARCHIVE_DIR / f"{old}.json").unlink()
    (ARCHIVE_DIR / "index.json").write_text(json.dumps(days[:60]))
    print(f"[done] {len(data['stories'])} stories written for {data['date']}")


if __name__ == "__main__":
    main()
