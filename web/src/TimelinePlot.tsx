import { useMemo, useRef, useState, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { dateText } from "./model";
import {
  countDays,
  dayIndex,
  offset,
  plot,
  selection,
  type Lane,
  type Selection,
  type Span,
} from "./timelineData";
import { fullDay, spanLabel } from "./Reading";

function Trace({ lane, index }: { lane: Lane; index: number }) {
  const graph = useMemo(() => plot(lane), [lane]);
  const v = lane.values[index];
  const bars = lane.kind === "bars";
  const x = ((index + 0.5) * 100) / lane.values.length;
  return (
    <div className="time-lane">
      <div className="lane-info">
        <span>
          <i style={{ background: lane.color }} />
          {lane.name}
        </span>
        <strong>{v == null ? "—" : lane.fmt(v)}</strong>
        {graph && (
          <small>
            {graph.min === graph.max
              ? "Constant"
              : lane.fmt(graph.min) + " – " + lane.fmt(graph.max)}
          </small>
        )}
      </div>
      <div className="lane-plot">
        {graph ? (
          <>
            <svg
              viewBox="0 0 1000 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d={graph.path}
                stroke={lane.color}
                fill="none"
                strokeLinejoin="round"
                vectorEffect={bars ? undefined : "non-scaling-stroke"}
                strokeWidth={
                  bars ? Math.min(42, 730 / lane.values.length) : 1.8
                }
              />
              <path
                d={graph.dots}
                stroke={lane.color}
                fill="none"
                strokeLinecap="round"
                strokeWidth={lane.kind === "points" ? 6 : 3}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {v != null && (
              <i
                className="lane-dot"
                style={{
                  left: x + "%",
                  top: graph.y(v) + "%",
                  background: lane.color,
                }}
              />
            )}
          </>
        ) : (
          <small>No readings</small>
        )}
      </div>
    </div>
  );
}

type Props = {
  lanes: Lane[];
  days: string[];
  pinned: string;
  pin: (day: string) => void;
  selected?: Selection;
  compare: (s: Selection) => void;
};

export function TimelinePlot({
  lanes,
  days,
  pinned,
  pin,
  selected,
  compare,
}: Props) {
  const [hover, setHover] = useState<string>();
  const [drag, setDrag] = useState<string>();
  const surface = useRef<HTMLDivElement>(null);
  const day = hover && days.includes(hover) ? hover : pinned;
  const index = days.indexOf(day);
  const x = ((index + 0.5) * 100) / days.length;
  const active = drag && drag !== day ? selection(drag, day) : selected;
  const start = days[0],
    end = days.at(-1)!;
  function highlight(span: Span) {
    if (span.to < start || span.from > end) return;
    const left = span.from < start ? 0 : days.indexOf(span.from);
    const right = span.to > end ? days.length : days.indexOf(span.to) + 1;
    return {
      left: (100 * left) / days.length + "%",
      width: (100 * (right - left)) / days.length + "%",
    };
  }
  const earlier =
    active &&
    highlight({
      from: active.previous,
      to: offset(active.previous, countDays(active) - 1),
    });
  const later = active && highlight(active);
  function at(e: PointerEvent<HTMLDivElement>) {
    const rect = surface.current!.getBoundingClientRect();
    return days[dayIndex((e.clientX - rect.left) / rect.width, days.length)];
  }
  function move(n: number) {
    setHover(undefined);
    pin(days[Math.max(0, Math.min(days.length - 1, days.indexOf(pinned) + n))]);
  }
  return (
    <div className="timeline-plot">
      <div className="time-ruler">
        <div className="time-day">
          <button
            className="icon"
            aria-label="Previous day"
            disabled={pinned === start}
            onClick={() => move(-1)}
          >
            <ChevronLeft />
          </button>
          <b>
            {dateText(day, { day: "numeric", month: "short", year: "2-digit" })}
          </b>
          <button
            className="icon"
            aria-label="Next day"
            disabled={pinned === end}
            onClick={() => move(1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="time-ticks">
          {(days.length < 5 ? [0, 1] : [0, 0.25, 0.5, 0.75, 1]).map((f) => (
            <span key={f}>
              {dateText(
                days[dayIndex(f, days.length)],
                days.length > 365
                  ? { month: "short", year: "2-digit" }
                  : undefined,
              )}
            </span>
          ))}
        </div>
      </div>
      <div className="time-rows">
        {lanes.map((lane) => (
          <Trace key={lane.key} lane={lane} index={index} />
        ))}
        <div
          ref={surface}
          className="time-surface"
          role="slider"
          tabIndex={0}
          aria-label="Inspect timeline date"
          aria-valuemin={1}
          aria-valuemax={days.length}
          aria-valuenow={index + 1}
          aria-valuetext={
            fullDay(day) +
            " · " +
            lanes
              .map(
                (l) =>
                  l.name +
                  " " +
                  (l.values[index] == null
                    ? "unavailable"
                    : l.fmt(l.values[index]!)),
              )
              .join(", ")
          }
          onKeyDown={(e) => {
            const steps: Record<string, number> = {
              ArrowLeft: -1,
              ArrowRight: 1,
              ArrowDown: -1,
              ArrowUp: 1,
              Home: -days.length,
              End: days.length,
              PageUp: 7,
              PageDown: -7,
            };
            if (Object.hasOwn(steps, e.key)) {
              e.preventDefault();
              move(steps[e.key]);
            }
          }}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag(at(e));
            setHover(at(e));
          }}
          onPointerMove={(e) => {
            if (e.isPrimary) setHover(at(e));
          }}
          onPointerLeave={() => {
            if (!drag) setHover(undefined);
          }}
          onPointerCancel={() => {
            setDrag(undefined);
            setHover(undefined);
          }}
          onPointerUp={(e) => {
            if (!drag || !e.isPrimary) return;
            const finish = at(e);
            if (finish !== drag) compare(selection(drag, finish));
            pin(finish);
            setDrag(undefined);
            setHover(undefined);
          }}
        >
          {earlier && <div className="time-earlier" style={earlier} />}
          {later && <div className="time-later" style={later} />}
          <div className="time-cursor" style={{ left: x + "%" }} />
        </div>
      </div>
      <div className="time-hint">
        <span>
          {drag && drag !== day
            ? spanLabel(selection(drag, day))
            : "Tap to pin a day. Drag across dates to compare periods."}
        </span>
        {active && (
          <span>
            {earlier && (
              <>
                <i className="time-earlier" /> Earlier{" "}
              </>
            )}
            <i className="time-later" /> Selected
          </span>
        )}
      </div>
    </div>
  );
}
