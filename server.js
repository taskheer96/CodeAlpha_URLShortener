import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { closeDb, initDb, isDbConnected } from "./models/Url.js";
import { createUrlRouter, HttpError } from "./routes/urlRoutes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Creates and configures the Express application instance.
 */
export function createApp(options = {}) {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // Baseline security headers
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  // Body parsers and static frontend assets
  app.use(express.json({ limit: "16kb" }));
  app.use(express.urlencoded({ extended: true, limit: "16kb" }));
  app.use(express.static(path.join(__dirname, "public")));

  // Health check endpoint
  app.get("/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      database: isDbConnected() ? "connected" : "unavailable",
      timestamp: new Date().toISOString(),
    });
  });

  // Application routes
  app.use("/", createUrlRouter({ baseUrl: options.baseUrl }));

  // Global error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.statusCode).json({ error: err.message });
    }

    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
      return res.status(400).json({ error: "Invalid JSON request body." });
    }

    if (err?.code === "ERR_SQLITE_ERROR" && /UNIQUE/i.test(err.message)) {
      return res.status(409).json({
        error: "That short code is already in use. Please try again.",
      });
    }

    console.error("Server error:", err);
    return res.status(500).json({
      error: "An unexpected server error occurred.",
    });
  });

  return app;
}

function startServer() {
  const PORT = Number(process.env.PORT) || 5000;
  const DB_PATH = process.env.DB_PATH || "./url_shortener.db";

  try {
    initDb(DB_PATH);
    console.log(`Connected to SQLite database at ${DB_PATH}`);

    const app = createApp();
    const server = app.listen(PORT, () => {
      console.log(`Server running at http://localhost:${PORT}`);
    });

    server.on("error", (error) => {
      console.error(`Server failed to start: ${error.message}`);
      closeDb();
      process.exit(1);
    });

    const shutdown = () => {
      const forceTimer = setTimeout(() => {
        closeDb();
        process.exit(1);
      }, 5000);
      forceTimer.unref();

      server.close(() => {
        clearTimeout(forceTimer);
        closeDb();
        process.exit(0);
      });
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  } catch (error) {
    console.error("Failed to initialize SQLite database:", error.message);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer();
}
