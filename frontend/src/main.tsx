import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router-dom";
import { Toaster } from "sonner";
import { SessionProvider } from "./features/auth/session";
import { Preferences } from "./lib/preferences";
import { router } from "./app/router";
import { ApiError } from "./services/api";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "./styles.css";
const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30000,
      retry: (count, error) =>
        !(
          error instanceof ApiError &&
          error.status >= 400 &&
          error.status < 500
        ) && count < 1,
      refetchOnWindowFocus: false,
    },
  },
});
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      <Preferences>
        <SessionProvider>
          <Suspense fallback={<div role="status">Loading workspace…</div>}>
            <RouterProvider router={router} />
          </Suspense>
          <Toaster richColors position="bottom-right" closeButton />
        </SessionProvider>
      </Preferences>
    </QueryClientProvider>
  </React.StrictMode>,
);
