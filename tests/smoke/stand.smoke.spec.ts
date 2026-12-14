import { expect, test } from "src/fixtures/test";
import { appReady } from "src/setup/app-wide";
import { isRegistered, platforms } from "src/setup/platforms";
import { aliveChecks, aliveUrl, notAlive, unreachable } from "src/setup/stand-alive";

// Part of the template, never edited — "alive" is each app's ```app-wide `alive:` lines, checked with no account.
// Every other test of the app waits for it (its smoke:<app> project): a dead stand stops the run with one cause.
const smoke = { tag: ["@smoke"] };

for (const { slug: platform } of platforms()) {
  // One group per app, tagged with it — each app's smoke project runs its own group (from the first app on).
  const perApp = (body: () => void) => (isRegistered() ? test.describe(`${platform} stand`, { tag: `@${platform}` }, body) : test.describe(body));

  perApp(() => {
    test.skip(!isRegistered(), "No app in specs/project-map.md §Apps and services yet — the setup skill (/setup) adds it");
    // Signed out: the stand is checked without any account, so a machine without credentials checks it too.
    test.use({ role: "none" });

    // A page check takes a page; an API check only a request — so an app with no web address on this machine is checked too.
    for (const check of aliveChecks(platform).filter(({ kind }) => kind === "page")) {
      test(`The stand answers: ${check.line}`, smoke, async ({ page }) => {
        if (check.error) throw new Error(check.error);
        const url = aliveUrl(platform, check);
        const answer = await test.step(`Open ${check.path}`, async () => {
          try {
            return await page.goto(url);
          } catch (error) {
            throw new Error(unreachable(url, error));
          }
        });
        await test.step("Verify the stand answered", async () => {
          // Thrown in the stand's own words ("answered 503", "Could not reach"): the run's summary reads them as the stand's.
          const why = answer ? notAlive(check, url, answer.status()) : undefined;
          if (why) throw new Error(why);
        });
        await test.step(check.text ? `Verify the page shows "${check.text}"` : "Verify the page shows something, not a blank one", async () => {
          // The app's own "loaded" sign first (the map's app-wide `ready when:`), then what it shows — a blank page is a dead stand too.
          await appReady(page);
          const shown = check.text ? page.getByText(check.text).first() : page.locator("body :visible").first();
          await expect(shown, check.text ? `The page shows "${check.text}"` : "The page shows something, not a blank one").toBeVisible({ timeout: 25_000 });
        });
      });
    }

    for (const check of aliveChecks(platform).filter(({ kind }) => kind === "api")) {
      test(`The stand answers: ${check.line}`, smoke, async ({ request }) => {
        const url = aliveUrl(platform, check);
        const status = await test.step(`Send ${check.method} ${check.path} with no credentials`, async () => {
          try {
            return (await request.fetch(url, { method: check.method, failOnStatusCode: false, maxRedirects: 0 })).status();
          } catch (error) {
            throw new Error(unreachable(url, error));
          }
        });
        await test.step("Verify the stand answered", async () => {
          const why = notAlive(check, url, status);
          if (why) throw new Error(why);
        });
      });
    }
  });
}
