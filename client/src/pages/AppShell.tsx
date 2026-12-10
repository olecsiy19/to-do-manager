import { useState } from "react";
import { ListTodo, LogOut } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLogout, useMe } from "@/hooks/useAuth";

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

// Placeholder shell: header with the account menu and an empty body. Later tasks replace the body.
export function AppShell() {
  const user = useMe().data;
  const logout = useLogout();

  if (!user) return null;

  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-4 px-4 md:px-6">
          <span className="text-lg font-semibold text-foreground">To-Do Manager</span>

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

      <main className="mx-auto max-w-4xl px-4 py-6 md:px-6">
        <EmptyState
          icon={ListTodo}
          title="Your lists will appear here"
          hint="Lists and tasks you create will show up on this page."
        />
      </main>
    </div>
  );
}
