import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const tournament = Number(params.get("tournament"));

  // Empty filters use the full allowed range.
  let min = 0;
  let max = 1800;
  let lane: number | null = null;

  const minValue = params.get("min");
  const maxValue = params.get("max");
  const laneValue = params.get("lane");

  if (minValue) {
    min = Number(minValue);
  }

  if (maxValue) {
    max = Number(maxValue);
  }

  if (laneValue) {
    lane = Number(laneValue);
  }

  const invalidFilters =
    !Number.isInteger(tournament) ||
    tournament < 1 ||
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    (lane !== null && !Number.isInteger(lane));

  if (invalidFilters) {
    return Response.json(
      { error: "Invalid report filters." },
      { status: 400 },
    );
  }

  // The report groups scores by bowler so totals can be filtered and displayed.
  const database = await db();
  const { rows } = await database.execute({
    sql: `
      SELECT b.id, b.name, b.lane, COUNT(s.game) AS games,
        COALESCE(SUM(s.score), 0) AS total,
        COALESCE(AVG(s.score), 0) AS average,
        COALESCE(MAX(s.score), 0) AS high
      FROM bowlers b
      LEFT JOIN scores s ON s.bowler_id = b.id
      WHERE b.tournament_id = ?
        AND (? IS NULL OR b.lane = ?)
        AND instr(lower(b.name), lower(?)) > 0
      GROUP BY b.id
      HAVING COALESCE(SUM(s.score), 0) BETWEEN ? AND ?
      ORDER BY total DESC, b.name COLLATE NOCASE
    `,
    args: [tournament, lane, lane, params.get("q") || "", min, max],
  });

  const total = rows.reduce(
    (sum, row) => sum + Number(row.total),
    0,
  );
  const games = rows.reduce(
    (sum, row) => sum + Number(row.games),
    0,
  );
  let average = 0;

  if (games > 0) {
    average = total / games;
  }

  const high = rows.reduce(
    (highest, row) => Math.max(highest, Number(row.high)),
    0,
  );

  const report = {
    rows,
    ids: rows.map((row) => Number(row.id)),
    summary: {
      bowlers: rows.length,
      games,
      total,
      average,
      high,
    },
  };

  return Response.json(report, {
    headers: { "Cache-Control": "no-store" },
  });
}
