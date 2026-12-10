import { Navigate, Route, Routes } from "react-router-dom";
import { GuestRoute, ProtectedRoute } from "@/components/ProtectedRoute";
import { AppShell } from "@/pages/AppShell";
import { ListPage } from "@/pages/ListPage";
import { Login } from "@/pages/Login";
import { NoListSelected } from "@/pages/NoListSelected";
import { Styleguide } from "@/pages/Styleguide";

export function App() {
  return (
    <Routes>
      <Route path="/_styleguide" element={<Styleguide />} />
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<Login />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<NoListSelected />} />
          <Route path="/lists/:listId" element={<ListPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
