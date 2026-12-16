// Comment storage. Uses Supabase's REST API when configured, otherwise localStorage.
(function () {
  const cfg = window.APP_CONFIG || {};
  const remote = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const base = remote ? cfg.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1" : "";
  const headers = remote
    ? {
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      }
    : {};

  const LOCAL_KEY = "gundem.comments.v1";
  const VOTES_KEY = "gundem.votes.v1";

  const readLocal = () => JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");
  const writeLocal = (rows) => localStorage.setItem(LOCAL_KEY, JSON.stringify(rows));
  const myVotes = () => JSON.parse(localStorage.getItem(VOTES_KEY) || "{}");

  async function request(path, options = {}) {
    const res = await fetch(base + path, { ...options, headers: { ...headers, ...(options.headers || {}) } });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.status === 204 ? null : res.json();
  }

  async function list(storyId) {
    if (!remote) return readLocal().filter((c) => c.story_id === storyId);
    return request(
      `/comments?story_id=eq.${encodeURIComponent(storyId)}&order=created_at.asc&limit=500`
    );
  }

  async function counts(storyIds) {
    if (!storyIds.length) return {};
    let rows;
    if (!remote) {
      rows = readLocal();
    } else {
      const ids = storyIds.map((id) => `"${id}"`).join(",");
      rows = await request(`/comments?select=story_id&story_id=in.(${encodeURIComponent(ids)})&limit=5000`);
    }
    const out = {};
    for (const r of rows) out[r.story_id] = (out[r.story_id] || 0) + 1;
    return out;
  }

  async function add(comment) {
    const row = {
      story_id: comment.story_id,
      parent_id: comment.parent_id || null,
      nickname: comment.nickname,
      avatar: comment.avatar,
      body: comment.body,
      gif_url: comment.gif_url || null,
      flair: comment.flair || null,
    };
    if (!remote) {
      const saved = { ...row, id: crypto.randomUUID(), score: 0, created_at: new Date().toISOString() };
      writeLocal([...readLocal(), saved]);
      return saved;
    }
    const [saved] = await request("/comments", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(row),
    });
    return saved;
  }

  // delta: +1 or -1. One vote per comment per device (tap again to undo).
  async function vote(commentId, delta) {
    const votes = myVotes();
    const previous = votes[commentId] || 0;
    const next = previous === delta ? 0 : delta;
    const change = next - previous; // can be -2..2
    votes[commentId] = next;
    localStorage.setItem(VOTES_KEY, JSON.stringify(votes));

    if (!remote) {
      const rows = readLocal();
      const row = rows.find((r) => r.id === commentId);
      if (row) row.score += change;
      writeLocal(rows);
      return { score: row ? row.score : 0, myVote: next };
    }
    let score = null;
    for (const step of change > 0 ? Array(change).fill(1) : Array(-change).fill(-1)) {
      score = await request("/rpc/vote_comment", {
        method: "POST",
        body: JSON.stringify({ comment_id: commentId, delta: step }),
      });
    }
    return { score, myVote: next };
  }

  window.Comments = { remote, list, counts, add, vote, myVotes };
})();
