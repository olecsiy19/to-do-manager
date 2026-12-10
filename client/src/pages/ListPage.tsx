import { ListTodo, SearchX } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { EmptyState } from "@/components/EmptyState";
import { ListsLoadError } from "@/components/ListsLoadError";
import { Button } from "@/components/ui/button";
import { useLists } from "@/hooks/useLists";

const POSITIVE_INTEGER = /^[1-9]\d*$/;

/** Main area on "/lists/:listId". Tasks are added in a later task. */
export function ListPage() {
  const { listId = "" } = useParams();
  const navigate = useNavigate();
  const lists = useLists();

  // Wait for the lists before deciding the id is unknown, so a refresh never flashes "not found".
  if (lists.isPending) return null;
  if (lists.isError) {
    return <ListsLoadError onRetry={() => void lists.refetch()} retrying={lists.isFetching} />;
  }

  const list = POSITIVE_INTEGER.test(listId)
    ? (lists.data ?? []).find((item) => item.id === Number(listId))
    : undefined;

  if (!list) {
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

  return (
    <div className="flex flex-col gap-6">
      <h1 className="min-w-0 text-2xl font-semibold break-words text-foreground">{list.name}</h1>
      <EmptyState
        icon={ListTodo}
        title="Tasks will appear here"
        hint="Tasks you add to this list will show up here."
      />
    </div>
  );
}
