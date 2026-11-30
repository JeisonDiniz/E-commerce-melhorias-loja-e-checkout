import type { PropsWithChildren } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthStore, isStaff } from "../store/authStore";

// Guarda a página pedida em `state.from` para o login devolver a pessoa pra lá.
export function RequireAuth({ children }: PropsWithChildren) {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

export function RequireStaff({ children }: PropsWithChildren) {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!isStaff(user)) return <Navigate to="/" replace />;
  return <>{children}</>;
}