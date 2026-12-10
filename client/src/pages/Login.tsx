import { useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { GitHubIcon } from "@/components/icons/GitHubIcon";
import { GoogleIcon } from "@/components/icons/GoogleIcon";
import { Button } from "@/components/ui/button";

const GENERIC_ERROR = "Something went wrong. Please try again.";

const LOGIN_ERROR_MESSAGES = new Map<string, string>([
  ["oauth_denied", "Sign-in was cancelled."],
  ["invalid_state", "Sign-in session expired. Please try again."],
  ["oauth_failed", "Sign-in failed. Please try again."],
]);

export function Login() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const errorCode = searchParams.get("error");
  const handledErrorRef = useRef<string | null>(null);

  useEffect(() => {
    if (errorCode === null) {
      handledErrorRef.current = null;
      return;
    }
    // Guard against StrictMode running the effect twice for the same error.
    if (handledErrorRef.current === errorCode) return;
    handledErrorRef.current = errorCode;

    toast.error(LOGIN_ERROR_MESSAGES.get(errorCode) ?? GENERIC_ERROR);
    navigate(".", { replace: true });
  }, [errorCode, navigate]);

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-6">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-lg border border-border bg-card p-6 shadow-sm">
        <header className="flex flex-col gap-2 text-center">
          <h1 className="text-2xl font-semibold text-foreground">To-Do Manager</h1>
          <p className="text-sm text-muted-foreground">Sign in to manage your lists and tasks.</p>
        </header>
        <div className="flex flex-col gap-3">
          <Button variant="outline" size="lg" className="w-full" nativeButton={false} render={<a href="/auth/google" />}>
            <GoogleIcon />
            Continue with Google
          </Button>
          <Button variant="outline" size="lg" className="w-full" nativeButton={false} render={<a href="/auth/github" />}>
            <GitHubIcon />
            Continue with GitHub
          </Button>
        </div>
      </div>
    </main>
  );
}
