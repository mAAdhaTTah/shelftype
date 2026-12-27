/**
 * Date arithmetic for periodic types (daily, weekly and so on). Pure apart
 * from the moment factory it is handed.
 */
import type { Periodicity, Relation, TypeDef } from "./schema";
import { ValueError } from "./values";

/** The subset of moment.js used here. */
export interface MomentLike {
  format(format: string): string;
  isValid(): boolean;
  clone(): MomentLike;
  startOf(unit: string): MomentLike;
  valueOf(): number;
}
export type MomentFactory = (
  input?: string,
  format?: string,
  strict?: boolean,
) => MomentLike;

export const PERIODS: Record<Periodicity, { unit: string; format: string }> = {
  daily: { unit: "day", format: "YYYY-MM-DD" },
  weekly: { unit: "week", format: "gggg-[W]ww" },
  monthly: { unit: "month", format: "YYYY-MM" },
  quarterly: { unit: "quarter", format: "YYYY-[Q]Q" },
  yearly: { unit: "year", format: "YYYY" },
};

/** The periodicity a containing-period relation points at. */
export const RELATION_PERIOD: Partial<Record<Relation, Periodicity>> = {
  week: "weekly",
  month: "monthly",
  quarter: "quarterly",
  year: "yearly",
};

/**
 * The start of the period a given date falls in. The date is strict
 * `YYYY-MM-DD`; anything else is an error naming the `date` option.
 */
export function periodStart(
  moment: MomentFactory,
  raw: string,
  periodicity: Periodicity,
): MomentLike {
  const date = moment(raw, "YYYY-MM-DD", true);
  if (!date.isValid()) {
    throw new ValueError(
      `date: expected a date as YYYY-MM-DD, got "${raw}". Any date in the note's period will do.`,
    );
  }
  return date.startOf(PERIODS[periodicity].unit);
}

export interface Neighbours {
  previous?: string;
  next?: string;
}

/**
 * Among note names in the same folder, find the nearest earlier and later
 * periods that exist. Names that do not parse in the format are skipped.
 */
export function findNeighbours(
  moment: MomentFactory,
  name: string,
  names: Iterable<string>,
  format: string,
): Neighbours {
  const self = moment(name, format, true);
  if (!self.isValid()) return {};
  const at = self.valueOf();
  let previous: { name: string; at: number } | undefined;
  let next: { name: string; at: number } | undefined;
  for (const other of names) {
    if (other === name) continue;
    const parsed = moment(other, format, true);
    if (!parsed.isValid()) continue;
    const t = parsed.valueOf();
    if (t < at && (!previous || t > previous.at))
      previous = { name: other, at: t };
    if (t > at && (!next || t < next.at)) next = { name: other, at: t };
  }
  const out: Neighbours = {};
  if (previous) out.previous = previous.name;
  if (next) out.next = next.name;
  return out;
}

/**
 * Whether creating a note whose name is taken gives back the note that is
 * there instead of failing: only for a periodic note made as its type alone,
 * as Calendar opens today's note. Adding other types would change that
 * note, so a collision then stays an error, as it does for any other type.
 */
export function reusesExisting(
  primary: Pick<TypeDef, "periodic">,
  added: readonly unknown[],
): boolean {
  return primary.periodic !== undefined && added.length === 0;
}
