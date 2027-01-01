import type { DraftTrip } from "../freePlay/builderDraft";
import { type GraphVersion, kommunName } from "../graph/graphVersion";
import { distanceRangeText, modeName } from "./messages";
import type { ReorderHandleProps } from "./useReorderableList";

/**
 * A trip in the itinerary being built, with a key for its row and, for a drawn trip, whether its
 * pair is shown, which lasts only as long as the builder is open.
 */
export type BuilderTrip = DraftTrip & { id: number; pairShown?: boolean };

/**
 * A row of the trip list: its pair, or a drawn trip's range until its pair is shown, over its
 * mode, then its actions.
 */
export function TripRow({
  graph,
  entry,
  number,
  full,
  dragOffset,
  lifted,
  handleProps,
  onTogglePair,
  onEdit,
  onDuplicate,
  onRemove,
}: {
  graph: GraphVersion;
  entry: BuilderTrip;
  number: number;
  full: boolean;
  /** How far the pointer has pulled the row from its place, while it is being dragged. */
  dragOffset?: number;
  /** Whether the keyboard holds the row, to move with the arrow keys. */
  lifted: boolean;
  handleProps: ReorderHandleProps;
  /** Shows a drawn trip's pair, or hides it again. */
  onTogglePair: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const { trip, drawnFrom, pairShown = false } = entry;
  const start = kommunName(graph, trip.start);
  const destination = kommunName(graph, trip.destination);
  return (
    <li
      data-mode={trip.mode.kind}
      className={[
        "itinerary-trip",
        dragOffset !== undefined && "itinerary-trip--dragged",
        lifted && "itinerary-trip--lifted",
      ]
        .filter(Boolean)
        .join(" ")}
      style={dragOffset === undefined ? undefined : { transform: `translateY(${dragOffset}px)` }}
    >
      <button
        type="button"
        className="itinerary-trip-handle"
        data-trip-handle={entry.id}
        aria-label={`Flytta resa ${number}`}
        {...handleProps}
      >
        <span aria-hidden="true">⠿</span>
      </button>
      <span className="itinerary-trip-number" aria-hidden="true">
        {number}
      </span>
      <span className="itinerary-trip-what">
        {/* A drawn trip's pair stays a surprise, even to its builder, until they ask for it. */}
        <span className="itinerary-trip-pair">
          {drawnFrom && !pairShown ? (
            <>
              Slumpad · <span className="itinerary-trip-range">{distanceRangeText(drawnFrom)}</span>
            </>
          ) : (
            <>
              <span className="itinerary-start">{start}</span>
              {" → "}
              <span className="itinerary-destination">{destination}</span>
            </>
          )}
        </span>
        <span className="itinerary-trip-details">
          <span className="itinerary-trip-mode">{modeName(trip.mode)}</span>
          {drawnFrom && (
            <>
              {" · "}
              <span className="itinerary-trip-drawn">
                {pairShown && `${distanceRangeText(drawnFrom)} · `}
                <button
                  type="button"
                  className="itinerary-trip-toggle-pair"
                  aria-label={`${pairShown ? "Dölj" : "Visa"} start och mål för resa ${number}`}
                  onClick={onTogglePair}
                >
                  {pairShown ? "Dölj" : "Visa"}
                </button>
              </span>
            </>
          )}
        </span>
      </span>
      <span className="itinerary-trip-actions">
        <button
          type="button"
          aria-label={`Ändra resa ${number}`}
          // Found by its number for focus, never by its words.
          data-edit-trip={number}
          onClick={onEdit}
        >
          <span aria-hidden="true">✎</span>
        </button>
        <button
          type="button"
          aria-label={`Dubblera resa ${number}`}
          disabled={full}
          onClick={onDuplicate}
        >
          <span aria-hidden="true">⧉</span>
        </button>
        <button
          type="button"
          aria-label={`Ta bort resa ${number}`}
          // Found by its number for focus, never by its words.
          data-remove-trip={number}
          onClick={onRemove}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </span>
    </li>
  );
}
