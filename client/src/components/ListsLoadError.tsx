import { CircleAlert } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";

interface ListsLoadErrorProps {
  onRetry: () => void;
  retrying: boolean;
}

export function ListsLoadError({ onRetry, retrying }: ListsLoadErrorProps) {
  return (
    <EmptyState
      icon={CircleAlert}
      title="Couldn't load lists"
      hint="Check your connection, then try again."
      action={
        <Button variant="outline" onClick={onRetry} disabled={retrying}>
          Retry
        </Button>
      }
    />
  );
}
