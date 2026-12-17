/** PROTOTYPE (throwaway, #219): the floating ← variant → bar, with the state toggles. Dev only. */
import { useEffect } from "react";
import { setParams } from "./Leaderboard";
import { currentVariant, toggles, VARIANTS } from "./stubBoard";

function go(step: number) {
  const index = VARIANTS.findIndex(({ key }) => key === currentVariant());
  const next = VARIANTS[(index + step + VARIANTS.length) % VARIANTS.length]!;
  setParams({ variant: next.key });
}

export function PrototypeSwitcher() {
  const variant = currentVariant();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable], [role=tablist]")) return;
      if (event.key === "ArrowLeft") go(-1);
      if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (variant === undefined) return null;
  const name = VARIANTS.find(({ key }) => key === variant)?.name;
  const state = toggles();
  return (
    <div className="proto-switcher">
      <button type="button" aria-label="Föregående variant" onClick={() => go(-1)}>
        ←
      </button>
      <span className="proto-switcher-name">
        {variant} ({name})
      </span>
      <button type="button" aria-label="Nästa variant" onClick={() => go(1)}>
        →
      </button>
      <span className="proto-switcher-rule" aria-hidden="true" />
      <button
        type="button"
        aria-pressed={state.joined}
        onClick={() => setParams({ joined: state.joined ? "0" : "1" })}
      >
        {state.joined ? "Med" : "Ej med"}
      </button>
      <button
        type="button"
        onClick={() => setParams({ du: state.du === "out" ? "in" : "out" })}
        title="Var din rad hamnar"
      >
        {state.du === "out" ? "Du utanför topp 20" : "Du i topp 20"}
      </button>
      <button
        type="button"
        aria-pressed={state.nickname}
        onClick={() => setParams({ smeknamn: state.nickname ? "0" : "1" })}
      >
        {state.nickname ? "Smeknamn" : "Anonym"}
      </button>
      <button
        type="button"
        aria-pressed={state.differs}
        onClick={() => setParams({ differs: state.differs ? "0" : "1" })}
        title="Serverns första resultat skiljer sig från spelet på enheten"
      >
        {state.differs ? "Annat 1:a" : "Samma 1:a"}
      </button>
    </div>
  );
}
