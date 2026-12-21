import type { Activity } from "./model";

export type FtpPoint = {
  x: number;
  watts: number | null;
  source?: Activity;
};

// Use the last estimate of each ride day. Its best effort may predate the
// selected range, so resolve the source before applying the range filter.
export function ftpTimeline(
  rides: Activity[],
  windowDays: number,
  from: string,
  to: string,
) {
  const sources = new Map(rides.map((r) => [r.id, r]));
  const eligible = rides
    .filter(
      (r) =>
        r.sport === "cycling" && r.start >= from && r.start.slice(0, 10) <= to,
    )
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  const unpowered = eligible.filter((r) => r.noPower).length;
  const efforts = eligible.filter(
    (r) => r.power20 != null && r.ftpEstimate != null,
  );
  const daily = new Map<string, Activity>();
  for (const ride of efforts) daily.set(ride.start.slice(0, 10), ride);
  const points: FtpPoint[] = [];
  let expires = 0;
  for (const [day, ride] of daily) {
    const source = sources.get(ride.ftpSourceId!);
    if (!source) continue;
    const x = Date.parse(day);
    // Expiration alone provides no new measurement or evidence of a decline.
    if (expires && x >= expires)
      points.push({ x: (points.at(-1)!.x + x) / 2, watts: null });
    points.push({ x, watts: ride.ftpEstimate!, source });
    expires = Date.parse(source.start.slice(0, 10)) + windowDays * 86400000;
  }
  return { efforts, points, unpowered, total: eligible.length };
}
