import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { createList, deleteList, fetchLists, renameList } from "@/api/lists";
import type { List } from "@/api/types";
import { useNotificationsRefresh } from "@/lib/NotificationsProvider";

export const LISTS_QUERY_KEY = ["lists"] as const;

export function useLists() {
  return useQuery<List[]>({
    queryKey: LISTS_QUERY_KEY,
    queryFn: fetchLists,
    retry: false,
  });
}

/** Validation errors are shown next to the form field, so they get no toast. */
function reportError(error: ApiError) {
  if (error.code === "validation_error") return;
  toast.error(error.message || "Something went wrong");
}

// Mutations await the list refetch before their own callbacks run, so the UI never
// navigates to a list that is not in the cache yet.

export function useCreateList() {
  const queryClient = useQueryClient();
  return useMutation<List, ApiError, string>({
    mutationFn: createList,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: LISTS_QUERY_KEY });
      toast.success("List created");
    },
    onError: reportError,
  });
}

export function useRenameList() {
  const queryClient = useQueryClient();
  return useMutation<List, ApiError, { id: number; name: string }>({
    mutationFn: ({ id, name }) => renameList(id, name),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: LISTS_QUERY_KEY });
      toast.success("List renamed");
    },
    onError: reportError,
  });
}

export function useDeleteList() {
  const queryClient = useQueryClient();
  const refreshNotifications = useNotificationsRefresh();
  return useMutation<void, ApiError, number>({
    mutationFn: deleteList,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: LISTS_QUERY_KEY });
      // Deleting a list also deletes its tasks, so the bell may change.
      refreshNotifications();
      toast.success("List deleted");
    },
    onError: async (error) => {
      if (error.status === 404) {
        // Already gone on the server: refresh the lists and close without an error.
        await queryClient.invalidateQueries({ queryKey: LISTS_QUERY_KEY });
        toast("This list was already deleted.");
        return;
      }
      reportError(error);
    },
  });
}
