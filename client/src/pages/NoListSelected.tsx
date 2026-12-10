import { ListTodo, Plus } from "lucide-react";
import { useOutletContext } from "react-router-dom";
import { EmptyState } from "@/components/EmptyState";
import { ListsLoadError } from "@/components/ListsLoadError";
import { Button } from "@/components/ui/button";
import { useLists } from "@/hooks/useLists";
import type { AppShellOutletContext } from "@/pages/AppShell";

/** Main area on "/", when no list is open. */
export function NoListSelected() {
  const lists = useLists();
  const { openCreateList } = useOutletContext<AppShellOutletContext>();

  if (lists.isPending) return null;
  if (lists.isError) {
    return <ListsLoadError onRetry={() => void lists.refetch()} retrying={lists.isFetching} />;
  }
  if ((lists.data ?? []).length === 0) {
    return (
      <EmptyState
        icon={ListTodo}
        title="No lists yet"
        hint="Create a list to start adding tasks"
        action={
          <Button onClick={openCreateList}>
            <Plus aria-hidden="true" />
            New list
          </Button>
        }
      />
    );
  }
  return <EmptyState icon={ListTodo} title="Select a list" hint="Choose a list from the sidebar" />;
}
