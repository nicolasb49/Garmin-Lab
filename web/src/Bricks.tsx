import { Explain } from "./Explain";
import { brickFocus } from "./chartFocus";
import { useMemo, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Bike, Link2 } from "lucide-react";
import {
  type Activity,
  type View,
  api,
  dateText,
  today,
  duration,
  dist,
  num,
  clock,
} from "./model";
import { Metric, Modal } from "./components";
import { useLocalData } from "./useRecovery";
import {
  type Filters,
  type Measure,
  type Pair,
  type Report,
  type Row,
  defaults,
  matches,
  rowsFor,
} from "./brickData";
import { BrickCharts, signed } from "./BrickCharts";
import "./bricks.css";

const full = (day: string) => dateText(day, { dateStyle: "medium" });
const status = {
  automatic: "Detected",
  multisport: "Multisport",
  confirmed: "Confirmed",
  review: "Review",
  excluded: "Excluded",
};
type Action = "confirmed" | "excluded" | "reset";
type Context = {
  sessions: Map<string, Activity>;
  open: View["open"];
  busy: boolean;
  decide: (p: Pick<Pair, "run" | "ride">, action: Action) => void;
};
function Session({ id, ctx }: { id: string; ctx: Context }) {
  const a = ctx.sessions.get(id);
  return a ? (
    <button className="link" onClick={() => ctx.open([a])}>
      {a.name} · {full(a.start)} · {a.start.slice(11, 16)} <ArrowUpRight />
    </button>
  ) : (
    <small>Unavailable session</small>
  );
}

