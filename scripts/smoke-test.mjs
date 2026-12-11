import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const port = 3117;
const base = `http://localhost:${port}`;
const databasePath = resolve(`data/smoke-${Date.now()}.sqlite`);
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", String(port)],
  {
    // Never run destructive smoke-test writes against a configured cloud database.
    env: {
      ...process.env,
      DATABASE_PATH: databasePath,
      TURSO_DATABASE_URL: "",
      TURSO_AUTH_TOKEN: "",
      VERCEL: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);

let output = "";

server.stdout.on("data", (chunk) => {
  output += chunk;
});

server.stderr.on("data", (chunk) => {
  output += chunk;
});

async function post(body, status = 200) {
  const response = await fetch(`${base}/api/tracker`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: base,
    },
    body: JSON.stringify(body),
  });

  assert.equal(response.status, status);
  return response.json();
}

try {
  let ready = false;

  // Wait for the production server before sending API requests.
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) {
      throw new Error(output);
    }

    try {
      const response = await fetch(base);

      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      // The server may still be starting.
    }

    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
  }

  assert.ok(ready, output);
  assert.match(
    await (await fetch(base)).text(),
    /Bowling tournament tracker/,
  );

  const created = await post({
    action: "tournament",
    name: "Test tournament",
    venue: "Test lanes",
    date: "2026-11-09",
    games: 3,
  });
  const tournament = created.createdId;

  let data = await post({
    action: "bowler",
    tournament_id: tournament,
    name: "Robert'); DROP TABLE scores;--",
    lane: 1,
  });
  const id = data.bowlers[0].id;

  await post({ action: "score", bowler_id: id, game: 1, score: 300 });
  await post({ action: "score", bowler_id: id, game: 2, score: 0 });
  await post(
    { action: "score", bowler_id: id, game: 3, score: 301 },
    400,
  );
  await post(
    { action: "score", bowler_id: id, game: 4, score: 100 },
    400,
  );
  await post(
    { action: "score", bowler_id: id, game: 3, score: 1.5 },
    400,
  );

  let report = await (
    await fetch(`${base}/api/report?tournament=${tournament}&lane=1&min=200&max=400`)
  ).json();
  assert.deepEqual(report.ids, [id]);
  assert.equal(report.summary.total, 300);
  assert.equal(report.summary.average, 150);

  await post({ action: "score", bowler_id: id, game: 1, score: 150 });
  report = await (
    await fetch(`${base}/api/report?tournament=${tournament}&min=200`)
  ).json();
  assert.equal(report.ids.length, 0);

  await post({ action: "score", bowler_id: id, game: 2, score: null });
  data = await post({
    action: "edit-bowler",
    id,
    name: "Updated bowler",
    lane: 2,
  });
  assert.equal(data.bowlers[0].name, "Updated bowler");
  assert.equal(data.scores.length, 1);

  data = await post({ action: "delete-bowler", id });
  assert.equal(data.bowlers.length, 0);
  assert.equal(data.scores.length, 0);

  const persisted = await (await fetch(`${base}/api/tracker`)).json();
  assert.equal(persisted.tournaments.length, 1);

  const forbidden = await fetch(`${base}/api/tracker`, {
    method: "POST",
    headers: {
      Origin: "https://untrusted.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action: "sample" }),
  });
  assert.equal(forbidden.status, 403);

  console.log(
    "PASS: production page, CRUD, score bounds, zero/blank scores, SQL report filters/statistics, mutation refresh, cascade deletion, persistence reads, and origin checks.",
  );
} finally {
  server.kill();
}
