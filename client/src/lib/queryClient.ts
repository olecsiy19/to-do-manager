import { QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { ME_QUERY_KEY } from "@/hooks/useAuth";

export function createQueryClient(): QueryClient {
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      // Any query that gets a 401 means the session is gone: treat the user as logged out.
      onError: (error) => {
        if (error instanceof ApiError && error.status === 401) {
          queryClient.setQueryData(ME_QUERY_KEY, null);
        }
      },
    }),
  });
  return queryClient;
}
