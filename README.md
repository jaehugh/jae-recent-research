# Recent Research

A public-source research dashboard for activity from the last 30 days.

## Sources

- Hacker News
- GitHub repositories
- Google News RSS
- Reddit RSS
- Bluesky public search

The interface also creates direct searches for YouTube and X where automated
retrieval is unavailable in this deployment.

## Upstream

The research workflow is adapted from
[mvanhorn/last30days-skill](https://github.com/mvanhorn/last30days-skill),
licensed MIT. This edge implementation is intentionally narrower than the
upstream Python agent and does not claim to provide its authenticated sources,
transcript extraction, or AI synthesis.

## Commands

```powershell
npm install
npm test
npm run check
npm run build
npx wrangler deploy --dry-run
```

Production domain: `research.johnhughesai.com`
