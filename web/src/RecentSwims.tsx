import { useState } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { dateText, label, num } from "./model";
import {
  clockRange,
  metres,
  setGroups,
  setTone,
  setTones,
  swimPace,
  type Swim,
  type SwimData,
  type SwimSet,
} from "./swimData";

const count = (n: number, word: string) => n + " " + word + (n > 1 ? "s" : "");

function describe({ distance, stroke, pace, rest }: SwimSet) {
  return [
    metres(distance),
    stroke && label(stroke),
    pace != null && swimPace(pace),
    rest != null && clockRange([rest]) + " rest",
  ]
    .filter(Boolean)
    .join(" · ");
}

function Sets({ sets }: { sets: SwimSet[] }) {
  return (
    <ol>
      {setGroups(sets).map((group, i) => {
        const { distance, stroke } = group[0];
        const pace = clockRange(group.map((s) => s.pace));
        const rest = clockRange(group.map((s) => s.rest));
        return (
          <li key={i}>
            <i className={"swim-block " + setTone(group[0])} />
            <b>
              {group.length > 1 && group.length + " × "}
              {metres(distance)}
            </b>
            <span>{stroke ? label(stroke) : "Unknown stroke"}</span>
            <span>
              {pace ? pace + " /100 m" : "Pace unknown"}
              {pace && group.some((s) => s.doubtful) && " *"}
            </span>
            <small>{rest && "Rest " + rest}</small>
          </li>
        );
      })}
    </ol>
  );
}

function SwimRow({
  swim,
  scale,
  open,
}: {
  swim: Swim;
  scale: number;
  open: (ids: string[]) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { sets } = swim;
  const long = sets.filter((s) => setTone(s) === "long").length;
  const total = sets.reduce((sum, s) => sum + (s.distance ?? 0), 0);
  return (
    <div className="swim-row">
      <button
        aria-expanded={expanded}
        disabled={!sets.length}
        onClick={() => setExpanded(!expanded)}
      >
        <span>
          <b>{dateText(swim.day)}</b>
          <small>
            {num(swim.pool, " m pool")} · {metres(swim.distance)}
          </small>
        </span>
        {sets.length ? (
          <span
            className="swim-strip"
            aria-hidden
            style={{ width: (100 * total) / scale + "%" }}
          >
            {sets.map((s, i) => (
              <i
                key={i}
                className={"swim-block " + setTone(s)}
                style={{
                  width: (100 * (s.distance ?? 0)) / (total || 1) + "%",
                }}
                title={describe(s)}
              />
            ))}
          </span>
        ) : (
          <small className="swim-strip">No set details recorded</small>
        )}
        <span>
          <b>{metres(swim.longest)}</b>
          <small>
            {long ? count(long, "set") + " of 200 m+" : "longest freestyle"}
          </small>
        </span>
        <ChevronDown />
      </button>
      {expanded && (
        <div className="swim-sets">
          <Sets sets={sets} />
          {sets.some((s) => s.doubtful) && (
            <small>
              * Leaves out sets with a length in under 60% of your usual time.
              The watch probably missed a turn.
            </small>
          )}
          <button className="link" onClick={() => open([swim.id])}>
            Open swim <ArrowUpRight />
          </button>
        </div>
      )}
    </div>
  );
}

export function RecentSwims({
  data,
  open,
}: {
  data: SwimData;
  open: (ids: string[]) => void;
}) {
  const [all, setAll] = useState(false);
  const { swims, target, longest } = data;
  if (!swims.length) return null;
  const shown = all ? swims : swims.slice(0, 8);
  const scale = Math.max(
    target ?? 0,
    ...shown.map((s) => s.sets.reduce((sum, x) => sum + (x.distance ?? 0), 0)),
    1,
  );
  return (
    <section className="panel recent-swims">
      <div className="section-title">
        <div>
          <h2>How your swims were built</h2>
          <p>
            Each block is one set without a stop. The wider it is, the further
            you swam. Select a day to see paces and rests.
          </p>
        </div>
        {longest && (
          <button className="link" onClick={() => open([longest.id])}>
            Longest freestyle {metres(longest.value)} · {dateText(longest.day)}{" "}
            <ArrowUpRight />
          </button>
        )}
      </div>
      <div className="chart-key">
        {setTones.map(({ key, name }) => (
          <span key={key}>
            <i className={"swim-block " + key} />
            {name}
          </span>
        ))}
      </div>
      {target != null && (
        <div className="swim-row swim-goal">
          <div>
            <span>
              <b>Goal</b>
              <small>Without a stop</small>
            </span>
            <span
              className="swim-strip"
              style={{ width: (100 * target) / scale + "%" }}
            >
              <i className="swim-block" style={{ width: "100%" }} />
            </span>
            <span>
              <b>{metres(target)}</b>
              <small>longest freestyle</small>
            </span>
          </div>
        </div>
      )}
      {shown.map((swim) => (
        <SwimRow key={swim.id} swim={swim} scale={scale} open={open} />
      ))}
      {swims.length > 8 && (
        <button className="link" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${swims.length} swims`}
        </button>
      )}
    </section>
  );
}
