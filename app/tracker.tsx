"use client";

import { useEffect, useState, type FormEvent } from "react";

type Tournament = {
  id: number;
  name: string;
  venue: string;
  date: string;
  games: number;
};

type Bowler = {
  id: number;
  tournament_id: number;
  name: string;
  lane: number;
};

type Score = {
  bowler_id: number;
  game: number;
  score: number;
};

type Data = {
  tournaments: Tournament[];
  bowlers: Bowler[];
  scores: Score[];
};

type Row = Bowler & {
  games: number;
  total: number;
  average: number;
  high: number;
};

type Report = {
  rows: Row[];
  summary: {
    bowlers: number;
    games: number;
    total: number;
    average: number;
    high: number;
  };
};

function getPlace(row: Row, rows: Row[]) {
  if (!row.games) {
    return "-";
  }

  return rows.findIndex((item) => item.total === row.total) + 1;
}

export default function Tracker() {
  const [data, setData] = useState<Data>({
    tournaments: [],
    bowlers: [],
    scores: [],
  });
  const [selected, setSelected] = useState(0);
  const [editing, setEditing] = useState<Bowler | null>(null);
  const [filters, setFilters] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Loading...");

  const tournament =
    data.tournaments.find((t) => t.id === selected) || data.tournaments[0];
  const tournamentId = tournament?.id;
  const bowlers = data.bowlers.filter(
    (b) => b.tournament_id === tournamentId,
  );

  useEffect(() => {
    fetch("/api/tracker")
      .then(async (r) => {
        if (!r.ok) {
          throw new Error("Could not load data. Reload to retry.");
        }

        setData(await r.json());
        setMessage("");
      })
      .catch((e) => setMessage(e.message));
  }, []);

  // Reload the SQL report after selecting a tournament, filtering, or saving data.
  useEffect(() => {
    if (!tournamentId) {
      return;
    }

    const controller = new AbortController();

    fetch(`/api/report?tournament=${tournamentId}&${filters}`, {
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) {
          throw new Error("Could not load report.");
        }

        setReport(await r.json());
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setMessage(e.message);
        }
      });

    return () => controller.abort();
  }, [tournamentId, filters, data]);

  async function save(body: Record<string, unknown>) {
    setBusy(true);

    try {
      const response = await fetch("/api/tracker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error);
      }

      setData(result);
      setReport(null);
      setMessage("Saved.");

      if (result.createdId) {
        setSelected(result.createdId);
        setFilters("");
      }

      return true;
    } catch (e) {
      let errorMessage = "Could not save.";

      if (e instanceof Error) {
        errorMessage = e.message;
      }

      setMessage(errorMessage);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();

    const form = event.currentTarget;
    const values: Record<string, unknown> = Object.fromEntries(
      new FormData(form),
    );

    for (const key of ["games", "lane", "bowler_id", "game"]) {
      if (key in values) {
        values[key] = Number(values[key]);
      }
    }

    if ("score" in values) {
      if (values.score === "") {
        values.score = null;
      } else {
        values.score = Number(values.score);
      }
    }

    // Add the action and current record IDs before sending the form data.
    if (
      await save({
        ...values,
        action,
        tournament_id: tournamentId,
        id: editing?.id,
      })
    ) {
      form.reset();

      if (action === "edit-bowler") {
        setEditing(null);
      }
    }
  }

  let bowlerLegend = "Add bowler";
  let bowlerAction = "bowler";
  let bowlerButton = "Add";
  let bowlerLane = 1;

  if (editing) {
    bowlerLegend = "Edit bowler";
    bowlerAction = "edit-bowler";
    bowlerButton = "Save changes";
    bowlerLane = editing.lane;
  }

  const reportRows = report?.rows || [];

  return (
    <main>
      <h1>Bowling tournament tracker</h1>
      <p>
        Create a tournament, add bowlers, and enter completed game scores. Total
        pins determine standings.
      </p>
      <p role="status">{message}</p>

      <fieldset disabled={busy}>
        <legend>Create tournament</legend>
        <form onSubmit={(e) => submit(e, "tournament")}>
          <label>
            Name <input name="name" required maxLength={100} />
          </label>
          <label>
            Venue <input name="venue" required maxLength={100} />
          </label>
          <label>
            Date <input name="date" type="date" required />
          </label>
          <label>
            Games
            <input
              name="games"
              type="number"
              min="1"
              max="6"
              defaultValue="3"
              required
            />
          </label>
          <button>Create</button>
        </form>
      </fieldset>

      {tournament && (
        <>
          <label>
            Tournament{" "}
            <select
              value={tournament.id}
              onChange={(e) => {
                setSelected(Number(e.target.value));
                setEditing(null);
                setFilters("");
                setReport(null);
              }}
            >
              {data.tournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <p>
            {tournament.venue} | {tournament.date} | {tournament.games} games
            per bowler
          </p>

          <fieldset disabled={busy}>
            <legend>{bowlerLegend}</legend>
            <form
              key={editing?.id ?? "new"}
              onSubmit={(e) => submit(e, bowlerAction)}
            >
              <label>
                Name{" "}
                <input
                  name="name"
                  required
                  maxLength={100}
                  defaultValue={editing?.name}
                />
              </label>
              <label>
                Lane{" "}
                <input
                  name="lane"
                  type="number"
                  min="1"
                  max="99"
                  required
                  defaultValue={bowlerLane}
                />
              </label>
              <button>{bowlerButton}</button>
              {editing && (
                <button type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              )}
            </form>
          </fieldset>

          {bowlers.length > 0 && (
            <fieldset disabled={busy}>
              <legend>Enter or change a score</legend>
              <form onSubmit={(e) => submit(e, "score")}>
                <label>
                  Bowler{" "}
                  <select name="bowler_id">
                    {bowlers.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Game{" "}
                  <select name="game">
                    {Array.from({ length: tournament.games }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Score{" "}
                  <input name="score" type="number" min="0" max="300" step="1" />
                </label>
                <button>Save score</button>
                <span>Leave score blank to remove it.</span>
              </form>
            </fieldset>
          )}

          <h2>Standings report</h2>
          <form
            key={tournament.id}
            onSubmit={(e) => {
              e.preventDefault();
              setFilters(
                new URLSearchParams(
                  Object.fromEntries(new FormData(e.currentTarget)) as Record<
                    string,
                    string
                  >,
                ).toString(),
              );
            }}
          >
            <label>
              Name <input name="q" />
            </label>
            <label>
              Lane{" "}
              <select name="lane">
                <option value="">All lanes</option>
                {[...new Set(bowlers.map((b) => b.lane))]
                  .sort((a, b) => a - b)
                  .map((l) => (
                    <option key={l}>{l}</option>
                  ))}
              </select>
            </label>
            <label>
              Min total <input name="min" type="number" min="0" />
            </label>
            <label>
              Max total <input name="max" type="number" min="0" />
            </label>
            <button>Filter report</button>
            <button type="reset" onClick={() => setFilters("")}>
              Clear filters
            </button>
          </form>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Place</th>
                  <th>Bowler</th>
                  <th>Lane</th>
                  {Array.from({ length: tournament.games }, (_, i) => (
                    <th key={i}>Game {i + 1}</th>
                  ))}
                  <th>Total</th>
                  <th>Average</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {reportRows.map((b) => (
                  <tr key={b.id}>
                    <td>{getPlace(b, reportRows)}</td>
                    <td>{b.name}</td>
                    <td>{b.lane}</td>
                    {Array.from({ length: tournament.games }, (_, game) => (
                      <td key={game}>
                        {data.scores.find(
                          (s) =>
                            s.bowler_id === b.id && s.game === game + 1,
                        )?.score ?? "-"}
                      </td>
                    ))}
                    <td>{b.total}</td>
                    <td>{b.average.toFixed(1)}</td>
                    <td>
                      <button disabled={busy} onClick={() => setEditing(b)}>
                        Edit
                      </button>{" "}
                      <button
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(`Delete ${b.name} and their scores?`)
                          ) {
                            void save({
                              action: "delete-bowler",
                              id: b.id,
                            });
                          }
                        }}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!report && <p>Loading report...</p>}
          {report && (
            <p>
              {report.summary.bowlers} bowlers | {report.summary.games} completed
              games | {report.summary.total} total pins | Average:{" "}
              {report.summary.average.toFixed(1)} | High game: {report.summary.high}
            </p>
          )}
        </>
      )}
    </main>
  );
}
