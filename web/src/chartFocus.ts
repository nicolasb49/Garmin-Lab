import type { Filters } from "./brickData";
export function brickFocus(
  filters: Filters,
  temperature: boolean,
  first: string,
  last: string,
  run = "",
) {
  const range = (parts: string[]) =>
    parts.map((v) => (v === "" ? null : Number(v)));
  return {
    topic: "bricks",
    start: filters.from || first,
    end: filters.to || last,
    filters: {
      run,
      temperature,
      duration: range(filters.duration),
      distance: range(filters.distance),
      intensity: range(filters.intensity),
      transition: range(filters.transition),
    },
  };
}
export function eventFocus(url: string) {
  const [path, search] = url.split("?");
  const p = new URLSearchParams(search);
  const group = p.get("group");
  return {
    topic: group ? "performance" : "training",
    sport: path.split("/")[1] || "",
    benchmark: group ? JSON.parse(group) : null,
    start: p.get("from") ?? undefined,
    end: p.get("end") ?? undefined,
    previous: p.get("previous") ?? undefined,
    lanes: p.get("lanes")?.split(","),
    all_sports: p.get("scope") !== "sport",
  };
}
