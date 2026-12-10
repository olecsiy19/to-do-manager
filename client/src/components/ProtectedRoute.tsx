import { Navigate, Outlet } from "react-router-dom";
import { WifiOff } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/hooks/useAuth";
import { NotificationsProvider } from "@/lib/NotificationsProvider";

function FullPageSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="mx-auto flex min-h-screen max-w-4xl flex-col gap-6 px-4 py-6 md:px-6"
    >
      <div className="flex items-center justify-between">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="size-8 rounded-full" />
      </div>
      <div className="flex flex-col gap-3">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex items-center gap-3">
            <Skeleton className="size-4 rounded-full" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-5 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}

function ServerUnreachable({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl items-start px-4 py-6 md:px-6">
      <div className="w-full">
        <EmptyState
          icon={WifiOff}
          title="Can't reach the server"
          hint="Check your connection, then try again."
          action={
            <Button variant="outline" onClick={onRetry} disabled={retrying}>
              Retry
            </Button>
          }
        />
      </div>
    </main>
  );
}

/**
 * Renders child routes only for a signed-in user. Everyone else goes to /login. The
 * notifications socket lives here, so it is open only while signed in.
 */
export function ProtectedRoute() {
  const me = useMe();

  if (me.isPending) return <FullPageSkeleton />;
  // A failed refetch keeps the user it had: only show the unreachable screen when there is no user yet.
  if (me.isError && me.data === undefined) {
    return <ServerUnreachable onRetry={() => void me.refetch()} retrying={me.isFetching} />;
  }
  if (!me.data) return <Navigate to="/login" replace />;
  return (
    <NotificationsProvider>
      <Outlet />
    </NotificationsProvider>
  );
}

/** For /login: signed-in users are sent to / instead of seeing the login page. */
export function GuestRoute() {
  const me = useMe();

  if (me.isPending) return <FullPageSkeleton />;
  if (me.isError) {
    return <ServerUnreachable onRetry={() => void me.refetch()} retrying={me.isFetching} />;
  }
  if (me.data) return <Navigate to="/" replace />;
  return <Outlet />;
}
