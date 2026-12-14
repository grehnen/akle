# The neighbor graph is committed, and every flagged pair needs a human verdict

The neighbor graph is built from a pinned OSM extract by a local script, then committed to the repo along with a build report. CI checks the committed graph but never rebuilds it from OSM. The build flags pairs it can't trust on its own:

- single-point touches on land
- land borders only on an exclave
- fixed links that don't qualify, on pairs with no land border
- problems across the whole graph: a kommun with no neighbors, a kommun the graph can't reach, or a kommun code missing from or extra to SCB's kommun list

Every flagged pair needs a recorded human verdict in one hand-kept file, `data/neighbor-overrides.yaml`. The file also holds the ferry list. A verdict is either a keep or an add/remove override, keyed by the pair's SCB kommun codes and backed by a reason (overrides also need an evidence link). The build fails on an unreviewed flag, a new flag kind on an already-reviewed pair, or a stale entry. A graph change ships only through a PR the owner approves. An agent may draft verdicts, but the owner signs them off.

We chose this over rebuilding from Geofabrik in CI. A fresh OSM extract can silently add or drop neighbors and change every trip's N. With a committed graph, every change shows up as a reviewed diff, and the build is reproducible offline.

## Consequences

- Generated files (the graph, `data/graph-report.md`) live in the repo, and changing them means rerunning the script locally.
- The OSM extract is refreshed only when needed. Each refresh produces a new graph version, and only the newest version is checked ([ADR 0004](./0004-versioned-graphs-keyed-by-trip-number.md)).
