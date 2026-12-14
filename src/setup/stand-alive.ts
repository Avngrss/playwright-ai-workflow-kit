import { readMapBlock } from "./map-block";
import { missingUrl, platformOf, urlOf } from "./platforms";

/**
 * "Is the stand alive?" — what an app's ```app-wide block of specs/project-map.md says it means, with no account and
 * no sign-in: an app with no login, its own login, or accounts this machine has no credentials for is checked the
 * same way. One line per check:
 *
 *   alive: page <path>                       the web app opens there: it answers, not a 5xx or no answer
 *   alive: page <path> text "<text>"         … and shows that text (a sign of the real app, not a proxy's page)
 *   alive: GET <path>                        the API answers there with no credentials: anything but a 5xx
 *   alive: GET <path> → <status>             … with that status (a health address: `GET /health → 200`)
 *
 * No line: the web app's address opens (`page /`), or — an app with no web UI, or no web address in this machine's
 * .env while its API's is there — the API's (`GET /`). A 401 or a redirect to a sign-in page is alive: the stand
 * answered, the sign-in is the account checks' (tests/smoke/sign-in.smoke.spec.ts).
 */
export interface AliveCheck {
  kind: "page" | "api";
  method: "GET" | "HEAD";
  path: string;
  status?: number;
  text?: string;
  /** The line as the map writes it — the test's title. */
  line: string;
  /** A line the map writes that is not one of the forms above: the check fails and says so. */
  error?: string;
}

const FORMS = 'alive: page <path> [text "<text>"] · alive: GET <path> [→ <status>]';
const PAGE = /^page\s+(\/\S*)(?:\s+text\s+"([^"]+)")?$/;
const REQUEST = /^(GET|HEAD)\s+(\/\S*)(?:\s*(?:→|->)\s*(\d{3}))?$/;

/** An app's alive checks, read when the tests are declared — never throws, so a wrong line fails only its own check. */
export function aliveChecks(platform: string): AliveCheck[] {
  const lines = readMapBlock("app-wide", platform)?.get("alive") ?? [];
  if (lines.length) {
    return lines.map((line): AliveCheck => {
      const page = PAGE.exec(line);
      if (page) return { kind: "page", method: "GET", path: page[1], text: page[2], line: `page ${page[1]}` };
      const request = REQUEST.exec(line);
      if (request) return { kind: "api", method: request[1] as AliveCheck["method"], path: request[2], status: request[3] ? Number(request[3]) : undefined, line };
      return { kind: "page", method: "GET", path: "/", line, error: `Unknown line "alive: ${line}" in specs/project-map.md (app-wide) — ${FORMS}` };
    });
  }
  const { ui, api } = platformOf(platform);
  const set = (kind: "ui" | "api"): boolean => {
    try {
      return Boolean(urlOf(platform, kind));
    } catch {
      return true; // a malformed address: the check names it
    }
  };
  const web = Boolean(ui) && (set("ui") || !api || !set("api"));
  return [web ? { kind: "page", method: "GET", path: "/", line: "page /" } : { kind: "api", method: "GET", path: "/", line: "GET /" }];
}

/** The full address a check calls — or the readable reason there is none (its .env entry not set). */
export function aliveUrl(platform: string, check: AliveCheck): string {
  const kind = check.kind === "page" ? "ui" : "api";
  const base = urlOf(platform, kind);
  if (!base) throw new Error(missingUrl(platform, kind));
  // The base's own path is kept (`https://host/app/` + `/health` → `https://host/app/health`).
  return new URL(check.path.replace(/^\//, ""), base.endsWith("/") ? base : `${base}/`).toString();
}

/** What a check's answer means: undefined = alive, else why not (the words the run's summary reads as the stand's). */
export function notAlive(check: AliveCheck, url: string, status: number): string | undefined {
  if (check.status !== undefined) return status === check.status ? undefined : `${check.method} ${url} answered ${status}, expected ${check.status} (specs/project-map.md app-wide "alive:")`;
  return status >= 500 ? `${check.kind === "page" ? "The page" : check.method} ${url} answered ${status} — the stand is down or deploying` : undefined;
}

/** A network error in the words the summary reads as the stand's: "Could not reach …". */
export const unreachable = (url: string, error: unknown): string => `Could not reach ${url}: ${String((error as Error)?.message ?? error).split("\n")[0]}`;
