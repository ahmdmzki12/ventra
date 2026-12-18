import { createBrowserRouter } from "react-router";
import { HomePage } from "../pages/HomePage";
import { NotFoundPage } from "../pages/NotFoundPage";

// Routes are added page by page in Fase 5 (auth, dashboard, new mission, mission, history, settings, admin...).
export const router = createBrowserRouter([
  { path: "/", element: <HomePage /> },
  { path: "*", element: <NotFoundPage /> },
]);
