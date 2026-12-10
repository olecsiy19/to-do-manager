import { useState, type ReactNode } from "react";
import { CircleAlert, ListChecks, ListTodo, Plus, SearchX } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { ApiError } from "@/api/client";
import type { List, Task } from "@/api/types";
import { DeleteTaskDialog } from "@/components/DeleteTaskDialog";
import { EmptyState } from "@/components/EmptyState";
import { ListsLoadError } from "@/components/ListsLoadError";
import { TaskFormDialog, type TaskFormTarget } from "@/components/TaskFormDialog";
import { TaskRow } from "@/components/TaskRow";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLists } from "@/hooks/useLists";
import { useTasks, useUpdateTaskStatus } from "@/hooks/useTasks";
import { todayUtc } from "@/lib/dates";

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

  return <ListContent list={list} />;
}

function ListContent({ list }: { list: List }) {
  const tasks = useTasks(list.id);
  const updateStatus = useUpdateTaskStatus(list.id);
  const today = todayUtc();
  // One create/edit dialog and one delete dialog for the whole page, not one per row.
  // Targets are kept after close so the dialogs don't change while they animate out.
  const [formOpen, setFormOpen] = useState(false);
  const [formTarget, setFormTarget] = useState<TaskFormTarget>({ mode: "create", listId: list.id });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);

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
    body = (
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
      <ul className="flex flex-col gap-3">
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
              {count} {count === 1 ? "task" : "tasks"}
            </p>
          )}
        </div>
        <Button onClick={openCreate}>
          <Plus aria-hidden="true" />
          New task
        </Button>
      </header>
      {body}

      <TaskFormDialog open={formOpen} onOpenChange={setFormOpen} target={formTarget} />
      {deleteTarget ? (
        <DeleteTaskDialog open={deleteOpen} onOpenChange={setDeleteOpen} task={deleteTarget} />
      ) : null}
    </div>
  );
}
