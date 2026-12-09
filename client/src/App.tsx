import { useEffect, useState } from "react";

// Skeleton only: checks that a request goes through the Vite proxy to the server.
export function App() {
  const [status, setStatus] = useState("checking...");

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((body: { status: string }) => setStatus(body.status))
      .catch(() => setStatus("unreachable"));
  }, []);

  return <p>API health: {status}</p>;
}
