/**
 * Core's modules for the Python pack. In a test home the pack sits in scripts/pack/ beside core (scripts/gate/, …);
 * in the kit it lives in packs/python/scripts/pack/ and core is the kit's own scripts/ — the kit's tests load it there.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const inHome = path.resolve(here, "..", "..");
const SCRIPTS = fs.existsSync(path.join(inHome, "gate", "context.mjs")) ? inHome : path.resolve(here, "..", "..", "..", "..", "..", "scripts");

/** A core module by its path under scripts/, for example "gate/plans.mjs". */
export const core = (file) => import(pathToFileURL(path.join(SCRIPTS, file)).href);