function ManualLink({
  options,
  ctx,
  close,
  error,
}: {
  options: Report["options"];
  ctx: Context;
  close: () => void;
  error: string;
}) {
  const [run, setRun] = useState(options[0]?.run);
  const [ride, setRide] = useState("");
  const match = options.find((o) => o.run === run);
  const bike = match?.rides.find((r) => r.id === ride) ?? match?.rides[0];
  function title(id: string) {
    const a = ctx.sessions.get(id);
    return a
      ? full(a.start) +
          " · " +
          a.start.slice(11, 16) +
          " · " +
          a.name +
          " · " +
          duration(a.duration)
      : "Unavailable";
  }
  return (
    <Modal close={close}>
      <h2>Link a ride and run</h2>
      <div className="form brick-manual">
        <p>
          Choose a run and an available ride that ended within the preceding 24
          hours. Linking replaces the current choice for this run.
        </p>
        <label>
          Run
          <select
            value={run}
            onChange={(e) => {
              setRun(e.target.value);
              setRide("");
            }}
          >
            {options.map((o) => (
              <option key={o.run} value={o.run}>
                {title(o.run)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ride
          <select
            value={bike?.id ?? ""}
            onChange={(e) => setRide(e.target.value)}
          >
            {match?.rides.map((o) => (
              <option key={o.id} value={o.id}>
                {title(o.id)}
              </option>
            ))}
          </select>
        </label>
        <p>
          {bike?.transition == null
            ? "Ride finish unavailable. Transition time will stay blank."
            : "Transition · " + duration(bike.transition)}
        </p>
        {error && <p role="alert">{error}</p>}
        <button
          className="primary"
          disabled={ctx.busy || !bike}
          onClick={() =>
            bike && ctx.decide({ run, ride: bike.id }, "confirmed")
          }
        >
          Link sessions
        </button>
      </div>
    </Modal>
  );
}

function Actions({ pair, ctx }: { pair: Pair; ctx: Context }) {
  const actions: Action[] =
    pair.status === "excluded"
      ? ["reset"]
      : pair.status === "confirmed"
        ? ["reset", "excluded"]
        : ["confirmed", "excluded"];
  return (
    <div className="brick-actions">
      {actions.map((a) => (
        <button
          key={a}
          className={a === "confirmed" ? "secondary" : "link"}
          disabled={ctx.busy}
          onClick={() => ctx.decide(pair, a)}
        >
          {a === "confirmed"
            ? pair.status === "review"
              ? "Link as brick"
              : "Confirm"
            : a === "excluded"
              ? "Exclude"
              : "Reset to automatic"}
        </button>
      ))}
    </div>
  );
}

function ReviewLinks({ pairs, ctx }: { pairs: Pair[]; ctx: Context }) {
  if (!pairs.length) return null;
  return (
    <section className="panel brick-review">
      <h2>Review possible pairs</h2>
      <p>
        These sessions have a long or unknown transition. They stay out of both
        groups unless you link them.
      </p>
      {pairs.map((p) => (
        <div key={p.run} className="brick-pair">
          <div>
            <Session ctx={ctx} id={p.ride} />
            <small>
              {duration(ctx.sessions.get(p.ride)?.duration)} cycling
            </small>
          </div>
          <div>
            <b>
              {p.transition == null
                ? "Unknown gap"
                : duration(p.transition) + " gap"}
            </b>{" "}
            <ArrowRight size={14} />
          </div>
          <div>
            <Session ctx={ctx} id={p.run} />
            <small>{dist(ctx.sessions.get(p.run)?.distance)} running</small>
          </div>
          <Actions pair={p} ctx={ctx} />
        </div>
      ))}
    </section>
  );
}

function FilterPanel({
  value,
  set,
  temperature,
  temp,
  count,
  total,
}: {
  value: Filters;
  set: (v: Filters) => void;
  temperature: boolean;
  temp: (v: boolean) => void;
  count: number;
  total: number;
}) {
  const fields = {
    duration: "Ride time (min)",
    intensity: "Power (% FTP)",
    transition: "Transition (min)",
    distance: "Run distance (km)",
  };
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  const invalid =
    (value.from && value.to && value.from > value.to) ||
    keys.some((k) => {
      const [lo, hi] = value[k];
      return lo && hi && Number(lo) > Number(hi);
    });
  return (
    <section className="panel brick-filters">
      <div className="section-title">
        <h2>Explore bricks</h2>
        <div className="brick-actions">
          <button
            className="link"
            onClick={() =>
              set({
                ...value,
                duration: ["75", "105"],
                intensity: ["75", "85"],
              })
            }
          >
            Around 90 min at 80% FTP
          </button>
          <button
            className="link"
            onClick={() => {
              set(defaults);
              temp(false);
            }}
          >
            Reset filters
          </button>
        </div>
      </div>
      <div className="brick-fields">
        {(["from", "to"] as const).map((k) => (
          <label key={k}>
            {k === "from" ? "From" : "Through"}
            <input
              type="date"
              max={today()}
              value={value[k]}
              onChange={(e) => set({ ...value, [k]: e.target.value })}
            />
          </label>
        ))}
        {keys.map((k) => (
          <fieldset key={k}>
            <legend>{fields[k]}</legend>
            <div>
              {(["Min", "Max"] as const).map((text, i) => (
                <input
                  key={text}
                  type="number"
                  step="any"
                  min={0}
                  placeholder={text}
                  aria-label={fields[k] + " " + text}
                  value={value[k][i]}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (Number(v) < 0) return;
                    set({
                      ...value,
                      [k]: i === 0 ? [v, value[k][1]] : [value[k][0], v],
                    });
                  }}
                />
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <div className="brick-filter-note">
        <label>
          <input
            type="checkbox"
            checked={temperature}
            onChange={(e) => temp(e.target.checked)}
          />{" "}
          Match run temperature within the same 10 °C band
        </label>
        <span>
          {count} of {total} bricks
        </span>
      </div>
      {invalid && (
        <p role="alert">
          Choose a start or minimum no greater than its end or maximum.
        </p>
      )}
      {(value.intensity[0] || value.intensity[1]) && (
        <small>
          Only rides with reliable power and a prior FTP estimate qualify.
        </small>
      )}
    </section>
  );
}

function Evidence({
  row,
  ctx,
  temperature,
}: {
  row: Row;
  ctx: Context;
  temperature: boolean;
}) {
  const measures: [string, Measure | null, boolean][] = [
    [
      row.pace
        ? "Pace · " + row.pace.band + "–<" + (row.pace.band + 5) + " bpm"
        : "Pace at similar HR",
      row.pace,
      false,
    ],
    [
      row.pulse
        ? "HR · " +
          clock(row.pulse.band) +
          "–<" +
          clock(row.pulse.band + 10) +
          " /km"
        : "HR at similar pace",
      row.pulse,
      true,
    ],
    ...row.splits.map((s, i): [string, Measure, boolean] => [
      "Kilometre " + (i + 1),
      s,
      false,
    ]),
  ];
  return (
    <div className="brick-detail">
      <div className="brick-actions">
        <Session ctx={ctx} id={row.ride} />
        <ArrowRight size={14} />
        <Session ctx={ctx} id={row.run} />
        <a className="link" href={"#timeline/running?end=" + row.day}>
          Timeline <ArrowUpRight />
        </a>
      </div>
      <p>
        {row.condition}
        {temperature &&
          (row.temp == null
            ? " · Temperature unavailable"
            : " · " + row.temp + "–<" + (row.temp + 10) + " °C")}{" "}
        ·{" "}
        {row.transition == null
          ? "Transition unavailable"
          : clock(row.transition) + " transition"}
      </p>
      <p>
        {row.power == null
          ? "No reliable average power"
          : num(row.power, " W", 1) + " average"}{" "}
        ·{" "}
        {row.ftp == null
          ? "No prior FTP estimate"
          : num(row.ftp, " W", 1) + " pre-ride FTP"}
        {row.source && (
          <>
            {" "}
            · <Session ctx={ctx} id={row.source} />
          </>
        )}
      </p>
      {row.reason && <p>{row.reason}</p>}
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Measure</th>
              <th>Standalone</th>
              <th>Brick</th>
              <th>Difference</th>
              <th>Reference runs</th>
            </tr>
          </thead>
          <tbody>
            {measures.map(([title, m, hr]) => {
              const fmt = (value?: number | null) =>
                hr ? num(value, " bpm", 1) : clock(value);
              return (
                <tr key={title}>
                  <td>{title}</td>
                  <td>{fmt(m?.baseline)}</td>
                  <td>{fmt(m?.value)}</td>
                  <td>{signed(m?.difference, hr ? " bpm" : " s/km")}</td>
                  <td>
                    {m?.days ? (
                      <details>
                        <summary>
                          {m.days} {m.days === 1 ? "day" : "days"}
                        </summary>
                        {m.ids.map((id) => (
                          <Session key={id} id={id} ctx={ctx} />
                        ))}
                      </details>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Actions pair={row} ctx={ctx} />
    </div>
  );
}

function Coverage({
  data,
  ctx,
  empty,
}: {
  data: Report;
  ctx: Context;
  empty: boolean;
}) {
  const c = data.coverage;
  return (
    <section className="panel brick-coverage">
      <h2>{empty ? "Building your comparison" : "Data coverage"}</h2>
      {empty && (
        <p>
          No active bike-to-run pair yet. Record a multisport workout or start
          your run within 30 minutes of finishing a ride. Short runs can still
          contribute opening splits.
        </p>
      )}
      <div className="metrics">
        <Metric
          name="Rides"
          value={c.rides}
          hint={c.power + " with reliable power"}
        />
        <Metric
          name="Ride intensity"
          value={c.intensity}
          hint="Power and pre-ride FTP"
        />
        <Metric
          name="Runs"
          value={c.runs}
          hint={c.standalone + " standalone"}
        />
        <Metric
          name="Reference runs"
          value={c.steady}
          hint="With steady effort data"
        />
      </div>
      {data.standalone.length > 0 && (
        <details open={empty || undefined}>
          <summary>Standalone runs · All dates</summary>
          <div className="tablewrap brick-baseline">
            <table>
              <thead>
                <tr>
                  <th>Run</th>
                  <th>First km</th>
                  <th>Type and terrain</th>
                  <th>Steady HR bands (bpm)</th>
                </tr>
              </thead>
              <tbody>
                {data.standalone.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Session id={r.id} ctx={ctx} />
                    </td>
                    <td>{clock(r.first)}</td>
                    <td>{r.condition}</td>
                    <td>
                      {r.bands.map((n) => n + "–<" + (n + 5)).join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

export default function Bricks({
  activities,
  open,
  reload,
}: Pick<View, "activities" | "open"> & { reload: () => Promise<void> }) {
  const [temperature, temp] = useState(false),
    [filter, setFilter] = useState(defaults);
  const [manual, showManual] = useState(false),
    [busy, saving] = useState(false),
    [failure, fail] = useState("");
  const [selected, select] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const sessions = useMemo(
    () => new Map(activities.map((a) => [a.id, a])),
    [activities],
  );
  const { data, error } = useLocalData<Report>(
    "bricks?temperature=" + temperature,
    activities,
  );
  const ctx: Context = {
    sessions,
    open,
    busy,
    decide: async (p, action) => {
      fail("");
      saving(true);
      try {
        await api("bricks/link", "PUT", { run: p.run, ride: p.ride, action });
        showManual(false);
        select("");
        await reload();
      } catch (e) {
        fail((e as Error).message);
      } finally {
        saving(false);
      }
    },
  };
  const all = data ? rowsFor(data, sessions) : [];
  const rows = all.filter((r) => matches(r, filter));
  const excluded = data?.pairs.filter((p) => p.status === "excluded") ?? [];
  function show(id: string) {
    select(id);
    requestAnimationFrame(() =>
      list.current
        ?.querySelector("[aria-expanded=true]")
        ?.scrollIntoView({ block: "center" }),
    );
  }
  return (
    <div className="progress-workspace bricks">
      <div className="pagehead">
        <div className="brick-title">
          <Bike />
          <div>
            <h1>Brick analysis</h1>
            <p>How does your run change after cycling?</p>
          </div>
        </div>
        <div className="brick-actions">
          <a className="link" href="#cycling">
            Cycling
          </a>
          <a className="link" href="#running">
            Running
          </a>
          <button
            className="primary"
            disabled={!data?.options.length || busy}
            onClick={() => {
              fail("");
              showManual(true);
            }}
          >
            <Link2 /> Link sessions
          </button>
        </div>
      </div>
      {failure && !manual && <p role="alert">{failure}</p>}
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Matching rides and runs…</p>
      ) : (
        <>
          <ReviewLinks
            pairs={data.pairs.filter((p) => p.status === "review")}
            ctx={ctx}
          />
          {!!excluded.length && (
            <details className="panel brick-excluded">
              <summary>Excluded pairs · {excluded.length}</summary>
              {excluded.map((p) => (
                <div className="brick-pair" key={p.run}>
                  <Session ctx={ctx} id={p.ride} />
                  <ArrowRight size={14} />
                  <Session ctx={ctx} id={p.run} />
                  <Actions pair={p} ctx={ctx} />
                </div>
              ))}
            </details>
          )}
          {!!all.length && (
            <>
              <FilterPanel
                value={filter}
                set={setFilter}
                temperature={temperature}
                temp={temp}
                count={rows.length}
                total={all.length}
              />
              {!rows.length ? (
                <div className="reading">
                  No bricks match these filters.{" "}
                  <button
                    className="link"
                    onClick={() => {
                      setFilter(defaults);
                      temp(false);
                    }}
                  >
                    Show all
                  </button>
                </div>
              ) : (
                <>
                  <div className="brick-actions">
                    <Explain
                      focus={brickFocus(
                        filter,
                        temperature,
                        all.at(-1)!.day,
                        today(),
                      )}
                    />
                    {selected && rows.some((r) => r.run === selected) && (
                      <Explain
                        label="Explain selected brick"
                        focus={brickFocus(
                          filter,
                          temperature,
                          all.at(-1)!.day,
                          today(),
                          selected,
                        )}
                      />
                    )}
                  </div>
                  <BrickCharts rows={rows} filters={filter} select={show} />
                  <div ref={list} className="panel brick-list">
                    <div className="section-title">
                      <h2>Individual bricks</h2>
                      <span>Open a pair for its source runs and splits</span>
                    </div>
                    {rows.map((r) => (
                      <div key={r.run}>
                        <button
                          className="brick-row"
                          aria-expanded={r.run === selected}
                          onClick={() =>
                            select(r.run === selected ? "" : r.run)
                          }
                        >
                          <span>
                            <b>{full(r.day)}</b>
                            <small>{status[r.status]}</small>
                          </span>
                          <span>
                            {duration(r.rideSeconds)} ride
                            <small>
                              {r.intensity == null
                                ? "FTP % unavailable"
                                : num(r.intensity, "% FTP", 1)}
                            </small>
                          </span>
                          <span>
                            {dist(r.distance)} run
                            <small>
                              {r.transition == null
                                ? "Unknown gap"
                                : duration(r.transition) + " transition"}
                            </small>
                          </span>
                          <span>
                            <b>
                              {r.pace?.difference == null
                                ? "No match"
                                : signed(r.pace.difference)}
                            </b>
                            <small>{r.pace?.days ?? 0} reference days</small>
                          </span>
                          <span>{r.run === selected ? "−" : "+"}</span>
                        </button>
                        {r.run === selected && (
                          <Evidence
                            row={r}
                            ctx={ctx}
                            temperature={temperature}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          <Coverage data={data} ctx={ctx} empty={!all.length} />
          {!data.options.length && (
            <small>
              Link sessions becomes available when a ride precedes a run by up
              to 24 hours.
            </small>
          )}
          <details className="panel brick-method">
            <summary>How sessions and efforts match</summary>
            <p>
              Consecutive bike and run legs in one multisport recording count
              automatically. Separate workouts need a known gap of 0–30 minutes.
              We use elapsed ride time including stops. Longer or uncertain gaps
              up to three hours appear for review. Local links survive sync.
            </p>
            <p>
              For each brick, the reference is the median of at least three
              standalone dates in the previous 12 weeks with the same run type
              and climb band. Temperature matching requires a recorded value on
              both runs. Standalone runs exclude multisport recordings, excluded
              pairs, and runs within three hours of other training.
            </p>
            <p>
              Steady comparisons use near-level five-minute blocks after minute
              ten, or steady indoor blocks. We select the 5 bpm band or 10 s/km
              pace band covering the most reference days. The kilometre chart
              compares the same split from the start without matching heart
              rate. A pause or recording gap stops the splits.
            </p>
            <p>
              Ride intensity divides time-weighted watts by 95% of the best
              prior continuous 20-minute power in the 90-day window. We require
              90% timer coverage and count recorded zeros. Today's manual
              override and the brick ride itself never set this reference.
            </p>
            <p>
              Dates and duration filters apply to bricks. Reference runs may
              precede your chosen range. Route, weather, training intent and
              other factors may differ. These comparisons cannot establish
              cause.
            </p>
          </details>
          {manual && (
            <ManualLink
              options={data.options}
              close={() => showManual(false)}
              ctx={ctx}
              error={failure}
            />
          )}
        </>
      )}
    </div>
  );
}
