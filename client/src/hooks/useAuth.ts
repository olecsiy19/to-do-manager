import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { fetchMe, logout } from "@/api/auth";
import type { User } from "@/api/types";

export const ME_QUERY_KEY = ["me"] as const;

/** The session user, or null when logged out. Fetched once on app start, then cached. */
export function useMe() {
  return useQuery<User | null>({
    queryKey: ME_QUERY_KEY,
    queryFn: fetchMe,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: logout,
    onSuccess: () => {
      // Drop all cached data from the previous session, keep "me" and mark it logged out.
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== ME_QUERY_KEY[0] });
      queryClient.setQueryData(ME_QUERY_KEY, null);
      navigate("/login", { replace: true });
    },
    onError: () => {
      toast.error("Couldn't sign out. Please try again.");
    },
  });
}
