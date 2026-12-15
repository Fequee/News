// GIPHY search helper. Returns [{ preview, url, title }].
(function () {
  const cfg = window.APP_CONFIG || {};
  const enabled = Boolean(cfg.GIPHY_API_KEY);
  const cache = new Map();

  async function search(query, limit = 24) {
    if (!enabled) return [];
    const q = (query || "").trim();
    const key = `${q}|${limit}`;
    if (cache.has(key)) return cache.get(key);
    const params = new URLSearchParams({
      api_key: cfg.GIPHY_API_KEY,
      limit: String(limit),
      rating: cfg.GIPHY_RATING || "pg-13",
    });
    let endpoint = "trending";
    if (q) {
      endpoint = "search";
      params.set("q", q);
    }
    const res = await fetch(`https://api.giphy.com/v1/gifs/${endpoint}?${params}`);
    if (!res.ok) throw new Error("GIPHY " + res.status);
    const { data } = await res.json();
    const out = data
      .map((g) => ({
        title: g.title,
        preview: g.images?.fixed_width_small?.url || g.images?.fixed_width?.url,
        url: g.images?.fixed_width?.url || g.images?.downsized?.url,
      }))
      .filter((g) => g.url && g.preview)
      // keep only giphy media URLs (the database also enforces this)
      .map((g) => ({ ...g, url: g.url.split("?")[0], preview: g.preview.split("?")[0] }));
    cache.set(key, out);
    return out;
  }

  async function first(query) {
    const results = await search(query, 5);
    return results.length ? results[Math.floor(Math.random() * results.length)] : null;
  }

  window.Gifs = { enabled, search, first };
})();
