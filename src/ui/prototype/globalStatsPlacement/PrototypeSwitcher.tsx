/** PROTOTYPE (throwaway): the floating ← variant → bar for #192. Dev builds only. */
import { useEffect } from "react";
import { currentVariant, VARIANTS } from "./variants";

function go(step: number) {
  const index = VARIANTS.findIndex(({ key }) => key === currentVariant());
  const next = VARIANTS[(index + step + VARIANTS.length) % VARIANTS.length]!;
  const url = new URL(window.location.href);
  url.searchParams.set("variant", next.key);
  // The app reads the variant as it renders; a reload is the bluntest way to re-render it all.
  window.location.replace(url);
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
  return (
    <div className="proto-switcher">
      <button type="button" aria-label="Föregående variant" onClick={() => go(-1)}>
        ←
      </button>
      <span>
        {variant} ({name})
      </span>
      <button type="button" aria-label="Nästa variant" onClick={() => go(1)}>
        →
      </button>
    </div>
  );
}
