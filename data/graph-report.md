# Neighbor graph report: osm-2026-10-01-c

Written by `bun run graph:build` and `bun run graph:review` from the graph version and `data/neighbor-overrides.yaml` (ADR 0003). Don't edit it by hand: `bun run graph:check` fails when it's out of date.

Graph version `osm-2026-10-01-c` starts at trip #55. 290 kommuner, 711 neighbor pairs: 698 land, 699 fixed, 3 ferry links.

## Problems

None.

## Flagged pairs

7 flagged pairs, 0 without a verdict.

The pairs are split by what the build decided on its own; a keep verdict leaves that as it is, and the build column says which links it made.

### Neighbors in the build (4)

| Pair | Codes | Flags | Measurements | Map | Build | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Heby–Avesta | 0331-2084 | point-touch | touches at one point | [map](https://www.openstreetmap.org/?mlat=60.19509&mlon=16.70479#map=17/60.19509/16.70479) | neighbors (land) | keep: The OSM boundaries meet at a single point on the islet Tjuvholmen in Dalälven (river area, relation 370760), where Heby, Avesta, Sala and Sandviken meet; river areas count as land, so they are land neighbors. |
| Sala–Sandviken | 1981-2181 | point-touch | touches at one point | [map](https://www.openstreetmap.org/?mlat=60.19509&mlon=16.70479#map=17/60.19509/16.70479) | neighbors (land) | keep: The OSM boundaries meet at a single point on the islet Tjuvholmen in Dalälven (river area, relation 370760), where Heby, Avesta, Sala and Sandviken meet; river areas count as land, so they are land neighbors. |
| Falun–Hedemora | 2080-2083 | point-touch | touches at one point | [map](https://www.openstreetmap.org/?mlat=60.61031&mlon=16.13649#map=17/60.61031/16.13649) | neighbors (land) | keep: The OSM boundaries meet at a single point on the mainland, the corner where Falun, Hedemora, Säter and Hofors meet, so they are land neighbors. |
| Säter–Hofors | 2082-2104 | point-touch | touches at one point | [map](https://www.openstreetmap.org/?mlat=60.61031&mlon=16.13649#map=17/60.61031/16.13649) | neighbors (land) | keep: The OSM boundaries meet at a single point on the mainland, the corner where Falun, Hedemora, Säter and Hofors meet, so they are land neighbors. |

### Not neighbors in the build (3)

| Pair | Codes | Flags | Measurements | Map | Build | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Håbo–Knivsta | 0305-0330 | non-qualifying-link | land border 0 m; ways [956692672](https://www.openstreetmap.org/way/956692672); not qualifying: [956692672](https://www.openstreetmap.org/way/956692672) service=driveway, an end off connected land | [map](https://www.openstreetmap.org/?mlat=59.73681&mlon=17.6277#map=17/59.73681/17.6277) | not neighbors | keep: Linked only by way 956692672, a short unpaved private driveway bridge to an islet; a private way doesn't join the islet to connected land, so they aren't neighbors. |
| Lilla Edet–Alingsås | 1462-1489 | exclave-border | land border 1003 m; all on an exclave of Lilla Edet | [map](https://www.openstreetmap.org/?mlat=58.05616&mlon=12.41988#map=17/58.05616/12.41988) | not neighbors | keep: Their 1003 m land border lies wholly on an exclave of Lilla Edet, away from its main part, and no fixed link joins them, so they aren't neighbors. |
| Smedjebacken–Borlänge | 2061-2081 | exclave-border | land border 2968 m; all on an exclave of Borlänge | [map](https://www.openstreetmap.org/?mlat=60.27258&mlon=15.40611#map=17/60.27258/15.40611) | not neighbors | keep: Their 2968 m land border lies wholly on an exclave of Borlänge, away from its main part, and no fixed link joins them, so they aren't neighbors. |

## Changes since the previous graph version (osm-2026-10-01-b)

### Added (0)

None.

### Removed (0)

None.
