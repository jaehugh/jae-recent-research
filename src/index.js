const VERSION = "0.1.0";
const UPSTREAM = "https://github.com/mvanhorn/last30days-skill";
const REPOSITORY = "https://github.com/jaehugh/jae-recent-research";
const USER_AGENT = "JaeRecentResearch/0.1 (+https://research.johnhughesai.com)";

const SECURITY_HEADERS = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY"
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      ...SECURITY_HEADERS,
      "Cache-Control": status === 200 ? "public, max-age=120" : "no-store",
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

function cleanText(value = "") {
  return String(value).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
  } catch {
    return "";
  }
}

function daysAgo(value, now) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return 30;
  return Math.max(0, (now - date) / 86400000);
}

export function normalizeItems(items, now = new Date()) {
  const seen = new Set();
  return items
    .filter((item) => item.title && safeUrl(item.url))
    .map((item) => {
      const ageDays = daysAgo(item.publishedAt, now);
      const engagement = Number(item.engagement) || 0;
      return {
        ...item,
        title: cleanText(item.title).slice(0, 220),
        snippet: cleanText(item.snippet).slice(0, 420),
        url: safeUrl(item.url),
        ageDays: Math.round(ageDays * 10) / 10,
        score: Math.round((Math.max(0, 30 - ageDays) * 2 + Math.log10(engagement + 1) * 18) * 10) / 10
      };
    })
    .filter((item) => {
      const key = `${item.source}:${item.url}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return item.ageDays <= 31;
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 40);
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml, text/xml" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  return text.slice(0, 1000000);
}

function rssItems(xml, source) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 12).map((match) => {
    const block = match[1];
    const get = (tag) => {
      const value = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"))?.[1] || "";
      return value.replace(/^<!\[CDATA\[|\]\]>$/g, "");
    };
    return {
      source,
      title: get("title"),
      url: get("link"),
      publishedAt: get("pubDate") || get("dc:date"),
      snippet: get("description"),
      engagement: 0
    };
  });
}

async function searchHackerNews(query, cutoffSeconds) {
  const data = await fetchJson(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&numericFilters=created_at_i>${cutoffSeconds}&hitsPerPage=12`);
  return (data.hits || []).map((item) => ({
    source: "Hacker News",
    title: item.title,
    url: item.url || `https://news.ycombinator.com/item?id=${item.objectID}`,
    publishedAt: item.created_at,
    snippet: item.story_text,
    engagement: (item.points || 0) + (item.num_comments || 0),
    metrics: { points: item.points || 0, comments: item.num_comments || 0 }
  }));
}

async function searchGitHub(query, since) {
  const data = await fetchJson(`https://api.github.com/search/repositories?q=${encodeURIComponent(`${query} pushed:>=${since}`)}&sort=updated&order=desc&per_page=12`);
  return (data.items || []).map((item) => ({
    source: "GitHub",
    title: item.full_name,
    url: item.html_url,
    publishedAt: item.pushed_at,
    snippet: item.description,
    engagement: (item.stargazers_count || 0) + (item.forks_count || 0),
    metrics: { stars: item.stargazers_count || 0, forks: item.forks_count || 0 }
  }));
}

async function searchGoogleNews(query) {
  const xml = await fetchText(`https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:30d`)}&hl=en-US&gl=US&ceid=US:en`);
  return rssItems(xml, "Google News");
}

async function searchReddit(query) {
  const xml = await fetchText(`https://www.reddit.com/search.rss?q=${encodeURIComponent(query)}&sort=new&t=month`);
  return rssItems(xml, "Reddit");
}

async function searchBluesky(query) {
  const data = await fetchJson(`https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(query)}&limit=12&sort=top`);
  return (data.posts || []).map((item) => ({
    source: "Bluesky",
    title: `@${item.author?.handle || "unknown"}`,
    url: `https://bsky.app/profile/${item.author?.handle}/post/${item.uri?.split("/").pop()}`,
    publishedAt: item.record?.createdAt,
    snippet: item.record?.text,
    engagement: (item.likeCount || 0) + (item.repostCount || 0) + (item.replyCount || 0),
    metrics: { likes: item.likeCount || 0, reposts: item.repostCount || 0, replies: item.replyCount || 0 }
  }));
}

