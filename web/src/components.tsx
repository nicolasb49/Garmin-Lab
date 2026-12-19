import { useEffect, useRef, type ReactNode } from "react";
import {
  Bike,
  CalendarDays,
  Dumbbell,
  Activity as Pulse,
  Flag,
  ChevronRight,
  ChevronLeft,
  X,
  Plus,
  ArrowRight,
  ArrowLeft,
  Layers,
} from "lucide-react";
import {
  color,
  originLabel,
  dateText,
  duration,
  dist,
  pace,
  num,
  label,
  type Plan,
  type Activity,
  type View,
  create,
  today,
  plus,
} from "./model";

export function SportIcon({ sport }: { sport: string }) {
  if (sport === "running" || sport === "swimming")
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.85"
        aria-hidden="true"
      >
        {sport === "running" ? (
          <>
            <circle cx="15.5" cy="4" r="2" />
            <path d="m5 10 3-3 5.5 1L11 13l4 3 1 5m-3-12 3.5 3H21M9.5 16 7 19H2" />
          </>
        ) : (
          <>
            <circle cx="17.5" cy="9" r="2.25" />
            <path d="m4 13 7-5-3-4 5-1m-2 5 4 5M2 14c3 2 4 2 7 0 2 2 4 2 6 0 3 2 4 2 7 0M2 19c3 2 4 2 7 0 2 2 4 2 6 0 3 2 4 2 7 0" />
          </>
        )}
      </svg>
    );

  const Icon =
    (
      {
        cycling: Bike,
        strength: Dumbbell,
        triathlon: Flag,
        block: Layers,
      } as Record<string, typeof Pulse>
    )[sport] ?? Pulse;
  return <Icon size={20} aria-hidden="true" />;
}

