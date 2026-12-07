import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

let db = null;

const SELECT_COLUMNS = `
  id,
  original_url AS originalUrl,
  short_code AS shortCode,
  is_custom AS isCustom,
  clicks,
  last_accessed_at AS lastAccessedAt,
  created_at AS createdAt
`;

function getDb() {
  if (!db) {
    throw new Error("Database has not been initialized. Call initDb() first.");
  }
  return db;
}

function ensureOptionalColumns(database) {
  const columns = database
    .prepare("PRAGMA table_info(urls)")
    .all()
    .map((col) => col.name);

  if (!columns.includes("is_custom")) {
    database.exec(
      "ALTER TABLE urls ADD COLUMN is_custom INTEGER NOT NULL DEFAULT 0;"
    );
  }

  if (!columns.includes("last_accessed_at")) {
    database.exec("ALTER TABLE urls ADD COLUMN last_accessed_at TEXT;");
  }
}

/**
 * Initializes the SQLite database connection and ensures the urls schema exists.
 */
export function initDb(dbPath = process.env.DB_PATH || "./url_shortener.db") {
  if (db) {
    return db;
  }

  const resolvedPath = path.resolve(dbPath);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });

  db = new DatabaseSync(resolvedPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS urls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      original_url TEXT NOT NULL,
      short_code TEXT NOT NULL UNIQUE,
      is_custom INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      last_accessed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  ensureOptionalColumns(db);
  db.exec(
    "CREATE INDEX IF NOT EXISTS idx_urls_original_url ON urls (original_url);"
  );

  return db;
}

/**
 * Returns whether the SQLite connection is currently healthy.
 */
export function isDbConnected() {
  if (!db) return false;
  try {
    db.prepare("SELECT 1").get();
    return true;
  } catch {
    return false;
  }
}

/**
 * Closes the active SQLite database connection if open.
 */
export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

const Url = {
  existsByShortCode(shortCode) {
    const row = getDb()
      .prepare("SELECT 1 FROM urls WHERE short_code = ? LIMIT 1")
      .get(shortCode);
    return Boolean(row);
  },

  findByShortCode(shortCode) {
    return (
      getDb()
        .prepare(
          `SELECT ${SELECT_COLUMNS} FROM urls WHERE short_code = ? LIMIT 1`
        )
        .get(shortCode) || null
    );
  },

  findReusableByOriginalUrl(originalUrl) {
    return (
      getDb()
        .prepare(
          `SELECT ${SELECT_COLUMNS}
           FROM urls
           WHERE original_url = ? AND is_custom = 0
           LIMIT 1`
        )
        .get(originalUrl) || null
    );
  },

  create({ originalUrl, shortCode, isCustom = false }) {
    return getDb()
      .prepare(
        `INSERT INTO urls (original_url, short_code, is_custom)
         VALUES (?, ?, ?)
         RETURNING ${SELECT_COLUMNS}`
      )
      .get(originalUrl, shortCode, isCustom ? 1 : 0);
  },

  findRecent(limit = 50) {
    return getDb()
      .prepare(
        `SELECT ${SELECT_COLUMNS} FROM urls ORDER BY id DESC LIMIT ?`
      )
      .all(limit);
  },

  getSummary() {
    const row = getDb()
      .prepare(
        `SELECT
           COUNT(*) AS totalLinks,
           COALESCE(SUM(clicks), 0) AS totalClicks,
           COALESCE(SUM(CASE WHEN is_custom = 1 THEN 1 ELSE 0 END), 0) AS customLinks
         FROM urls`
      )
      .get();

    return {
      totalLinks: row.totalLinks,
      totalClicks: row.totalClicks,
      customLinks: row.customLinks,
    };
  },

  incrementClicksAndFind(shortCode) {
    return (
      getDb()
        .prepare(
          `UPDATE urls
           SET clicks = clicks + 1,
               last_accessed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE short_code = ?
           RETURNING ${SELECT_COLUMNS}`
        )
        .get(shortCode) || null
    );
  },

  deleteByShortCode(shortCode) {
    const result = getDb()
      .prepare("DELETE FROM urls WHERE short_code = ?")
      .run(shortCode);
    return result.changes > 0;
  },
};

export default Url;
