/** PROTOTYPE (throwaway): the floating ← variant → bar, and a switch to the tightest rows. */
import { useEffect } from "react";
import { chooseVariant, currentVariant, narrow, VARIANTS } from "./stubDevice";

export function PrototypeSwitcher({ onChange }: { onChange: () => void }) {
  const index = VARIANTS.findIndex(({ key }) => key === currentVariant());
  const go = (step: number) => {
    chooseVariant(VARIANTS[(index + step + VARIANTS.length) % VARIANTS.length]!.key);
    onChange();
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable], [role=tablist]")) return;
      if (event.key === "ArrowLeft") go(-1);
      if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const { key, name } = VARIANTS[index]!;
  return (
    <div className="proto-switcher">
      <button type="button" aria-label="Föregående variant" onClick={() => go(-1)}>
        ←
      </button>
      <span>
        {key} ({name})
      </span>
      <button type="button" aria-label="Nästa variant" onClick={() => go(1)}>
        →
      </button>
      <button
        type="button"
        onClick={() => {
          location.href = `/fri?variant=${key}${narrow ? "" : "&rad=smal"}`;
        }}
      >
        {narrow ? "Med tid" : "Utan tid"}
      </button>
    </div>
  );
}
