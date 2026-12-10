import { describe, expect, it } from "vitest";
import { countsOf, summaryMessage } from "@/lib/notificationText";
import type { Notification } from "@/lib/wsMessages";

describe("summaryMessage", () => {
  it("lists both parts and uses the plural noun", () => {
    expect(summaryMessage({ overdue: 2, dueSoon: 1 })).toBe("You have 2 overdue and 1 due soon tasks");
  });

  it("omits a zero part", () => {
    expect(summaryMessage({ overdue: 1, dueSoon: 0 })).toBe("You have 1 overdue task");
    expect(summaryMessage({ overdue: 0, dueSoon: 3 })).toBe("You have 3 due soon tasks");
  });

  it("uses the singular noun for one task", () => {
    expect(summaryMessage({ overdue: 0, dueSoon: 1 })).toBe("You have 1 due soon task");
  });
});

describe("countsOf", () => {
  it("counts items by type", () => {
    const item = (type: Notification["type"]): Notification => ({
      id: type,
      type,
      taskId: 1,
      listId: 1,
      listName: "Home",
      title: "Task",
      dueDate: "2026-12-07",
      daysUntilDue: 0,
    });
    expect(countsOf([item("overdue"), item("due_soon"), item("due_soon")])).toEqual({
      overdue: 1,
      dueSoon: 2,
    });
  });
});
