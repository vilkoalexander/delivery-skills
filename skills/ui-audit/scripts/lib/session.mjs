// What capture and crawl share: the wait after a load, the account of a role, and the sign-in.
import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { promisify } from 'node:util';

export const settle = (page) => page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

// A layer with no account is of an app that needs no sign-in: each role opens the pages with no session.
export const anonymous = (layer) => layer.accounts.length === 0;

export const accountOf = (layer, instance, role) => layer.accounts.find((a) => a.role === role && (!a.instance || a.instance === instance.name));

const run = promisify(execFile);
const SHARED = 'the layer runs a local command at sign-in, and that needs an instance with "shared": false';

// The trimmed output of a local command. No shell reads it, and an error holds no output of the command.
async function outputOf(argv, user) {
  const [command, ...words] = argv.map((word) => word.replaceAll('$USER', user ?? ''));
  try {
    return (await run(command, words, { timeout: 20000, encoding: 'utf8' })).stdout.trim();
  } catch (error) {
    throw new Error(`the command ${argv[0]} failed (${error.killed ? 'timed out' : error.code ?? 'no exit code'})`);
  }
}

async function doStep(page, step, creds) {
  if (step.press) return page.keyboard.press(step.press);
  const target = page.locator(step.wait ?? step.fill ?? step.click).first();
  if (step.optional && !(await target.waitFor({ timeout: 3000 }).then(() => true, () => false))) return;
  if (step.wait) return target.waitFor();
  if (step.click) return target.click();
  const value = step.command ? await outputOf(step.command, creds.$USER) : creds[step.value] ?? step.value;
  if (step.command && !value) throw new Error(`the command ${step.command[0]} printed nothing`);
  try {
    await target.fill(value);
  } catch (error) {
    throw new Error(value ? error.message.split('\n')[0].replaceAll(value, '***') : error.message);
  }
}

// Signs in with the account in the context that the caller opened, and saves the session in `path`.
// cancelled(): true when the caller gave up while the sign-in ran; then nothing is saved. Returns true when saved.
export async function saveSession(context, { instance, signIn, account, path, cancelled = () => false }) {
  const creds = { $USER: process.env[account.userEnv], $PASSWORD: process.env[account.passwordEnv] };
  const steps = signIn.steps ?? [];
  if (instance.shared && (signIn.before || steps.some((step) => step.command))) throw new Error(`instance ${instance.name} is shared: ${SHARED}`);
  if (signIn.before) await outputOf(signIn.before, creds.$USER);
  const page = await context.newPage();
  await page.goto(instance.url + signIn.url);
  for (const [selector, value] of Object.entries(signIn.fill)) await page.fill(selector, creds[value] ?? value);
  await page.locator(signIn.submit).click();
  for (const [i, step] of steps.entries()) {
    await doStep(page, step, creds).catch((error) => {
      throw new Error(`sign-in step ${i + 1}: ${error.message.split('\n')[0]}`);
    });
  }
  await page.locator(signIn.ready).waitFor();
  await settle(page);
  mkdirSync(dirname(path), { recursive: true });
  if (cancelled()) return false;
  await context.storageState({ path });
  chmodSync(path, 0o600);
  return true;
}
