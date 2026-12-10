import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { Ellipsis, ListTodo, Pencil, Plus, Trash2 } from "lucide-react";
import type { List } from "@/api/types";
import { EmptyState } from "@/components/EmptyState";
import { ListsLoadError } from "@/components/ListsLoadError";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useLists } from "@/hooks/useLists";

interface ListsSidebarProps {
  onCreate: () => void;
  onRename: (list: List) => void;
  onDelete: (list: List) => void;
  /** Called when a list link is chosen. The mobile Sheet uses it to close itself. */
  onNavigate?: () => void;
}

const SKELETON_ROWS = [0, 1, 2, 3];

/** Shared by the desktop column and the mobile Sheet. Dialogs live in AppShell. */
export function ListsSidebar({ onCreate, onRename, onDelete, onNavigate }: ListsSidebarProps) {
  const lists = useLists();
  const items = lists.data ?? [];

  let body: ReactNode;
  if (lists.isPending) {
    body = (
      <div role="status" aria-label="Loading lists" className="flex flex-col gap-2">
        {SKELETON_ROWS.map((row) => (
          <Skeleton key={row} className="h-8 w-full" />
        ))}
      </div>
    );
  } else if (lists.isError) {
    body = <ListsLoadError onRetry={() => void lists.refetch()} retrying={lists.isFetching} />;
  } else if (items.length === 0) {
    body = (
      <EmptyState
        icon={ListTodo}
        title="No lists yet"
        hint="Create one to get started."
        action={
          <Button variant="outline" size="sm" onClick={onCreate}>
            <Plus aria-hidden="true" />
            New list
          </Button>
        }
      />
    );
  } else {
    body = (
      <ul className="flex flex-col gap-1">
        {items.map((list) => (
          <li key={list.id} className="group flex items-center gap-1">
            <NavLink
              to={`/lists/${list.id}`}
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isActive ? "bg-primary/10 font-medium text-primary" : "text-foreground hover:bg-muted"
                }`
              }
            >
              <span title={list.name} className="min-w-0 flex-1 truncate">
                {list.name}
              </span>
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums">
                {list.taskCount}
              </span>
            </NavLink>

            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={`Actions for ${list.name}`}
                className={buttonVariants({
                  variant: "ghost",
                  size: "icon-sm",
                  className:
                    "opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 aria-expanded:opacity-100",
                })}
              >
                <Ellipsis aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onRename(list)}>
                  <Pencil aria-hidden="true" />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={() => onDelete(list)}>
                  <Trash2 aria-hidden="true" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-3 p-4">
      {/* pr-10 on mobile keeps the Sheet's close button clear of "New list". */}
      <div className="flex items-center justify-between gap-2 pr-10 md:pr-0">
        <h2 className="text-sm font-semibold text-foreground">Lists</h2>
        <Button variant="outline" size="sm" onClick={onCreate}>
          <Plus aria-hidden="true" />
          New list
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
    </div>
  );
}
