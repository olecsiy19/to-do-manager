import { useMatch, useNavigate } from "react-router-dom";
import { ApiError } from "@/api/client";
import type { List } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDeleteList } from "@/hooks/useLists";

interface DeleteListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: List;
}

function cascadeMessage(taskCount: number): string {
  if (taskCount === 0) return "This list is empty.";
  const noun = taskCount === 1 ? "task" : "tasks";
  return `This will also permanently delete ${taskCount} ${noun} in this list.`;
}

export function DeleteListDialog({ open, onOpenChange, list }: DeleteListDialogProps) {
  const navigate = useNavigate();
  const openListId = useMatch("/lists/:listId")?.params.listId;
  const deleteList = useDeleteList();

  async function handleDelete() {
    try {
      await deleteList.mutateAsync(list.id);
    } catch (err) {
      // 404: already deleted elsewhere. The hook refreshes the lists and shows a toast.
      if (err instanceof ApiError && err.status === 404) onOpenChange(false);
      return;
    }
    onOpenChange(false);
    if (openListId === String(list.id)) navigate("/");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{`Delete "${list.name}"?`}</DialogTitle>
          <DialogDescription>{cascadeMessage(list.taskCount)}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={deleteList.isPending}
          >
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={deleteList.isPending}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
