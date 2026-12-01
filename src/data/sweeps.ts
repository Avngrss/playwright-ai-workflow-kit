import type { Sweep } from "../setup/sweep";
// import { timeInMarker } from "../setup/sweep"; — for an entry whose AQA name carries its time

/**
 * The second net after an interrupted run: what the undo journal cannot know — data made on a machine
 * whose journal is gone, a CI job whose state/ is not kept (src/setup/undo-journal.ts puts back the
 * rest, with nothing listed here). One entry per entity type, run before and after every run
 * (`npm run data:sweep` alone), naming in a comment the `disposable…` fixture it backs up when that
 * fixture registers no cleanup.undo. A leftover is recognised by the AQA marker the generators put in
 * front of its name, so nothing else is ever touched. Empty is fine.
 */
export const SWEEPS: Sweep[] = [
  // disposableItem
  // {
  //   label: "Item",
  //   platform: "crm", // the app whose API lists and deletes it
  //   listPath: "items",
  //   isLeftover: (item) => typeof item.name === "string" && item.name.startsWith("AQA "),
  //   deletePath: (item) => `items/${item.id}`,
  //   describe: (item) => item.name,
  //   createdAt: (item) => timeInMarker(item.name), // or Date.parse(item.createdAt): kept while a parallel run may use it
  // },
];
