import test from "node:test";
import assert from "node:assert/strict";
import { normalizeItems, routeRequest } from "../src/index.js";

test("normalizes and ranks recent evidence", () => {
  const items = normalizeItems([
    { title: "Older", url: "https://a.example", source: "GitHub", publishedAt: "2026-06-01", engagement: 2 },
    { title: "Newer", url: "https://b.example", source: "HN", publishedAt: "2026-06-14", engagement: 100 }
  ], new Date("2026-06-14T12:00:00Z"));
  assert.equal(items[0].title, "Newer");
  assert.ok(items[0].score > items[1].score);
});

test("health and capabilities routes are available", async () => {
  const health = await routeRequest(new Request("https://example.com/health"));
  assert.equal((await health.json()).service, "jae-recent-research");
  const capabilities = await routeRequest(new Request("https://example.com/api/capabilities"));
  assert.ok((await capabilities.json()).sources.active.includes("hackernews"));
});

test("research endpoint validates queries", async () => {
  const response = await routeRequest(new Request("https://example.com/api/research?q=a"));
  assert.equal(response.status, 400);
});

test("unsupported methods are rejected", async () => {
  const response = await routeRequest(new Request("https://example.com/api/research?q=agents", { method: "POST" }));
  assert.equal(response.status, 405);
});
