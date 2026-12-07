# Shorten — CodeAlpha URL Shortener

**Shorten** is a lightweight, production-ready URL shortener built with **Node.js**, **Express.js**, and **SQLite (`node:sqlite`)** for **Task 1** of the CodeAlpha Backend Development Internship.

## Features

- **URL Shortening & Validation**: Validates `http://` and `https://` URLs (up to 2,048 characters) and generates unique 7-character short codes using `nanoid`.
- **Optional Custom Aliases**: Supports human-readable custom endings (`3–32` characters: letters, numbers, `-`, `_`) with reserved-word protection and `409 Conflict` detection.
- **Duplicate URL Reuse**: Automatically reuses an existing non-custom short link when the same destination URL is submitted again.
- **Fast HTTP Redirection (`302`)**: Resolves `GET /:shortCode`, atomically increments click counts, records `lastAccessedAt`, and redirects to the destination URL.
- **Click Analytics & Management**: Summary metrics (`totalLinks`, `totalClicks`, `customLinks`), per-link stats, instant search (`/` shortcut), type filtering, and two-step deletion.
- **Zero-Config SQLite Persistence**: Uses Node.js built-in SQLite (`node:sqlite`) in WAL mode—no external database server required.
- **Humane Web Dashboard**: Responsive UI served from `public/index.html` and `public/styles.css`.

## Project Structure

```text
CodeAlpha_URLShortener/
├── models/
│   └── Url.js          # SQLite schema initialization, WAL config, and parameterized queries
├── routes/
│   └── urlRoutes.js    # API endpoints and /:shortCode redirect handler
├── public/
│   ├── index.html      # Responsive frontend UI
│   └── styles.css      # External stylesheet
├── tests/
│   └── url.test.js     # Automated integration tests (node:test)
├── .env.example
├── .gitignore
├── package.json
├── README.md
└── server.js           # Express app factory, security headers, and server entrypoint
```

## Requirements

- **Node.js** `>= 22.13.0` (tested on `v24.15.0` for built-in `node:sqlite`)

## Setup & Running Locally

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   Default `.env`:
   ```env
   PORT=5000
   BASE_URL=http://localhost:5000
   DB_PATH=./url_shortener.db
   ```

3. **Start the server**:
   - Development (auto-reload with `nodemon`):
     ```bash
     npm run dev
     ```
   - Production:
     ```bash
     npm start
     ```

4. **Open Shorten in your browser**:
   Visit `http://localhost:5000`.

5. **Run automated tests**:
   ```bash
   npm test
   ```

## API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Health check and SQLite connection status |
| `POST` | `/api/shorten` | Create or reuse a short URL (`{ "originalUrl": "...", "customAlias?": "..." }`) |
| `GET` | `/api/urls` | List recent URLs and summary analytics (`totalLinks`, `totalClicks`, `customLinks`) |
| `GET` | `/api/urls/:shortCode` | Get analytics for a specific short link |
| `DELETE` | `/api/urls/:shortCode` | Delete a shortened URL |
| `GET` | `/:shortCode` | Redirect (`302`) to the original URL and increment clicks |
