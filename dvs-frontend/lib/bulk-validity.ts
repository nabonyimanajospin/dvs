/**
 * How long the documents in a batch stay valid. One choice for the whole batch, set at the Preview step,
 * before "Generate". After it ends, verification shows "Expired" instead of "Valid".
 *
 * Three ways to say it: never expires, until a date, or after a period the person types (for example 18 months
 * or 4 years). The server checks the result again: it must be in the future and within 50 years.
 */
export type ValidityUnit = "months" | "years";

export type Validity =
  | { mode: "never" }
  | { mode: "date"; date: string } // YYYY-MM-DD, the last day it is valid
  | { mode: "after"; amount: number; unit: ValidityUnit };

export const NEVER_EXPIRES: Validity = { mode: "never" };
export const MAX_MONTHS = 600; // 50 years

function endOfDay(date: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day, 23, 59, 59);
}

/** Add months without spilling into the next one (31 January plus one month is 28 or 29 February). */
function addMonths(from: Date, months: number): Date {
  const end = new Date(from);
  const day = end.getDate();
  end.setDate(1);
  end.setMonth(end.getMonth() + months);
  const lastDay = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
  end.setDate(Math.min(day, lastDay));
  return end;
}

function monthsOf(validity: { amount: number; unit: ValidityUnit }): number {
  return validity.unit === "years" ? validity.amount * 12 : validity.amount;
}

/** What to tell the person when their choice cannot be used, or null when it is fine. */
export function validityProblem(validity: Validity, now: Date = new Date()): string | null {
  if (validity.mode === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(validity.date)) return "Choose the last day the documents stay valid.";
    if (endOfDay(validity.date).getTime() <= now.getTime()) return "That day has already passed. Choose a day in the future.";
    if (endOfDay(validity.date).getTime() > addMonths(now, MAX_MONTHS).getTime()) return "Choose a day within the next 50 years.";
  }
  if (validity.mode === "after") {
    if (!Number.isInteger(validity.amount) || validity.amount < 1) return "Type a whole number of months or years, 1 or more.";
    if (monthsOf(validity) > MAX_MONTHS) return "Documents can stay valid for 50 years at most.";
  }
  return null;
}

/** The moment sent to the server, or null for "never expires". */
export function validityToIso(validity: Validity, now: Date = new Date()): string | null {
  if (validityProblem(validity, now)) return null;
  if (validity.mode === "date") return endOfDay(validity.date).toISOString();
  if (validity.mode === "after") return addMonths(now, monthsOf(validity)).toISOString();
  return null;
}

export function describeValidity(validity: Validity, now: Date = new Date()): string {
  if (validity.mode === "never") return "never expires";
  const iso = validityToIso(validity, now);
  if (!iso) return "no valid end date chosen yet";
  const day = new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  if (validity.mode === "after") {
    const unit = validity.unit === "years" ? "year" : "month";
    return `is valid for ${validity.amount} ${unit}${validity.amount === 1 ? "" : "s"}, until ${day}`;
  }
  return `is valid until ${day}`;
}
