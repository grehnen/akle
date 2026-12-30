import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./App";
import { bundledDataSource } from "./data/bundledDataSource";
// PROTOTYPE: how a leaderboard row shows that it belongs to an account.
import { PrototypeSwitcher } from "./ui/prototype/accountMark/PrototypeSwitcher";
import { currentVariant, prototypeDevice } from "./ui/prototype/accountMark/stubDevice";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element");
}

const prototype =
  import.meta.env.DEV && currentVariant() !== undefined ? await prototypeDevice() : undefined;

function Root() {
  const [, setChanges] = useState(0);
  return (
    <>
      <App source={bundledDataSource} {...prototype} />
      {prototype && <PrototypeSwitcher onChange={() => setChanges((count) => count + 1)} />}
    </>
  );
}

createRoot(rootElement).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
