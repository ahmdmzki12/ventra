import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { router } from "./app/router";
import { SessionProvider } from "./app/session";
import { loadAnalytics } from "./lib/site";
import "./styles/global.css";

void loadAnalytics();

createRoot(document.getElementById("app")!).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
