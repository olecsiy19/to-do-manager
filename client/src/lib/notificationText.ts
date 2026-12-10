import type { Notification, NotificationType } from "@/lib/wsMessages";

export interface NotificationCounts {
  overdue: number;
  dueSoon: number;
}

export function countsOf(items: Notification[]): NotificationCounts {
  let overdue = 0;
  let dueSoon = 0;
  for (const item of items) {
    if (item.type === "overdue") overdue += 1;
    else dueSoon += 1;
  }
  return { overdue, dueSoon };
}

/** "You have 2 overdue and 1 due soon tasks". Zero parts are left out. */
export function summaryMessage(counts: NotificationCounts): string {
  const parts: string[] = [];
  if (counts.overdue > 0) parts.push(`${counts.overdue} overdue`);
  if (counts.dueSoon > 0) parts.push(`${counts.dueSoon} due soon`);
  const total = counts.overdue + counts.dueSoon;
  const noun = total === 1 ? "task" : "tasks";
  return `You have ${parts.join(" and ")} ${noun}`;
}

export function typeLabel(type: NotificationType): string {
  return type === "overdue" ? "Overdue" : "Due soon";
}
