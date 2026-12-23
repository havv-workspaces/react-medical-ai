import "@workspaces/shared/styles.css";
import "@fontsource-variable/figtree";
import "./fonts.css";
import { ToastProvider } from "@workspaces/shared";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
