import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogContent } from "@/components/ui/dialog";

describe("DialogContent", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the overlay and close button without ref warnings", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <Dialog open>
        <DialogContent>Body</DialogContent>
      </Dialog>
    );

    expect(document.querySelector('[data-slot="dialog-overlay"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();

    const refWarnings = consoleError.mock.calls.filter((args) =>
      String(args[0]).includes("Function components cannot be given refs")
    );
    expect(refWarnings).toHaveLength(0);
  });
});
