// What capture and crawl share: the wait after a load, the account of a role, and the sign-in.
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const settle = (page) => page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

export const accountOf = (layer, instance, role) => layer.accounts.find((a) => a.role === role && (!a.instance || a.instance === instance.name));

// Signs in with the account in the context that the caller opened, and saves the session in `path`.
// cancelled(): true when the caller gave up while the sign-in ran; then nothing is saved. Returns true when saved.
export async function saveSession(context, { instance, signIn, account, path, cancelled = () => false }) {
  const creds = { $USER: process.env[account.userEnv], $PASSWORD: process.env[account.passwordEnv] };
  const page = await context.newPage();
  await page.goto(instance.url + signIn.url);
  for (const [selector, value] of Object.entries(signIn.fill)) await page.fill(selector, creds[value] ?? value);
  await page.locator(signIn.submit).click();
  await page.locator(signIn.ready).waitFor();
  await settle(page);
  mkdirSync(dirname(path), { recursive: true });
  if (cancelled()) return false;
  await context.storageState({ path });
  chmodSync(path, 0o600);
  return true;
}
