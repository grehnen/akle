/** Hands the player a file to keep, such as _Exportera_'s JSON. */
export type SaveFile = (name: string, contents: string) => void;

/** Downloads the file through a link to it, as the browser saves any download. */
export const browserSaveFile: SaveFile = (name, contents) => {
  const url = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Revoked only after the click has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
};
