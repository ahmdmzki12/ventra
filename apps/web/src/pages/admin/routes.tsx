import type { ReactElement } from "react";
import type { RouteObject } from "react-router";
import { useSession } from "../../app/session";
import { AdminShell, UserShell } from "../../app/shells";
import { AdminOnly } from "../PublicPages";
import {
  ADMIN_NAV,
  AdminErrors,
  AdminLogs,
  AdminMission,
  AdminMissions,
  AdminOverview,
  AdminSecurity,
  AdminSystem,
  AdminUser,
  AdminUsers,
} from "./AdminPages";

const NAV = ADMIN_NAV.map(([k, ic, text, short, onPhone]) => [k, ic, text, short, onPhone] as [string, (typeof ADMIN_NAV)[number][1], string, string, boolean]);

/** Admins get the admin shell; anyone else sees the "admins only" card inside the normal app (the API refuses them too). */
function AdminGate() {
  const { user } = useSession();
  if (!user?.is_admin) {
    return (
      <UserShell>
        <AdminOnly />
      </UserShell>
    );
  }
  return <AdminShell nav={NAV} />;
}

/** Admin panel routes, behind the sign-in guard (verified + onboarded) and the admin check. */
export function adminRoutes(guard: ReactElement): RouteObject {
  return {
    element: guard,
    children: [
      {
        element: <AdminGate />,
        children: [
          { path: "/admin", element: <AdminOverview /> },
          { path: "/admin/users", element: <AdminUsers /> },
          { path: "/admin/user/:id", element: <AdminUser /> },
          { path: "/admin/missions", element: <AdminMissions /> },
          { path: "/admin/mission/:id", element: <AdminMission /> },
          { path: "/admin/logs", element: <AdminLogs /> },
          { path: "/admin/errors", element: <AdminErrors /> },
          { path: "/admin/security", element: <AdminSecurity /> },
          { path: "/admin/system", element: <AdminSystem /> },
          { path: "/admin/*", element: <AdminOverview /> },
        ],
      },
    ],
  };
}
