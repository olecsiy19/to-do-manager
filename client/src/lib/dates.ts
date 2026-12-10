import type { TaskStatus } from "@/api/types";

/*
 * Date helpers for due dates. Due dates are "YYYY-MM-DD" strings with no time or zone,
 * so everything here works on the year/month/day parts. Nothing parses a bare date
 * string with `new Date()`, which would shift it by the local timezone offset.
 */

export type DueTone = "overdue" | "today" | "soon" | "normal";

export interface DueLabel {
  text: string;
  tone: DueTone;
}

export interface Ymd {
  year: number;
  month: number;
  day: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const YMD_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
/** Due dates within this many days (after today) get the "soon" tone. */
const SOON_WITHIN_DAYS = 3;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return DAYS_IN_MONTH[month - 1];
}

/** Returns null for anything that is not a real calendar date in "YYYY-MM-DD" form. */
export function parseYmd(value: string): Ymd | null {
  const match = YMD_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/** True only for a real calendar date in "YYYY-MM-DD" form (leap years included). */
export function isValidYmd(value: string): boolean {
  return parseYmd(value) !== null;
}

/** Whole days since 1970-01-01. Used only for differences between two dates. */
function dayNumber({ year, month, day }: Ymd): number {
  return Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

/** Today's date in UTC as "YYYY-MM-DD", matching the server's rule. `now` is injectable for tests. */
export function todayUtc(now: Date = new Date()): string {
  const year = String(now.getUTCFullYear()).padStart(4, "0");
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** "2026-12-09" -> "Dec 9, 2026". Unparseable input is returned unchanged. */
export function formatDueDate(value: string): string {
  const ymd = parseYmd(value);
  if (!ymd) return value;
  return `${MONTHS[ymd.month - 1]} ${ymd.day}, ${ymd.year}`;
}

/**
 * The label and tone for a task's due date, relative to `today` (both "YYYY-MM-DD").
 * Returns null when the task has no due date. Done tasks always get the plain date.
 */
export function dueLabel(dueDate: string | null, status: TaskStatus, today: string): DueLabel | null {
  if (dueDate === null) return null;

  const due = parseYmd(dueDate);
  if (status === "done" || !due) {
    return { text: formatDueDate(dueDate), tone: "normal" };
  }

  const todayYmd = parseYmd(today);
  if (!todayYmd) throw new Error(`dueLabel: "today" must be YYYY-MM-DD, got "${today}"`);

  const diff = dayNumber(due) - dayNumber(todayYmd);
  if (diff < 0) {
    const late = -diff;
    return { text: `Overdue by ${late} ${late === 1 ? "day" : "days"}`, tone: "overdue" };
  }
  if (diff === 0) return { text: "Due today", tone: "today" };
  if (diff === 1) return { text: "Due tomorrow", tone: "soon" };
  if (diff <= SOON_WITHIN_DAYS) return { text: `Due in ${diff} days`, tone: "soon" };
  return { text: formatDueDate(dueDate), tone: "normal" };
}

/**
 * Label and tone for a notification's `daysUntilDue` (negative overdue, 0 today). Works on
 * the number the server sends, so no date string is parsed.
 */
export function dueLabelFromDays(daysUntilDue: number): DueLabel {
  if (daysUntilDue < 0) {
    const late = -daysUntilDue;
    return { text: `Overdue by ${late} ${late === 1 ? "day" : "days"}`, tone: "overdue" };
  }
  if (daysUntilDue === 0) return { text: "Due today", tone: "today" };
  if (daysUntilDue === 1) return { text: "Due tomorrow", tone: "soon" };
  const tone: DueTone = daysUntilDue <= SOON_WITHIN_DAYS ? "soon" : "normal";
  return { text: `Due in ${daysUntilDue} days`, tone };
}
