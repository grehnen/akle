import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./App";
import { bundledDataSource } from "./data/bundledDataSource";
// PROTOTYPE (join card layout)
import { ComparisonPage } from "./ui/prototype/joinCardLayout/ComparisonPage";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element");
}

createRoot(rootElement).render(
  <StrictMode>
    {import.meta.env.DEV &&
    new URLSearchParams(location.search).get("prototype") === "join-card" ? (
      <ComparisonPage />
    ) : (
      <App source={bundledDataSource} />
    )}
  </StrictMode>,
);
