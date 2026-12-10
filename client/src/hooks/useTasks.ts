import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import {
  createTask,
  deleteTask,
  fetchTasks,
  updateTask,
  updateTaskStatus,
  type TaskFilters,
  type TaskInput,
} from "@/api/tasks";
import type { Task, TaskStatus } from "@/api/types";
import { LISTS_QUERY_KEY } from "@/hooks/useLists";
import { useNotificationsRefresh } from "@/lib/NotificationsProvider";

/**
 * Prefix of every tasks query for one list, one entry per filter state. Use it to
 * read, write or invalidate all filter variants at once.
 */
export function tasksQueryKey(listId: number) {
  return ["tasks", listId] as const;
}

export function useTasks(listId: number, filters: TaskFilters) {
  return useQuery<Task[], ApiError>({
    queryKey: [...tasksQueryKey(listId), filters],
    queryFn: () => fetchTasks(listId, filters),
    // Keep the rows on screen while a new filter loads, so the list doesn't flash to
    // skeletons. Rows from another list are never shown.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === listId ? keepPreviousData(previousData) : undefined,
    retry: false,
  });
}

/** Validation errors are shown next to the form field, so they get no toast. */
function reportError(error: ApiError) {
  if (error.code === "validation_error") return;
  toast.error(error.message || "Something went wrong");
}

/** Create and delete change the sidebar's task count, so the lists are refreshed too. */
function refreshAfterChange(queryClient: QueryClient, listId: number) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: tasksQueryKey(listId) }),
    queryClient.invalidateQueries({ queryKey: LISTS_QUERY_KEY }),
  ]);
}

export function useCreateTask(listId: number) {
  const queryClient = useQueryClient();
  const refreshNotifications = useNotificationsRefresh();
  return useMutation<Task, ApiError, TaskInput>({
    mutationFn: (input) => createTask(listId, input),
    onSuccess: async () => {
      await refreshAfterChange(queryClient, listId);
      refreshNotifications();
      toast.success("Task created");
    },
    onError: reportError,
  });
}

export function useUpdateTask(listId: number) {
  const queryClient = useQueryClient();
  const refreshNotifications = useNotificationsRefresh();
  return useMutation<Task, ApiError, { id: number; patch: Partial<TaskInput> }>({
    mutationFn: ({ id, patch }) => updateTask(id, patch),
    onSuccess: async () => {
      await refreshAfterChange(queryClient, listId);
      refreshNotifications();
      toast.success("Task updated");
    },
    onError: async (error) => {
      if (error.status === 404) {
        // Gone on the server: refresh the tasks; the dialog closes itself.
        await queryClient.invalidateQueries({ queryKey: tasksQueryKey(listId) });
        toast("Task no longer exists");
        return;
      }
      reportError(error);
    },
  });
}

export function useDeleteTask(listId: number) {
  const queryClient = useQueryClient();
  const refreshNotifications = useNotificationsRefresh();
  return useMutation<void, ApiError, number>({
    mutationFn: deleteTask,
    onSuccess: async () => {
      await refreshAfterChange(queryClient, listId);
      refreshNotifications();
      toast.success("Task deleted");
    },
    onError: async (error) => {
      if (error.status === 404) {
        await refreshAfterChange(queryClient, listId);
        toast("Task no longer exists");
        return;
      }
      reportError(error);
    },
  });
}

interface StatusVariables {
  id: number;
  status: TaskStatus;
}

interface StatusContext {
  /** Every cached filter variant of the list, as it was before the change. */
  previous: [QueryKey, Task[] | undefined][];
}

function withStatus(tasks: Task[] | undefined, id: number, status: TaskStatus): Task[] | undefined {
  return tasks?.map((task) => (task.id === id ? { ...task, status } : task));
}

/**
 * Quick status change. Every cached filter variant of the list is patched before the
 * request is sent, and all of them are refetched when the request settles either way.
 */
export function useUpdateTaskStatus(listId: number) {
  const queryClient = useQueryClient();
  const refreshNotifications = useNotificationsRefresh();
  const key = tasksQueryKey(listId);

  return useMutation<Task, ApiError, StatusVariables, StatusContext>({
    mutationFn: ({ id, status }) => updateTaskStatus(id, status),
    onSuccess: () => refreshNotifications(),
    onMutate: async ({ id, status }) => {
      // Stop an in-flight refetch from overwriting the optimistic value.
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueriesData<Task[]>({ queryKey: key });
      queryClient.setQueriesData<Task[]>({ queryKey: key }, (tasks) =>
        withStatus(tasks, id, status),
      );
      return { previous };
    },
    onError: (_error, { id }, context) => {
      // Roll back only this task in each variant. Restoring the whole snapshot would
      // also undo other quick changes that are still in flight.
      for (const [queryKey, snapshot] of context?.previous ?? []) {
        const previousTask = snapshot?.find((task) => task.id === id);
        if (previousTask) {
          queryClient.setQueryData<Task[]>(queryKey, (tasks) =>
            withStatus(tasks, id, previousTask.status),
          );
        }
      }
      toast.error("Couldn't update status");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}