export async function research(query, now = new Date()) {
  const cutoff = new Date(now.valueOf() - 30 * 86400000);
  const since = cutoff.toISOString().slice(0, 10);
  const cutoffSeconds = Math.floor(cutoff.valueOf() / 1000);
  const tasks = [
    ["Hacker News", searchHackerNews(query, cutoffSeconds)],
    ["GitHub", searchGitHub(query, since)],
    ["Google News", searchGoogleNews(query)],
    ["Reddit", searchReddit(query)],
    ["Bluesky", searchBluesky(query)]
  ];
  const settled = await Promise.allSettled(tasks.map(([, promise]) => promise));
  const items = [];
  const sources = tasks.map(([name], index) => {
    const result = settled[index];
    if (result.status === "fulfilled") {
      items.push(...result.value);
      return { name, status: "ok", count: result.value.length };
    }
    return { name, status: "unavailable", count: 0 };
  });
  const normalized = normalizeItems(items, now);
  return {
    query,
    window: { days: 30, from: since, to: now.toISOString().slice(0, 10) },
    summary: {
      evidenceCount: normalized.length,
      activeSources: sources.filter((source) => source.status === "ok").length,
      topSources: Object.entries(normalized.reduce((counts, item) => ({ ...counts, [item.source]: (counts[item.source] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))
    },
    sources,
    items: normalized,
    launchLinks: {
      youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      x: `https://x.com/search?q=${encodeURIComponent(query)}&src=typed_query&f=live`
    },
    boundary: "Public-source evidence only. This deployment does not use authenticated social accounts, browser cookies, private data, or AI synthesis.",
    upstream: UPSTREAM
  };
}

export async function routeRequest(request) {
  const url = new URL(request.url);
  if (!["GET", "HEAD"].includes(request.method)) return jsonResponse({ error: "method_not_allowed" }, 405);
  if (url.pathname === "/health") return jsonResponse({ status: "ok", service: "jae-recent-research", version: VERSION });
  if (url.pathname === "/api/capabilities") {
    return jsonResponse({
      service: "jae-recent-research",
      version: VERSION,
      window_days: 30,
      sources: { active: ["hackernews", "github", "google_news", "reddit_rss", "bluesky"], launch_only: ["youtube", "x"] },
      privacy: { accounts: false, cookies: false, persistence: false },
      limits: { query_characters: 120, results: 40 },
      upstream: UPSTREAM
    });
  }
  if (url.pathname === "/api/research") {
    const query = cleanText(url.searchParams.get("q")).slice(0, 120);
    if (query.length < 3) return jsonResponse({ error: "query_too_short" }, 400);
    try {
      return jsonResponse(await research(query));
    } catch (error) {
      console.error(JSON.stringify({ event: "research_failed", message: error.message }));
      return jsonResponse({ error: "research_failed" }, 502);
    }
  }
  if (!["/", "/index.html"].includes(url.pathname)) return jsonResponse({ error: "not_found" }, 404);
  return new Response(request.method === "HEAD" ? null : HTML, {
    headers: { ...SECURITY_HEADERS, "Cache-Control": "public, max-age=300", "Content-Type": "text/html; charset=utf-8" }
  });
}

export default { fetch: routeRequest };

const HTML = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Research current public discussion and repository activity from the last 30 days."><title>Recent Research | Jae Hugh AI Lab</title>
<style>
:root{--night:#081111;--ink:#edf8f2;--muted:#91a69d;--line:#263a33;--mint:#77f2b1;--orange:#ff8c52;--panel:#101c19}*{box-sizing:border-box}body{margin:0;background:var(--night);color:var(--ink);font:16px/1.5 Arial,sans-serif}a{color:inherit}.shell{width:min(1180px,calc(100% - 32px));margin:auto}header{display:flex;justify-content:space-between;align-items:center;padding:22px 0;border-bottom:1px solid var(--line)}.brand{text-decoration:none;font-weight:800;letter-spacing:.04em;font-size:13px}.brand small{display:block;color:var(--muted);font-weight:400;margin-top:4px}nav{display:flex;gap:18px;color:var(--muted);font-size:13px}nav a{text-decoration:none}main{padding:64px 0}.hero{display:grid;grid-template-columns:1.15fr .85fr;gap:50px;align-items:end}h1{font:700 clamp(3.8rem,8vw,7.6rem)/.85 Georgia,serif;letter-spacing:-.07em;margin:0}.lead{font-size:1.15rem;color:var(--muted);max-width:40ch}.badge{display:inline-block;color:var(--mint);border:1px solid var(--line);padding:7px 11px;border-radius:999px;font-size:12px;font-weight:700}.search{display:flex;gap:10px;margin:42px 0 28px;padding-bottom:34px;border-bottom:1px solid var(--line)}input{flex:1;background:var(--panel);border:1px solid var(--line);color:var(--ink);padding:16px 18px;font:inherit;outline:none}input:focus{border-color:var(--mint)}button{border:0;background:var(--mint);color:#06100c;padding:0 24px;font-weight:900;cursor:pointer}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--line);margin-bottom:28px}.stat{background:var(--night);padding:22px}.stat b{display:block;font:700 2rem Georgia,serif}.stat span{color:var(--muted);font-size:12px}.source-line{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:24px}.source{padding:6px 9px;border:1px solid var(--line);font-size:11px}.source.down{color:#d29e89}.results{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}.card{display:flex;flex-direction:column;min-height:210px;padding:20px;border:1px solid var(--line);background:var(--panel);text-decoration:none}.card:hover{border-color:var(--mint);transform:translateY(-2px)}.meta{display:flex;justify-content:space-between;gap:12px;color:var(--mint);font-size:11px;text-transform:uppercase;letter-spacing:.08em}.card h2{font:700 1.3rem/1.15 Georgia,serif;margin:28px 0 10px}.card p{margin:0;color:var(--muted);font-size:.9rem}.score{margin-top:auto;padding-top:18px;color:var(--orange);font-size:12px}.empty{padding:50px 0;color:var(--muted)}.launch{display:flex;gap:10px;margin-top:28px}.launch a{border:1px solid var(--line);padding:10px 13px;text-decoration:none;font-size:12px}.boundary{margin-top:28px;padding:18px;border-left:3px solid var(--orange);color:var(--muted);background:var(--panel);font-size:13px}footer{display:flex;justify-content:space-between;gap:20px;padding:28px 0 40px;border-top:1px solid var(--line);color:var(--muted);font-size:12px;flex-wrap:wrap}@media(max-width:760px){.hero{grid-template-columns:1fr}.search{flex-direction:column}button{padding:15px}.summary,.results{grid-template-columns:1fr}nav{display:none}}
</style></head><body><div class="shell"><header><a class="brand" href="https://johnhughesai.com">JAE HUGH AI LAB<small>Recent Research</small></a><nav><a href="/api/capabilities">Capabilities</a><a href="${UPSTREAM}">Upstream</a><a href="${REPOSITORY}">GitHub</a></nav></header><main><section class="hero"><h1>Know what changed.</h1><div><span class="badge">30-day public signal</span><p class="lead">Search current technical discussion, repository activity, reporting, and public social posts in one evidence-ranked view.</p></div></section><form class="search" id="form"><input id="query" minlength="3" maxlength="120" required placeholder="AI agents for local business"><button>Research topic</button></form><div id="out"><p class="empty">Enter a topic to search the last 30 days.</p></div></main><footer><span>Workflow adapted from <a href="${UPSTREAM}">last30days</a> under MIT.</span><span>Public sources only. No accounts, cookies, or stored searches.</span></footer></div>
<script>
const form=document.querySelector("#form"),query=document.querySelector("#query"),out=document.querySelector("#out");
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const metrics=item=>item.metrics?Object.entries(item.metrics).filter(([,value])=>value).map(([key,value])=>value.toLocaleString()+" "+key).join(" · "):"";
form.onsubmit=async event=>{event.preventDefault();out.innerHTML='<p class="empty">Searching public sources...</p>';try{const response=await fetch("/api/research?q="+encodeURIComponent(query.value));const data=await response.json();if(!response.ok)throw new Error(data.error);const sourceHtml=data.sources.map(source=>'<span class="source '+(source.status==="ok"?"":"down")+'">'+escapeHtml(source.name)+' · '+source.count+'</span>').join("");const cards=data.items.map(item=>'<a class="card" href="'+escapeHtml(item.url)+'" target="_blank" rel="noopener"><div class="meta"><span>'+escapeHtml(item.source)+'</span><span>'+item.ageDays+'d ago</span></div><h2>'+escapeHtml(item.title)+'</h2><p>'+escapeHtml(item.snippet||"Open source for details.")+'</p><div class="score">Signal '+item.score+(metrics(item)?" · "+escapeHtml(metrics(item)):"")+'</div></a>').join("");out.innerHTML='<div class="summary"><div class="stat"><b>'+data.summary.evidenceCount+'</b><span>ranked evidence items</span></div><div class="stat"><b>'+data.summary.activeSources+'</b><span>active sources</span></div><div class="stat"><b>'+data.window.days+'</b><span>day window</span></div></div><div class="source-line">'+sourceHtml+'</div><div class="results">'+(cards||'<p class="empty">No recent evidence found. Try a broader query.</p>')+'</div><div class="launch"><a href="'+data.launchLinks.youtube+'" target="_blank" rel="noopener">Continue on YouTube</a><a href="'+data.launchLinks.x+'" target="_blank" rel="noopener">Continue on X</a></div><div class="boundary">'+escapeHtml(data.boundary)+'</div>'}catch(error){out.innerHTML='<p class="empty">Research could not complete. Try again with a broader topic.</p>'}};
</script></body></html>`;
