import { lazy } from "react";
import { createBrowserRouter, Link, useRouteError } from "react-router-dom";
import { Shell, AdminOnly } from "../components/layout/Shell";
import { Landing } from "../pages/Landing";
import { AuthPage } from "../features/auth/AuthPage";
const Dashboard = lazy(() =>
  import("../features/dashboard/Dashboard").then((m) => ({
    default: m.Dashboard,
  })),
);
import { Library } from "../features/assessments/Library";
import { AssessmentDetail } from "../features/assessments/Detail";
import { TaskFormPage } from "../features/assessments/TaskForm";
import { WorkspacePage } from "../features/evaluations/Workspace";
import { HistoryPage } from "../features/evaluations/History";
import { ComparisonPage, ResultPage } from "../features/evaluations/Result";
import { AIReviewPage } from "../features/ai-reviews/AIReviews";
import { UsersPage } from "../features/administration/Users";
import { SettingsPage } from "../pages/Settings";
import { ErrorState } from "../components/shared";
function RouteError() {
  const error = useRouteError();
  return (
    <main className="standalone">
      <h1>Unable to open this page</h1>
      <ErrorState error={error} />
      <Link to="/app">Return to workspace</Link>
    </main>
  );
}
export const routes = [
  { path: "/", element: <Landing />, errorElement: <RouteError /> },
  { path: "/login", element: <AuthPage /> },
  { path: "/register", element: <AuthPage register /> },
  {
    path: "/unauthorized",
    element: (
      <main className="standalone">
        <h1>Access restricted</h1>
        <p>Your account is not authorized for this area.</p>
        <Link to="/app">Return to workspace</Link>
      </main>
    ),
  },
  {
    path: "/app",
    element: <Shell />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: "assessments", element: <Library /> },
      { path: "assessments/new", element: <TaskFormPage /> },
      { path: "assessments/:id", element: <AssessmentDetail /> },
      { path: "assessments/:id/edit", element: <TaskFormPage /> },
      { path: "workspace/:id?", element: <WorkspacePage /> },
      { path: "history", element: <HistoryPage /> },
      { path: "evaluations/:id", element: <ResultPage /> },
      { path: "compare/:left/:right", element: <ComparisonPage /> },
      { path: "ai-reviews", element: <AIReviewPage /> },
      { path: "settings", element: <SettingsPage /> },
      {
        element: <AdminOnly />,
        children: [{ path: "users", element: <UsersPage /> }],
      },
    ],
  },
  {
    path: "*",
    element: (
      <main className="standalone">
        <h1>Page not found</h1>
        <Link to="/">Return home</Link>
      </main>
    ),
  },
];
export const router = createBrowserRouter(routes);
