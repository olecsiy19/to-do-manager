import { useEffect, useState } from "react";
import { Route, Routes } from "react-router-dom";
import { Styleguide } from "@/pages/Styleguide";

export function App() {
  const [status, setStatus] = useState("checking...");

  // Skeleton only: checks that a request goes through the Vite proxy to the server.
  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((body: { status: string }) => setStatus(body.status))
      .catch(() => setStatus("unreachable"));
  }, []);

  return (
    <Routes>
      <Route path="/_styleguide" element={<Styleguide />} />
      <Route path="*" element={<p className="p-6">API health: {status}</p>} />
    </Routes>
  );
}
