import { useState } from "react";
import { LogOut, Menu } from "lucide-react";
import { Outlet, useNavigate } from "react-router-dom";
import type { List } from "@/api/types";
import { DeleteListDialog } from "@/components/DeleteListDialog";
import { ListFormDialog, type ListFormTarget } from "@/components/ListFormDialog";
import { ListsSidebar } from "@/components/ListsSidebar";
import { NotificationBell } from "@/components/NotificationBell";
import { NotificationsPanel } from "@/components/NotificationsPanel";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useLogout, useMe } from "@/hooks/useAuth";

/** What the layout hands to its child routes through <Outlet context>. */
export interface AppShellOutletContext {
  openCreateList: () => void;
}

function initialsOf(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase());
  return letters.join("") || "?";
}

function UserAvatar({ name, src }: { name: string; src: string | null }) {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setFailed(true)}
        className="size-8 rounded-full object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-8 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground"
    >
      {initialsOf(name)}
    </span>
  );
}

/**
 * Signed-in layout: header, lists sidebar (fixed on md and up, Sheet below md) and the
 * main area where child routes render. The create, rename and delete dialogs live here so
 * they can be opened from the sidebar and from the empty main area alike.
 */
export function AppShell() {
  const user = useMe().data;
  const logout = useLogout();
  const navigate = useNavigate();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formTarget, setFormTarget] = useState<ListFormTarget>({ mode: "create" });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<List | null>(null);

  if (!user) return null;

  const openCreate = () => {
    setFormTarget({ mode: "create" });
    setFormOpen(true);
  };
  const openRename = (list: List) => {
    setFormTarget({ mode: "rename", list });
    setFormOpen(true);
  };
  const openDelete = (list: List) => {
    setDeleteTarget(list);
    setDeleteOpen(true);
  };
  const closeSheet = () => setSheetOpen(false);

  const sidebarHandlers = { onCreate: openCreate, onRename: openRename, onDelete: openDelete };
  const outletContext: AppShellOutletContext = { openCreateList: openCreate };

  return (
    <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
      <div className="flex h-screen flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <SheetTrigger
              aria-label="Open lists"
              className={buttonVariants({
                variant: "ghost",
                size: "icon",
                className: "md:hidden",
              })}
            >
              <Menu aria-hidden="true" />
            </SheetTrigger>
            <span className="truncate text-lg font-semibold text-foreground">To-Do Manager</span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <NotificationBell />
            <DropdownMenu>
              <DropdownMenuTrigger
                className={buttonVariants({
                  variant: "ghost",
                  className: "h-auto gap-2 rounded-full py-1 pr-3 pl-1",
                })}
              >
                <UserAvatar name={user.displayName} src={user.avatarUrl} />
                <span className="max-w-40 truncate text-sm font-medium text-foreground">
                  {user.displayName}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={logout.isPending} onClick={() => logout.mutate()}>
                  <LogOut aria-hidden="true" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <aside aria-label="Lists" className="hidden w-70 shrink-0 border-r border-border md:flex">
            <ListsSidebar {...sidebarHandlers} />
          </aside>

          <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-4xl px-4 py-6 md:px-6">
              <Outlet context={outletContext} />
            </div>
          </main>
        </div>

        <SheetContent side="left">
          <SheetTitle className="sr-only">Lists</SheetTitle>
          <ListsSidebar {...sidebarHandlers} onNavigate={closeSheet} />
        </SheetContent>

        <NotificationsPanel />

        <ListFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          target={formTarget}
          onCreated={(list) => {
            navigate(`/lists/${list.id}`);
            closeSheet();
          }}
        />
        {deleteTarget ? (
          <DeleteListDialog open={deleteOpen} onOpenChange={setDeleteOpen} list={deleteTarget} />
        ) : null}
      </div>
    </Sheet>
  );
}
