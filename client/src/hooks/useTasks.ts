import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { fetchTasks, updateTaskStatus } from "@/api/tasks";
import type { Task, TaskStatus } from "@/api/types";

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
