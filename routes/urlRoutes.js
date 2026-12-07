import express from "express";
import { nanoid } from "nanoid";
import Url from "../models/Url.js";

const SHORT_CODE_PATTERN = /^[a-zA-Z0-9_-]{3,32}$/;
const RESERVED_CODES = new Set([
  "api",
  "health",
  "urls",
  "public",
  "assets",
  "favicon",
  "favicon.ico",
  "index.html",
]);

export class HttpError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
  }
}

/**
 * Validates and normalizes an incoming HTTP or HTTPS URL.
 */
function validateAndNormalizeUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new HttpError("Please provide a valid HTTP or HTTPS URL.", 400);
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    throw new HttpError("URL must not exceed 2048 characters.", 400);
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HttpError("Please provide a valid HTTP or HTTPS URL.", 400);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpError("Only http:// and https:// URLs are supported.", 400);
  }

  if (
    !parsed.hostname ||
    (!parsed.hostname.includes(".") && parsed.hostname !== "localhost")
  ) {
    throw new HttpError("URL must contain a valid hostname.", 400);
  }

  return parsed.toString();
}

/**
 * Validates an optional custom alias (3-32 chars: letters, numbers, -, _).
 */
function validateCustomAlias(rawAlias) {
  if (rawAlias === undefined || rawAlias === null) {
    return null;
  }

  if (typeof rawAlias !== "string") {
    throw new HttpError("Custom alias must be a string.", 400);
  }

  const trimmed = rawAlias.trim();
  if (!trimmed) {
    return null;
  }

  if (!SHORT_CODE_PATTERN.test(trimmed)) {
    throw new HttpError(
      "Custom alias must be 3–32 characters using only letters, numbers, hyphens, or underscores.",
      400
    );
  }

  if (RESERVED_CODES.has(trimmed.toLowerCase())) {
    throw new HttpError(`The alias "${trimmed}" is reserved.`, 400);
  }

  return trimmed;
}

/**
 * Validates a short code route parameter.
 */
function assertValidShortCode(shortCode) {
  if (!SHORT_CODE_PATTERN.test(shortCode)) {
    throw new HttpError("Invalid short code format.", 400);
  }
}

/**
 * Resolves the normalized base URL without a trailing slash.
 */
function getBaseUrl(req, configuredBaseUrl) {
  const configured = configuredBaseUrl ?? process.env.BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  return `${req.protocol}://${req.get("host")}`;
}

/**
 * Formats a URL record into the public API response shape.
 */
function formatUrlResponse(record, baseUrl) {
  return {
    id: record.id,
    originalUrl: record.originalUrl,
    shortCode: record.shortCode,
    shortUrl: `${baseUrl}/${record.shortCode}`,
    isCustom: Boolean(record.isCustom),
    clicks: record.clicks,
    lastAccessedAt: record.lastAccessedAt || null,
    createdAt: record.createdAt,
  };
}

/**
 * Generates a unique, non-reserved short code using nanoid.
 */
function generateUniqueShortCode(length = 7) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = nanoid(length);
    if (
      !RESERVED_CODES.has(candidate.toLowerCase()) &&
      !Url.existsByShortCode(candidate)
    ) {
      return candidate;
    }
  }
  throw new HttpError("Unable to generate a unique short code.", 500);
}

