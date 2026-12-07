# Shorten

A URL shortening service and link tracker built with **Express 5** and Node's built-in **`node:sqlite`** engine. Created by **Md Taskheer Kamal** for the CodeAlpha Backend Development Internship.

> **Runtime:** Node.js `>= 22.13.0` (tested on `v24.15.0`) · **Storage:** Local SQLite file (`WAL` mode) · **Zero external database setup**

---

## Quick Start

```bash
# 1. Clone the repository and enter the folder
git clone https://github.com/taskheer96/CodeAlpha_URLShortener.git
cd CodeAlpha_URLShortener

# 2. Install packages
npm install

# 3. Create your environment file
cp .env.example .env

# 4. Start in development mode (nodemon) or production mode
npm run dev
# npm start
```

Open `http://localhost:5000` in your browser. On first launch, Shorten automatically creates `url_shortener.db` and migrates the `urls` schema.

### Environment Variables (`.env`)

| Key | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `5000` | Port Express listens on |
| `BASE_URL` | `http://localhost:5000` | Origin used when building returned `shortUrl` links |
| `DB_PATH` | `./url_shortener.db` | File path for the SQLite database |

---

## Architecture

Shorten follows a compact MVC layout with zero native database addons:

| Layer | File | Responsibility |
| :--- | :--- | :--- |
| **Server** | `server.js` | Exports `createApp()`, sets security headers, limits payloads (`16kb`), exposes `/health`, and manages graceful shutdown |
| **Model** | `models/Url.js` | Opens `node:sqlite` (`DatabaseSync`) with `WAL` + `busy_timeout`, creates/migrates `urls`, and runs parameterized queries |
| **Routes** | `routes/urlRoutes.js` | Validates URLs & custom aliases, handles `POST /api/shorten`, CRUD analytics endpoints, and `GET /:shortCode` redirects |
| **UI** | `public/index.html`, `public/styles.css` | Single-page dashboard with live search (`/`), type filters, two-step delete confirmation, and externalized CSS |
| **Tests** | `tests/url.test.js` | End-to-end tests using `node:test` and `node:assert/strict` against isolated temp databases |

---

## Behavior & Validation

- **URL Checks:** Accepts `http://` and `https://` URLs up to `2048` characters with valid hostnames and normalizes them via the `URL` API.
- **Short Code Generation:** Generates 7-character `nanoid` codes while skipping reserved route names (`api`, `health`, `urls`, `public`, `assets`, etc.).
- **Duplicate Reuse:** Resubmitting an already-shortened destination without a custom alias returns the existing link (`200 OK`, `"reused": true`).
- **Custom Endings:** Optional `customAlias` (`3–32` chars, `[a-zA-Z0-9_-]`) returns `201 Created` on success or `409 Conflict` if already taken.
- **Atomic Click Tracking:** Visiting `GET /:shortCode` increments `clicks` and stamps `lastAccessedAt` in a single SQLite `UPDATE ... RETURNING` statement before issuing a `302` redirect.

---

## Endpoints

- `GET /health` — Returns `{ status, database, timestamp }`
- `POST /api/shorten` — Shortens `{ originalUrl, customAlias? }`
- `GET /api/urls` — Returns `{ urls, summary }` (`totalLinks`, `totalClicks`, `customLinks`)
- `GET /api/urls/:shortCode` — Fetches analytics for one link
- `DELETE /api/urls/:shortCode` — Deletes a link
- `GET /:shortCode` — Redirects (`302`) to `originalUrl` (serves JSON or HTML `404` when missing)

### Example Requests

```bash
# Shorten a link with an optional custom ending
curl -X POST http://localhost:5000/api/shorten \
  -H "Content-Type: application/json" \
  -d '{"originalUrl":"https://developer.mozilla.org/en-US/","customAlias":"mdn"}'

# Inspect link stats
curl http://localhost:5000/api/urls/mdn

# Test redirect headers
curl -i http://localhost:5000/mdn

# Remove a link
curl -X DELETE http://localhost:5000/api/urls/mdn
```

---

## Automated Tests

Run the integration suite (creates and cleans up a temporary SQLite database automatically):

```bash
npm test
```
