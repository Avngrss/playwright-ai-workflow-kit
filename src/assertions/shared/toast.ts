import { expect, type Locator, type Page } from "@playwright/test";

/**
 * A message the app announces after an action — a toast, a snackbar or an alert (role "alert" or
 * "status"), found by its text. Checked right after the action, as the next line: a toast closes
 * itself after a few seconds. Never the only proof — the test also checks what the action left
 * behind (the saved row, the changed value). Never closed or waited away by a test.
 *
 *   await expect(toastWith(page, "Address saved"), 'Message "Address saved"').toBeVisible();
 */
export function toastWith(page: Page, text: string | RegExp): Locator {
  return page.locator("[role=alert], [role=status]").filter({ hasText: text }).first();
}

/** @deprecated The check is hidden from the step — `await expect(toastWith(page, text), …).toBeVisible()` in the step. */
export async function expectToast(page: Page, text: string | RegExp): Promise<void> {
  await expect(toastWith(page, text), `Message "${text}"`).toBeVisible();
}
