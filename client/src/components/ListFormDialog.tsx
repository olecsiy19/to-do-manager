import { useId, useState, type ChangeEvent, type FormEvent } from "react";
import type { List } from "@/api/types";
import { ApiError } from "@/api/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateList, useRenameList } from "@/hooks/useLists";

export type ListFormTarget = { mode: "create" } | { mode: "rename"; list: List };

const NAME_MAX_LENGTH = 100;

/** Validates an already trimmed name. Returns the message to show, or null when valid. */
export function validateListName(trimmed: string): string | null {
  if (trimmed.length === 0) return "Name is required";
  if (trimmed.length > NAME_MAX_LENGTH) {
    return `Name must be at most ${NAME_MAX_LENGTH} characters`;
  }
  return null;
}

interface ListFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: ListFormTarget;
  onCreated: (list: List) => void;
}

/** Create and rename share this dialog. */
export function ListFormDialog({ open, onOpenChange, target, onCreated }: ListFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Popup content unmounts when closed, so every opening starts with fresh input state. */}
        <ListForm target={target} onOpenChange={onOpenChange} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  );
}

interface ListFormProps {
  target: ListFormTarget;
  onOpenChange: (open: boolean) => void;
  onCreated: (list: List) => void;
}

function ListForm({ target, onOpenChange, onCreated }: ListFormProps) {
  const [name, setName] = useState(target.mode === "rename" ? target.list.name : "");
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();
  const createList = useCreateList();
  const renameList = useRenameList();
  const pending = createList.isPending || renameList.isPending;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const trimmed = name.trim();
    const validation = validateListName(trimmed);
    if (validation) {
      setError(validation);
      return;
    }
    if (target.mode === "rename" && trimmed === target.list.name) {
      onOpenChange(false);
      return;
    }

    try {
      if (target.mode === "create") {
        const created = await createList.mutateAsync(trimmed);
        onOpenChange(false);
        onCreated(created);
      } else {
        await renameList.mutateAsync({ id: target.list.id, name: trimmed });
        onOpenChange(false);
      }
    } catch (err) {
      // Other errors are already toasted by the hook. Validation errors belong under the field.
      if (err instanceof ApiError && err.code === "validation_error") {
        setError(err.fields?.name ?? err.message);
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{target.mode === "rename" ? "Rename list" : "Create list"}</DialogTitle>
      </DialogHeader>

      <div className="flex flex-col gap-2">
        <Label htmlFor={inputId}>Name</Label>
        <Input
          id={inputId}
          value={name}
          autoFocus
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            setName(event.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        {error ? (
          <p id={errorId} className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
