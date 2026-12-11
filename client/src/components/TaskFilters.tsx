import { FilterX, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { TaskFilters as TaskFilterState } from "@/api/tasks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { hasActiveFilters } from "@/lib/taskFilters";

const SEARCH_DEBOUNCE_MS = 300;

interface Option<T extends string> {
  value: T;
  label: string;
}

const STATUS_OPTIONS: Option<TaskFilterState["status"]>[] = [
  { value: "all", label: "All statuses" },
  { value: "todo", label: "To Do" },
  { value: "in_progress", label: "In Progress" },
  { value: "done", label: "Done" },
];

const PRIORITY_OPTIONS: Option<TaskFilterState["priority"]>[] = [
  { value: "all", label: "All priorities" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

const DUE_OPTIONS: Option<TaskFilterState["due"]>[] = [
  { value: "all", label: "All dates" },
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Today" },
  { value: "next7", label: "Next 7 days" },
];

function optionLabel<T extends string>(options: Option<T>[], value: T): string {
  return options.find((option) => option.value === value)?.label ?? value;
}

/** Returns the option's value when `value` is one of the options, otherwise undefined. */
function optionValue<T extends string>(options: Option<T>[], value: string | null): T | undefined {
  return options.find((option) => option.value === value)?.value;
}

interface TaskFiltersProps {
  /** The filters as the URL has them. */
  filters: TaskFilterState;
  /** Called with the whole next state. The page writes it to the URL. */
  onChange: (next: TaskFilterState) => void;
  /** Called by the "Clear filters" button. The page resets the URL and bumps resetToken. */
  onClear: () => void;
  /** Changes each time the page clears the filters, so the search box empties too. */
  resetToken: number;
}

/** Search box and the status, priority and due filters above a list's tasks. */
export function TaskFilters({ filters, onChange, onClear, resetToken }: TaskFiltersProps) {
  // The search box keeps its own text so typing never waits for the URL. The URL gets
  // the text after a pause in typing.
  const [text, setText] = useState(filters.q);
  const debouncedText = useDebouncedValue(text, SEARCH_DEBOUNCE_MS);
  const wrapperRef = useRef<HTMLDivElement>(null);
  // The search text this box last synced with the URL. It tells a change from outside
  // (Back, forward) apart from the change this box just wrote.
  const syncedQ = useRef(filters.q);

  // The URL changed from outside (Back, forward): show it in the box.
  useEffect(() => {
    if (filters.q === syncedQ.current) return;
    syncedQ.current = filters.q;
    setText(filters.q);
  }, [filters.q]);

  // The user stopped typing: write the trimmed text to the URL.
  useEffect(() => {
    const next = debouncedText.trim();
    if (next === filters.q) return;
    syncedQ.current = next;
    onChange({ ...filters, q: next });
  }, [debouncedText]);

  // The page cleared the filters (the empty state's button or this component's button).
  useEffect(() => {
    if (resetToken === 0) return;
    syncedQ.current = "";
    setText("");
    wrapperRef.current?.querySelector("input")?.focus();
  }, [resetToken]);

  function clearText() {
    setText("");
    wrapperRef.current?.querySelector("input")?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape" && text !== "") {
      event.preventDefault();
      setText("");
    }
  }

  const canClear = hasActiveFilters(filters) || text !== "";

  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center">
      <div ref={wrapperRef} className="relative min-w-0 md:flex-1">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          aria-label="Search tasks"
          placeholder="Search tasks..."
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          className="pr-8 pl-8 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {text === "" ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Clear search"
            onClick={clearText}
            className="absolute top-1/2 right-1 -translate-y-1/2"
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:flex md:shrink-0">
        <Select
          value={filters.status}
          onValueChange={(value) => {
            const next = optionValue(STATUS_OPTIONS, value);
            if (next) onChange({ ...filters, status: next });
          }}
        >
          <SelectTrigger aria-label="Filter by status" className="w-full md:w-auto">
            <span>{optionLabel(STATUS_OPTIONS, filters.status)}</span>
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.priority}
          onValueChange={(value) => {
            const next = optionValue(PRIORITY_OPTIONS, value);
            if (next) onChange({ ...filters, priority: next });
          }}
        >
          <SelectTrigger aria-label="Filter by priority" className="w-full md:w-auto">
            <span>{optionLabel(PRIORITY_OPTIONS, filters.priority)}</span>
          </SelectTrigger>
          <SelectContent>
            {PRIORITY_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.due}
          onValueChange={(value) => {
            const next = optionValue(DUE_OPTIONS, value);
            if (next) onChange({ ...filters, due: next });
          }}
        >
          <SelectTrigger aria-label="Filter by due date" className="w-full md:w-auto">
            <span>{optionLabel(DUE_OPTIONS, filters.due)}</span>
          </SelectTrigger>
          <SelectContent>
            {DUE_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Clear filters"
        title="Clear filters"
        disabled={!canClear}
        onClick={onClear}
        className="self-start md:shrink-0 md:self-auto"
      >
        <FilterX aria-hidden="true" />
      </Button>
    </div>
  );
}
