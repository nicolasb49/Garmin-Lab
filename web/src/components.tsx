import { useEffect, useRef, type ReactNode } from "react";
import {
  Waves,
  Bike,
  Footprints,
  Dumbbell,
  Activity as Pulse,
  Flag,
  ChevronRight,
  ChevronLeft,
  X,
  Plus,
  ArrowUpRight,
  Layers,
} from "lucide-react";
import {
  color,
  dateText,
  duration,
  dist,
  pace,
  num,
  label,
  type Plan,
  type Activity,
} from "./model";

export function Sport({ sport }: { sport: string }) {
  const Icon =
    (
      {
        running: Footprints,
        swimming: Waves,
        cycling: Bike,
        strength: Dumbbell,
        triathlon: Flag,
        block: Layers,
      } as Record<string, typeof Pulse>
    )[sport] ?? Pulse;
  return (
    <span
      className="sport"
      title={label(sport)}
      style={{ color: color(sport), backgroundColor: color(sport) + "15" }}
    >
      <Icon size={18} />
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
      onCancel={close}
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
    <div className="flex items-center gap-1">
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
}: {
  rows: Activity[];
  open: (a: Activity[]) => void;
  selection?: string[];
  toggle?: (id: string) => void;
}) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {selection && <th>Pick</th>}
            <th>Session</th>
            <th>Time</th>
            <th>Distance</th>
            <th>Pace / speed</th>
            <th>Avg HR</th>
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
                    <b className="block truncate">{a.name}</b>
                    <small>
                      {dateText(a.start, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}{" "}
                      · {a.start.slice(11, 16)}
                    </small>
                  </span>
                </button>
              </td>
              <td>
                {duration(a.duration)}
                {a.sport === "swimming" && (
                  <small>
                    {a.activeTime
                      ? duration(a.activeTime) + " active"
                      : "Active time unavailable"}
                  </small>
                )}
              </td>
              <td>{dist(a.distance)}</td>
              <td>
                {pace(a)}
                {a.sport === "swimming" && a.pace && <small>Swim pace</small>}
              </td>
              <td>{num(a.hr, " bpm")}</td>
              <td>
                <ArrowUpRight size={15} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export const grid = {
  stroke: "#2d3235",
  vertical: false,
  strokeDasharray: "3 4",
};
export const axis = {
  tick: { fill: "#939da3", fontSize: 11 },
  axisLine: false,
  tickLine: false,
  tickMargin: 10,
};
export const tooltip = {
  contentStyle: {
    background: "#202527",
    border: "1px solid #41464a",
    borderRadius: 9,
    fontSize: 12,
  },
  cursor: { fill: "#ffffff06", stroke: "#687076" },
};
