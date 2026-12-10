import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import {
  createTask,
  deleteTask,
  fetchTasks,
  updateTask,
  updateTaskStatus,
  type TaskInput,
} from "@/api/tasks";
import type { Task, TaskStatus } from "@/api/types";
import { LISTS_QUERY_KEY } from "@/hooks/useLists";

export function tasksQueryKey(listId: number) {
  return ["tasks", listId] as const;
}

export function useTasks(listId: number) {
  return useQuery<Task[], ApiError>({
    queryKey: tasksQueryKey(listId),
    queryFn: () => fetchTasks(listId),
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
  return useMutation<Task, ApiError, TaskInput>({
    mutationFn: (input) => createTask(listId, input),
    onSuccess: async () => {
      await refreshAfterChange(queryClient, listId);
      toast.success("Task created");
    },
    onError: reportError,
  });
}

export function useUpdateTask(listId: number) {
  const queryClient = useQueryClient();
  return useMutation<Task, ApiError, { id: number; patch: Partial<TaskInput> }>({
    mutationFn: ({ id, patch }) => updateTask(id, patch),
    onSuccess: async () => {
      await refreshAfterChange(queryClient, listId);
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
  return useMutation<void, ApiError, number>({
    mutationFn: deleteTask,
    onSuccess: async () => {
      await refreshAfterChange(queryClient, listId);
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
  previous: Task[] | undefined;
}

function withStatus(tasks: Task[] | undefined, id: number, status: TaskStatus): Task[] | undefined {
  return tasks?.map((task) => (task.id === id ? { ...task, status } : task));
}

/**
 * Quick status change. The cache is patched before the request is sent, and the
 * list is refetched when the request settles either way.
 */
export function useUpdateTaskStatus(listId: number) {
  const queryClient = useQueryClient();
  const key = tasksQueryKey(listId);

  return useMutation<Task, ApiError, StatusVariables, StatusContext>({
    mutationFn: ({ id, status }) => updateTaskStatus(id, status),
    onMutate: async ({ id, status }) => {
      // Stop an in-flight refetch from overwriting the optimistic value.
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<Task[]>(key);
      queryClient.setQueryData<Task[]>(key, (tasks) => withStatus(tasks, id, status));
      return { previous };
    },
    onError: (_error, { id }, context) => {
      // Roll back only this task. Restoring the whole snapshot would also undo
      // other quick changes that are still in flight.
      const previousTask = context?.previous?.find((task) => task.id === id);
      if (previousTask) {
        queryClient.setQueryData<Task[]>(key, (tasks) =>
          withStatus(tasks, id, previousTask.status),
        );
      }
      toast.error("Couldn't update status");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}
