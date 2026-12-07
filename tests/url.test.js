import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { closeDb, initDb } from "../models/Url.js";
import { createApp } from "../server.js";

let server;
let baseUrl;
let tempDir;

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "codealpha-url-test-"));
  const dbPath = path.join(tempDir, "test.db");
  initDb(dbPath);

  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("GET /health reports connected SQLite database and security headers", async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-powered-by"), null);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  const body = await res.json();
  assert.equal(body.status, "ok");
  assert.equal(body.database, "connected");
});

test("GET / and /styles.css serve the frontend HTML and CSS", async () => {
  const htmlRes = await fetch(`${baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  assert.match(htmlRes.headers.get("content-type") || "", /text\/html/);

  const cssRes = await fetch(`${baseUrl}/styles.css`);
  assert.equal(cssRes.status, 200);
  assert.match(cssRes.headers.get("content-type") || "", /text\/css/);
});

test("POST /api/shorten validates bad URLs, reserved aliases, and malformed JSON", async () => {
  const badUrl = await fetch(`${baseUrl}/api/shorten`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ originalUrl: "ftp://example.com" }),
  });
  assert.equal(badUrl.status, 400);

  const reserved = await fetch(`${baseUrl}/api/shorten`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      originalUrl: "https://example.com",
      customAlias: "health",
    }),
  });
  assert.equal(reserved.status, 400);

  const badJson = await fetch(`${baseUrl}/api/shorten`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid-json",
  });
  assert.equal(badJson.status, 400);
});

test("Full URL lifecycle: shorten, reuse, custom alias conflict, redirect, analytics, delete", async () => {
  const target = "https://github.com/CodeAlpha";

  // 1. Create auto short URL
  const createRes = await fetch(`${baseUrl}/api/shorten`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ originalUrl: target }),
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.originalUrl, target);
  assert.equal(created.isCustom, false);
  assert.equal(created.reused, false);
  assert.equal(created.clicks, 0);
  assert.ok(created.shortCode.length >= 3);

  // 2. Duplicate auto submission reuses existing short code
  const reuseRes = await fetch(`${baseUrl}/api/shorten`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ originalUrl: target }),
  });
  assert.equal(reuseRes.status, 200);
  const reused = await reuseRes.json();
  assert.equal(reused.shortCode, created.shortCode);
  assert.equal(reused.reused, true);

  // 3. Create custom alias
  const aliasRes = await fetch(`${baseUrl}/api/shorten`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      originalUrl: "https://developer.mozilla.org/en-US/",
      customAlias: "mdn-docs",
    }),
  });
  assert.equal(aliasRes.status, 201);
  const aliased = await aliasRes.json();
  assert.equal(aliased.shortCode, "mdn-docs");
  assert.equal(aliased.isCustom, true);

  // 4. Duplicate custom alias returns 409 Conflict
  const conflictRes = await fetch(`${baseUrl}/api/shorten`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      originalUrl: "https://nodejs.org/",
      customAlias: "mdn-docs",
    }),
  });
  assert.equal(conflictRes.status, 409);

  // 5. Redirect increments clicks and sets Location header
  const redirectRes = await fetch(`${baseUrl}/${created.shortCode}`, {
    redirect: "manual",
  });
  assert.equal(redirectRes.status, 302);
  assert.equal(redirectRes.headers.get("location"), target);

  // 6. Single-link stats reflect incremented click and lastAccessedAt
  const statsRes = await fetch(`${baseUrl}/api/urls/${created.shortCode}`);
  assert.equal(statsRes.status, 200);
  const stats = await statsRes.json();
  assert.equal(stats.clicks, 1);
  assert.ok(stats.lastAccessedAt);

  // 7. Summary and list endpoints reflect current records
  const listRes = await fetch(`${baseUrl}/api/urls`);
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.summary.totalLinks, 2);
  assert.equal(listBody.summary.totalClicks, 1);
  assert.equal(listBody.summary.customLinks, 1);

  // 8. Delete custom alias and verify 404 JSON + HTML responses
  const delRes = await fetch(`${baseUrl}/api/urls/mdn-docs`, {
    method: "DELETE",
  });
  assert.equal(delRes.status, 200);

  const missingJson = await fetch(`${baseUrl}/mdn-docs`);
  assert.equal(missingJson.status, 404);

  const missingHtml = await fetch(`${baseUrl}/mdn-docs`, {
    headers: { Accept: "text/html" },
  });
  assert.equal(missingHtml.status, 404);
  assert.match(missingHtml.headers.get("content-type") || "", /text\/html/);
});
