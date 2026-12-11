import { createClient, type Client } from "@libsql/client";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

let connection: Promise<Client> | undefined;

export async function db() {
  if (connection) {
    return connection;
  }

  connection = openDatabase().catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

async function openDatabase() {
  const remoteUrl = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (remoteUrl && !authToken) {
    throw new Error("Set TURSO_AUTH_TOKEN to connect to Turso.");
  }
  if (!remoteUrl && (process.env.VERCEL || authToken)) {
    throw new Error("Set TURSO_DATABASE_URL to connect to Turso.");
  }
  if (remoteUrl && !/^(libsql|https):\/\//.test(remoteUrl)) {
    throw new Error("Use the libSQL database URL from Turso.");
  }

  let url = remoteUrl;
  if (!url) {
    const databasePath = resolve(
      /* turbopackIgnore: true */
      process.env.DATABASE_PATH || "data/bowling.sqlite",
    );
    mkdirSync(dirname(databasePath), { recursive: true });
    url = pathToFileURL(databasePath).href;
  }
  const database = createClient({
    url,
    authToken: remoteUrl ? authToken : undefined,
  });
  try {
    // libSQL enables foreign keys by default. Check before serving requests.
    const foreignKeys = await database.execute("PRAGMA foreign_keys");
    if (Number(foreignKeys.rows[0]?.foreign_keys) !== 1) {
      throw new Error("Database foreign key enforcement must be enabled.");
    }
    if (!remoteUrl) {
      await database.execute("PRAGMA journal_mode = WAL");
      await database.execute("PRAGMA busy_timeout = 5000");
    }
    // Fixed schema statements; no user input. Retry initialization on failure.
    await database.batch(
      [
        `CREATE TABLE IF NOT EXISTS tournaments (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      venue TEXT NOT NULL,
      date TEXT NOT NULL,
      games INTEGER NOT NULL CHECK(games BETWEEN 1 AND 6)
    )`,
        `CREATE TABLE IF NOT EXISTS bowlers (
      id INTEGER PRIMARY KEY,
      tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      lane INTEGER NOT NULL CHECK(lane BETWEEN 1 AND 99)
    )`,
        "CREATE INDEX IF NOT EXISTS bowlers_tournament ON bowlers(tournament_id)",
        `CREATE TABLE IF NOT EXISTS scores (
      bowler_id INTEGER NOT NULL REFERENCES bowlers(id) ON DELETE CASCADE,
      game INTEGER NOT NULL CHECK(game BETWEEN 1 AND 6),
      score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 300),
      PRIMARY KEY(bowler_id, game)
    )`,
      ],
      "write",
    );
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

export async function snapshot() {
  const database = await db();
  // One read transaction: the SDK commits on success and rolls back on failure.
  const [tournaments, bowlers, scores] = await database.batch(
    [
      "SELECT * FROM tournaments ORDER BY date DESC, id DESC",
      "SELECT * FROM bowlers ORDER BY name COLLATE NOCASE",
      "SELECT * FROM scores",
    ],
    "read",
  );
  return {
    tournaments: tournaments.rows,
    bowlers: bowlers.rows,
    scores: scores.rows,
  };
}
