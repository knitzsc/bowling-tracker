import { db, snapshot } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await snapshot(), {
    headers: { "Cache-Control": "no-store" },
  });
}

function integer(value: unknown, min: number, max: number) {
  const isInvalid =
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max;

  if (isInvalid) {
    throw new Error(`Enter a whole number between ${min} and ${max}.`);
  }

  return value;
}

function text(value: unknown, label: string) {
  const isInvalid =
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > 100;

  if (isInvalid) {
    throw new Error(`${label} must contain 1\u2013100 characters.`);
  }

  return value.trim();
}

export async function POST(request: Request) {
  // Same-origin mutations prevent a third-party site from submitting edits.
  const origin = request.headers.get("origin");

  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ error: "Origin not allowed." }, { status: 403 });
  }

  try {
    const body = await request.json();
    const database = await db();

    switch (body.action) {
      case "tournament": {
        const date = text(body.date, "Date");
        const isValidDate =
          /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          new Date(date).toISOString().slice(0, 10) === date;

        if (!isValidDate) {
          throw new Error("Enter a valid date.");
        }

        const result = await database.execute({
          sql: "INSERT INTO tournaments (name, venue, date, games) VALUES (?, ?, ?, ?)",
          args: [
            text(body.name, "Tournament name"),
            text(body.venue, "Venue"),
            date,
            integer(body.games, 1, 6),
          ],
        });

        return Response.json({
          ...(await snapshot()),
          createdId: Number(result.lastInsertRowid),
        });
      }

      case "bowler": {
        const tournament = integer(body.tournament_id, 1, Number.MAX_SAFE_INTEGER);
        const tournamentExists = await database.execute({
          sql: "SELECT id FROM tournaments WHERE id = ?",
          args: [tournament],
        });

        if (!tournamentExists.rows[0]) {
          throw new Error("Tournament not found.");
        }

        await database.execute({
          sql: "INSERT INTO bowlers (tournament_id, name, lane) VALUES (?, ?, ?)",
          args: [
            tournament,
            text(body.name, "Bowler name"),
            integer(body.lane, 1, 99),
          ],
        });
        break;
      }

      case "edit-bowler": {
        await database.execute({
          sql: "UPDATE bowlers SET name = ?, lane = ? WHERE id = ?",
          args: [
            text(body.name, "Bowler name"),
            integer(body.lane, 1, 99),
            integer(body.id, 1, Number.MAX_SAFE_INTEGER),
          ],
        });
        break;
      }

      case "delete-bowler": {
        await database.execute({
          sql: "DELETE FROM bowlers WHERE id = ?",
          args: [integer(body.id, 1, Number.MAX_SAFE_INTEGER)],
        });
        break;
      }

      case "score": {
        const id = integer(body.bowler_id, 1, Number.MAX_SAFE_INTEGER);
        const result = await database.execute({
          sql: "SELECT t.games FROM tournaments t JOIN bowlers b ON b.tournament_id = t.id WHERE b.id = ?",
          args: [id],
        });
        const row = result.rows[0];

        if (!row) {
          throw new Error("Bowler not found.");
        }

        const game = integer(body.game, 1, Number(row.games));

        if (body.score === null) {
          await database.execute({
            sql: "DELETE FROM scores WHERE bowler_id = ? AND game = ?",
            args: [id, game],
          });
        } else {
          await database.execute({
            sql: "INSERT INTO scores (bowler_id, game, score) VALUES (?, ?, ?) ON CONFLICT(bowler_id, game) DO UPDATE SET score = excluded.score",
            args: [id, game, integer(body.score, 0, 300)],
          });
        }
        break;
      }

      default:
        throw new Error("Unknown action.");
    }

    return Response.json(await snapshot());
  } catch (error) {
    let message = "Unable to save changes. Please try again.";

    if (error instanceof Error && !error.message.includes("SQLITE")) {
      message = error.message;
    }

    return Response.json({ error: message }, { status: 400 });
  }
}
