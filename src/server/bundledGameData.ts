import { graphVersionDirectory, parseGraphVersionHeader } from "../graph/graphVersionFiles";
import { parseScheduleConfig, scheduleChunkFileName } from "../schedule/schedule";
import scheduleConfig from "../../data/schedule/config.json";
import { gameDataFrom } from "./gameData";

type LazyText = Record<string, () => Promise<string>>;

// Bundled into the Worker by Vite; the globs must be literals. Shapes and their exclave parts are
// left out: replay never draws a map, and shapes would make up most of the bundle.
const scheduleChunks: LazyText = import.meta.glob<string>("/data/schedule/*.csv", {
  query: "?raw",
  import: "default",
});
const versionFiles: Record<string, string> = import.meta.glob<string>(
  "/data/graphs/*/version.json",
  { eager: true, query: "?raw", import: "default" },
);
const kommunerFiles: LazyText = import.meta.glob<string>("/data/graphs/*/kommuner.csv", {
  query: "?raw",
  import: "default",
});
const neighborFiles: LazyText = import.meta.glob<string>("/data/graphs/*/neighbors.csv", {
  query: "?raw",
  import: "default",
});

function load(files: LazyText, path: string): Promise<string> {
  const file = files[path];
  if (!file) throw new Error(`Missing data file ${path}`);
  return file();
}

/** The schedule and graph versions committed under `data/`, as this deploy bundles them. */
export const bundledGameData = gameDataFrom({
  scheduleConfig: async () => parseScheduleConfig(scheduleConfig),
  scheduleChunk: async (chunk) => {
    const file = scheduleChunks[`/data/schedule/${scheduleChunkFileName(chunk)}`];
    return file ? file() : undefined;
  },
  graphVersions: async () =>
    Object.values(versionFiles).map((text) => parseGraphVersionHeader(JSON.parse(text))),
  graphVersionFiles: async (id) => {
    const directory = `/data/${graphVersionDirectory(id)}`;
    const version = versionFiles[`${directory}version.json`];
    if (version === undefined) throw new Error(`Missing graph version ${id}`);
    const [kommuner, neighbors] = await Promise.all([
      load(kommunerFiles, `${directory}kommuner.csv`),
      load(neighborFiles, `${directory}neighbors.csv`),
    ]);
    return {
      version: JSON.parse(version),
      kommuner,
      neighbors,
      shapes: { type: "FeatureCollection", features: [] },
    };
  },
});