function renderNotFoundHtml(shortCode) {
  const safeCode = shortCode.replace(/[^a-zA-Z0-9_-]/g, "");
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>404 — Link Not Found</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
        background: #f8f7f4;
        color: #141824;
        padding: 1.5rem;
      }
      .box {
        max-width: 440px;
        text-align: center;
        background: #ffffff;
        border: 1px solid #e6e2d8;
        border-top: 4px solid #d95338;
        border-radius: 16px;
        padding: 2rem;
        box-shadow: 0 4px 16px rgba(20, 24, 36, 0.05);
      }
      h1 { margin: 0 0 0.5rem; font-size: 1.45rem; }
      p { color: #525866; margin: 0 0 1.25rem; }
      a {
        display: inline-block;
        padding: 0.7rem 1.2rem;
        border-radius: 11px;
        background: #1e3a5f;
        color: #ffffff;
        text-decoration: none;
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <main class="box">
      <h1>404 — Short Link Not Found</h1>
      <p>No destination is registered for <code>/${safeCode}</code>.</p>
      <a href="/">Create a Short URL</a>
    </main>
  </body>
</html>`;
}

/**
 * Builds the URL shortener router.
 */
export function createUrlRouter(options = {}) {
  const router = express.Router();
  const configuredBaseUrl = options.baseUrl;

  // POST /api/shorten - Create or reuse a short URL
  router.post("/api/shorten", (req, res, next) => {
    try {
      const originalUrl = validateAndNormalizeUrl(
        req.body?.originalUrl ?? req.body?.url
      );
      const customAlias = validateCustomAlias(req.body?.customAlias);
      const baseUrl = getBaseUrl(req, configuredBaseUrl);

      if (customAlias) {
        if (Url.findByShortCode(customAlias)) {
          throw new HttpError(
            `Custom alias "${customAlias}" is already taken.`,
            409
          );
        }

        const created = Url.create({
          originalUrl,
          shortCode: customAlias,
          isCustom: true,
        });

        return res.status(201).json({
          ...formatUrlResponse(created, baseUrl),
          reused: false,
        });
      }

      const existing = Url.findReusableByOriginalUrl(originalUrl);
      if (existing) {
        return res.status(200).json({
          ...formatUrlResponse(existing, baseUrl),
          reused: true,
        });
      }

      const shortCode = generateUniqueShortCode();
      const created = Url.create({
        originalUrl,
        shortCode,
        isCustom: false,
      });

      return res.status(201).json({
        ...formatUrlResponse(created, baseUrl),
        reused: false,
      });
    } catch (error) {
      next(error);
    }
  });

  // GET /api/urls - Retrieve recent shortened URLs and summary metrics
  router.get("/api/urls", (req, res, next) => {
    try {
      const baseUrl = getBaseUrl(req, configuredBaseUrl);
      const urls = Url.findRecent(50).map((item) =>
        formatUrlResponse(item, baseUrl)
      );
      const summary = Url.getSummary();

      return res.status(200).json({ urls, summary });
    } catch (error) {
      next(error);
    }
  });

  // GET /api/urls/:shortCode - Retrieve analytics for a single short URL
  router.get("/api/urls/:shortCode", (req, res, next) => {
    try {
      const { shortCode } = req.params;
      assertValidShortCode(shortCode);

      const record = Url.findByShortCode(shortCode);
      if (!record) {
        throw new HttpError("Short URL not found.", 404);
      }

      const baseUrl = getBaseUrl(req, configuredBaseUrl);
      return res.status(200).json(formatUrlResponse(record, baseUrl));
    } catch (error) {
      next(error);
    }
  });

  // DELETE /api/urls/:shortCode - Delete a shortened URL
  router.delete("/api/urls/:shortCode", (req, res, next) => {
    try {
      const { shortCode } = req.params;
      assertValidShortCode(shortCode);

      const deleted = Url.deleteByShortCode(shortCode);
      if (!deleted) {
        throw new HttpError("Short URL not found.", 404);
      }

      return res.status(200).json({
        message: "Short URL deleted successfully.",
        shortCode,
      });
    } catch (error) {
      next(error);
    }
  });

  // GET /:shortCode - Redirect to the original long URL
  router.get("/:shortCode", (req, res, next) => {
    try {
      const { shortCode } = req.params;
      if (!SHORT_CODE_PATTERN.test(shortCode)) {
        return res.status(404).json({ error: "Short URL not found." });
      }

      const urlDoc = Url.incrementClicksAndFind(shortCode);
      if (!urlDoc) {
        if (req.accepts(["json", "html"]) === "html") {
          return res.status(404).send(renderNotFoundHtml(shortCode));
        }
        return res.status(404).json({ error: "Short URL not found." });
      }

      return res.redirect(302, urlDoc.originalUrl);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export default createUrlRouter();
