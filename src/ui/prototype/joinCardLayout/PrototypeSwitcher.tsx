/** PROTOTYPE (throwaway): the floating ‹ variant › bar; "Alla" is the side-by-side comparison. */
import { useEffect } from "react";
import { VARIANT_NAMES, type VariantKey } from "./variants";

const ORDER: (VariantKey | undefined)[] = [undefined, "A", "B", "C"];

export function PrototypeSwitcher({
  current,
  onChange,
}: {
  current: VariantKey | undefined;
  onChange: (variant: VariantKey | undefined) => void;
}) {
  const step = (by: number) => {
    const next = ORDER[(ORDER.indexOf(current) + by + ORDER.length) % ORDER.length];
    const params = new URLSearchParams(window.location.search);
    if (next) params.set("variant", next);
    else params.delete("variant");
    window.history.replaceState(null, "", `?${params}`);
    window.scrollTo(0, 0);
    onChange(next);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable]")) return;
      if (event.key === "ArrowLeft") step(-1);
      if (event.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  if (!import.meta.env.DEV) return null;
  return (
    <div className="jcp-switcher">
      <button type="button" aria-label="Föregående variant" onClick={() => step(-1)}>
        ‹
      </button>
      <span>{current ? `${current} (${VARIANT_NAMES[current]})` : "Alla varianter"}</span>
      <button type="button" aria-label="Nästa variant" onClick={() => step(1)}>
        ›
      </button>
    </div>
  );
}
