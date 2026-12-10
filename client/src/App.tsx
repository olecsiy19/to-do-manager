import { Navigate, Route, Routes } from "react-router-dom";
import { GuestRoute, ProtectedRoute } from "@/components/ProtectedRoute";
import { AppShell } from "@/pages/AppShell";
import { Login } from "@/pages/Login";
import { Styleguide } from "@/pages/Styleguide";

export function App() {
  return (
    <Routes>
      <Route path="/_styleguide" element={<Styleguide />} />
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<Login />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<AppShell />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
