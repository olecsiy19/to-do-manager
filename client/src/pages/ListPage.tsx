import { useMemo, useState, type ReactNode } from "react";
import { CircleAlert, ListChecks, Plus, Search, SearchX } from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError } from "@/api/client";
import type { List, Task } from "@/api/types";
import { DeleteTaskDialog } from "@/components/DeleteTaskDialog";
import { EmptyState } from "@/components/EmptyState";
import { ListsLoadError } from "@/components/ListsLoadError";
import { TaskFilters } from "@/components/TaskFilters";
import { TaskFormDialog, type TaskFormTarget } from "@/components/TaskFormDialog";
import { TaskRow } from "@/components/TaskRow";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLists } from "@/hooks/useLists";
import { useTasks, useUpdateTaskStatus } from "@/hooks/useTasks";
import { todayUtc } from "@/lib/dates";
import {
  DEFAULT_FILTERS,
  hasActiveFilters,
  parseFilters,
  serializeFilters,
} from "@/lib/taskFilters";
import { cn } from "@/lib/utils";

const POSITIVE_INTEGER = /^[1-9]\d*$/;
const SKELETON_ROWS = [0, 1, 2, 3, 4];

function ListNotFound() {
  const navigate = useNavigate();
  return (
    <EmptyState
      icon={SearchX}
      title="List not found"
      hint="It may have been deleted."
      action={
        <Button variant="outline" onClick={() => navigate("/")}>
          Go to all lists
        </Button>
      }
    />
  );
}

/** Main area on "/lists/:listId". Shows the list's tasks and lets the user change their status. */
export function ListPage() {
  const { listId = "" } = useParams();
  const lists = useLists();

  // Wait for the lists before deciding the id is unknown, so a refresh never flashes "not found".
  if (lists.isPending) return null;
  if (lists.isError) {
    return <ListsLoadError onRetry={() => void lists.refetch()} retrying={lists.isFetching} />;
  }

  const list = POSITIVE_INTEGER.test(listId)
    ? (lists.data ?? []).find((item) => item.id === Number(listId))
    : undefined;

  if (!list) return <ListNotFound />;

  // Keyed by list, so the search box and the dialogs start fresh on every list.
  return <ListContent key={list.id} list={list} />;
}

function ListContent({ list }: { list: List }) {
  // Search and filters live in the URL, so a refresh keeps them.
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const filtersActive = hasActiveFilters(filters);
  // Bumped on "Clear filters" so the search box empties even when the URL already had no text.
  const [resetToken, setResetToken] = useState(0);

  const tasks = useTasks(list.id, filters);
  const updateStatus = useUpdateTaskStatus(list.id);
  const today = todayUtc();
  // One create/edit dialog and one delete dialog for the whole page, not one per row.
  // Targets are kept after close so the dialogs don't change while they animate out.
  const [formOpen, setFormOpen] = useState(false);
  const [formTarget, setFormTarget] = useState<TaskFormTarget>({ mode: "create", listId: list.id });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);

  // Replace, not push: Back should not step through every filter change.
  function writeFilters(next: typeof filters) {
    setSearchParams(serializeFilters(next), { replace: true });
  }

  function clearFilters() {
    setSearchParams(serializeFilters(DEFAULT_FILTERS), { replace: true });
    setResetToken((token) => token + 1);
  }

  function openCreate() {
    setFormTarget({ mode: "create", listId: list.id });
    setFormOpen(true);
  }

  function openEdit(task: Task) {
    setFormTarget({ mode: "edit", task });
    setFormOpen(true);
  }

  function openDelete(task: Task) {
    setDeleteTarget(task);
    setDeleteOpen(true);
  }

  // The list was deleted or belongs to someone else since the lists were loaded.
  if (tasks.error instanceof ApiError && tasks.error.status === 404) return <ListNotFound />;

  let body: ReactNode;
  if (tasks.isPending) {
    body = (
      <ul role="status" aria-label="Loading tasks" className="flex flex-col gap-3">
        {SKELETON_ROWS.map((row) => (
          <li key={row} className="flex flex-col gap-3 rounded-lg border border-border p-4">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-5 w-32" />
          </li>
        ))}
      </ul>
    );
  } else if (tasks.isError) {
    body = (
      <EmptyState
        icon={CircleAlert}
        title="Couldn't load tasks"
        hint="Check your connection, then try again."
        action={
          <Button variant="outline" onClick={() => void tasks.refetch()} disabled={tasks.isFetching}>
            Retry
          </Button>
        }
      />
    );
  } else if (tasks.data.length === 0) {
    // With filters on, "no tasks" would be misleading: the list may have tasks that
    // don't match. Decide by the filters, not by the result length.
    body = filtersActive ? (
      <EmptyState
        icon={Search}
        title="No matching tasks"
        hint="Try a different search or clear the filters"
        action={
          <Button variant="outline" onClick={clearFilters}>
            Clear filters
          </Button>
        }
      />
    ) : (
      <EmptyState
        icon={ListChecks}
        title="No tasks yet"
        hint="Tasks you add to this list will appear here"
        action={
          <Button variant="outline" onClick={openCreate}>
            <Plus aria-hidden="true" />
            New task
          </Button>
        }
      />
    );
  } else {
    body = (
      // Dimmed while a new filter loads and the previous rows are still shown.
      <ul
        className={cn("flex flex-col gap-3", tasks.isFetching && tasks.isPlaceholderData && "opacity-70")}
      >
        {tasks.data.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            today={today}
            onStatusChange={(status) => updateStatus.mutate({ id: task.id, status })}
            onEdit={() => openEdit(task)}
            onDelete={() => openDelete(task)}
          />
        ))}
      </ul>
    );
  }

  const count = tasks.data?.length;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="min-w-0 text-2xl font-semibold break-words text-foreground">{list.name}</h1>
          {count === undefined ? null : (
            <p className="text-sm text-muted-foreground">
              {filtersActive
                ? `${count} of ${list.taskCount} tasks`
                : `${count} ${count === 1 ? "task" : "tasks"}`}
            </p>
          )}
        </div>
        <Button onClick={openCreate}>
          <Plus aria-hidden="true" />
          New task
        </Button>
      </header>
      <TaskFilters
        filters={filters}
        onChange={writeFilters}
        onClear={clearFilters}
        resetToken={resetToken}
      />
      {body}

      <TaskFormDialog open={formOpen} onOpenChange={setFormOpen} target={formTarget} />
      {deleteTarget ? (
        <DeleteTaskDialog open={deleteOpen} onOpenChange={setDeleteOpen} task={deleteTarget} />
      ) : null}
    </div>
  );
}