export function Sport({ sport }: { sport: string }) {
  return (
    <span
      className="sport"
      title={label(sport)}
      style={{ color: color(sport), backgroundColor: color(sport) + "15" }}
    >
      <SportIcon sport={sport} />
    </span>
  );
}
export function Modal({
  close,
  children,
  wide = false,
}: {
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Details"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className={wide ? "wide" : ""}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialogbody">
        <button className="icon close" onClick={close} aria-label="Close">
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
export function Pager({
  text,
  onMove,
  reset,
}: {
  text: string;
  onMove: (v: number) => void;
  reset?: () => void;
}) {
  return (
    <div className="pager">
      {reset && (
        <button className="subtle" onClick={reset}>
          Today
        </button>
      )}
      <button
        aria-label="Previous period"
        className="icon"
        onClick={() => onMove(-1)}
      >
        <ChevronLeft />
      </button>
      <span className="period">{text}</span>
      <button
        aria-label="Next period"
        className="icon"
        onClick={() => onMove(1)}
      >
        <ChevronRight />
      </button>
    </div>
  );
}
export function Metric({
  name,
  value,
  hint,
}: {
  name: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="metric">
      <div>{name}</div>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  );
}
export function Blank({
  children,
  action,
  run,
}: {
  children: ReactNode;
  action?: string;
  run?: () => void;
}) {
  return (
    <div className="blank">
      <span>{children}</span>
      {action && (
        <button className="link" onClick={run}>
          <Plus />
          {action}
        </button>
      )}
    </div>
  );
}
export function PlanList({
  list,
  edit,
}: {
  list: Plan[];
  edit: (p: Plan) => void;
}) {
  return (
    <>
      {list.map((p) => (
        <button key={p.id} className="listrow" onClick={() => edit(p)}>
          <Sport
            sport={
              p.kind === "race"
                ? "triathlon"
                : p.kind === "block"
                  ? "block"
                  : p.sport
            }
          />
          <span className="min-w-0 flex-1">
            <b className="truncate block">{p.title}</b>
            <small>
              {dateText(p.day)} {p.end && " – " + dateText(p.end)} ·{" "}
              {p.kind === "workout"
                ? duration(p.duration)
                : p.kind === "race"
                  ? p.priority + " race"
                  : "Training block"}{" "}
              {p.goal && " · " + p.goal}
            </small>
          </span>
          <ChevronRight size={16} />
        </button>
      ))}
    </>
  );
}
export function ActivityTable({
  rows,
  open,
  selection,
  toggle,
  compact,
  sport,
}: {
  sport?: string;
  rows: Activity[];
  open: (a: Activity[]) => void;
  selection?: string[];
  compact?: boolean;
  toggle?: (id: string) => void;
}) {
  const strength = sport === "strength";
  const speed = compact && (sport === "swimming" || sport === "running");
  const power =
    compact && sport === "cycling" && rows.some((a) => a.power != null);
  return (
    <div className={"tablewrap activities" + (compact ? " compact" : "")}>
      <table>
        <thead>
          <tr>
            {selection && (
              <th>
                <span className="sr-only">Pick</span>
              </th>
            )}
            <th>Activity</th>
            <th>
              {speed
                ? sport === "swimming"
                  ? "Active pace"
                  : "Pace"
                : power
                  ? "Avg power"
                  : "Duration"}
            </th>
            <th className="distance">{strength ? "Sets" : "Distance"}</th>
            {!compact && (
              <>
                <th className="extra">{strength ? "Reps" : "Pace / speed"}</th>
                <th className="extra">Avg HR</th>
              </>
            )}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id} onClick={() => open([a])}>
              {selection && (
                <td onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={"Compare " + a.name}
                    checked={selection.includes(a.id)}
                    disabled={
                      selection.length >= 2 && !selection.includes(a.id)
                    }
                    onChange={() => toggle?.(a.id)}
                  />
                </td>
              )}
              <td>
                <button className="flex items-center gap-3 text-left">
                  <Sport sport={a.sport} />
                  <span className="min-w-0">
                    <b className="block truncate" title={a.name}>
                      {a.name}
                    </b>
                    <small>
                      {a.start.startsWith(today())
                        ? "Today"
                        : a.start.startsWith(plus(today(), -1))
                          ? "Yesterday"
                          : dateText(a.start, {
                              day: "numeric",
                              month: "short",
                              year:
                                a.start.slice(0, 4) === today().slice(0, 4)
                                  ? undefined
                                  : "numeric",
                            })}{" "}
                      · {a.start.slice(11, 16)}
                    </small>
                    {a.origin !== "garmin" && (
                      <small className="local-source">{originLabel(a)}</small>
                    )}
                  </span>
                </button>
              </td>
              <td>
                {speed
                  ? pace(a)
                  : power
                    ? num(a.power, " W")
                    : duration(a.duration)}
                {!compact && a.sport === "swimming" && (
                  <small>
                    {a.activeTime
                      ? duration(a.activeTime) + " active"
                      : "Active time unavailable"}
                  </small>
                )}
              </td>
              <td className="distance">
                {strength ? num(a.sets) : dist(a.distance)}
              </td>
              {!compact && (
                <>
                  <td className="extra">
                    {strength
                      ? num(a.reps)
                      : a.sport === "strength"
                        ? "—"
                        : pace(a)}
                    {a.sport === "swimming" && a.pace && (
                      <small>Swim pace</small>
                    )}
                  </td>
                  <td className="extra">{num(a.hr, " bpm")}</td>
                </>
              )}
              <td>
                <ChevronRight size={16} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export const grid = {
  stroke: "#e3e8f0",
  vertical: false,
  strokeDasharray: "3 4",
};
export const axis = {
  tick: { fill: "#64748b", fontSize: 11 },
  axisLine: false,
  tickLine: false,
  tickMargin: 10,
};
export const tooltip = {
  contentStyle: {
    background: "#ffffff",
    border: "1px solid #dfe5ee",
    borderRadius: 9,
    fontSize: 12,
  },
  cursor: { fill: "#236ae00a", stroke: "#a0aec0" },
};

export function BackToOverview() {
  return (
    <a className="link back" href="#overview">
      <ArrowLeft />
      Overview
    </a>
  );
}

export function SessionsAndPlans({
  activities,
  plans,
  open,
  edit,
  sport,
}: View & { sport?: string }) {
  const relevant = plans.filter(
    (p) =>
      p.day >= today() &&
      (!sport || p.sport === sport || p.sport === "triathlon"),
  );
  const upcoming = relevant.filter((p) => p.kind !== "race").slice(0, 3);
  upcoming.push(
    ...relevant.filter((p) => p.kind === "race").slice(0, 4 - upcoming.length),
  );
  upcoming.sort((a, b) => a.day.localeCompare(b.day));
  const recent = sport
    ? activities.filter((a) => a.sport === sport)
    : activities;
  return (
    <>
      <section className="panel recent">
        <div className="section-title">
          <h2>Recent activities</h2>
          <a
            className="link"
            href={sport ? "#activities/" + sport : "#activities"}
          >
            View all <ArrowRight />
          </a>
        </div>
        {recent.length ? (
          <ActivityTable
            compact
            sport={sport}
            rows={recent.slice(0, 4)}
            open={open}
          />
        ) : (
          <Blank>No recorded activities yet.</Blank>
        )}
      </section>
      <section className="panel upcoming">
        <div className="section-title">
          <h2>Upcoming</h2>
          <a className="link" href="#training">
            Calendar <ArrowRight />
          </a>
        </div>
        {upcoming.length ? (
          <PlanList list={upcoming} edit={edit} />
        ) : (
          <Blank>
            <CalendarDays size={26} />
            No upcoming plans
          </Blank>
        )}
        <div className="plan-actions">
          <button
            className="link"
            onClick={() =>
              edit({ ...create("block"), ...(sport && { sport }) })
            }
          >
            <Plus />
            Add block
          </button>
          <button
            className="link"
            onClick={() => edit({ ...create("race"), ...(sport && { sport }) })}
          >
            <Plus />
            Add race
          </button>
        </div>
      </section>
    </>
  );
}
