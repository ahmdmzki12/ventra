import type { ReactElement } from "react";
import type { RouteObject } from "react-router";
import { AdminOnly } from "../PublicPages";

/** Admin panel routes (Fase 6). */
export function adminRoutes(guard: ReactElement): RouteObject {
  return { element: guard, children: [{ path: "/admin/*", element: <AdminOnly /> }] };
}
