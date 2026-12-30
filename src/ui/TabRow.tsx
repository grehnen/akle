import { type KeyboardEvent, useRef } from "react";
import "./TabRow.css";

/** A tab's id; `idPrefix` keeps the ids unique on the page. */
export const tabId = (idPrefix: string, tab: string) => `${idPrefix}-tab-${tab}`;
/** A tab's panel's id. */
export const tabPanelId = (idPrefix: string, tab: string) => `${idPrefix}-panel-${tab}`;

/**
 * A row of tabs that share its width, following the WAI-ARIA tabs pattern: arrow keys, Home and End
 * move between tabs. The panels are the caller's, with the ids `tabPanelId` gives.
 */
export function TabRow<T extends string>({
  label,
  idPrefix,
  tabs,
  selected,
  onSelect,
}: {
  label: string;
  idPrefix: string;
  tabs: readonly { id: T; name: string }[];
  selected: T;
  onSelect: (tab: T) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const current = tabs.findIndex(({ id }) => id === selected);
    const next = {
      ArrowRight: current + 1,
      ArrowLeft: current - 1,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = tabs[(next + tabs.length) % tabs.length]!;
    onSelect(target.id);
    list.current?.querySelector<HTMLElement>(`#${tabId(idPrefix, target.id)}`)?.focus();
  };

  return (
    <div ref={list} role="tablist" aria-label={label} className="tab-row" onKeyDown={onKeyDown}>
      {tabs.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={tabId(idPrefix, id)}
          aria-selected={id === selected}
          aria-controls={tabPanelId(idPrefix, id)}
          tabIndex={id === selected ? 0 : -1}
          onClick={() => onSelect(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
