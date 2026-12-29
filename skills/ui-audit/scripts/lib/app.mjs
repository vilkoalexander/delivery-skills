// One project can hold more than one web app. The unnamed files are the default app;
// --app <name> selects ui-audit.<name>.json and ui-map.<name>.json of .delivery-skills.
import { join } from 'node:path';
import { gitRoot, stop } from '../../../delivery-pipeline/scripts/lib/cli.mjs';

const NAME = /^[A-Za-z0-9_-]+$/;

// { app, rest }: the name or null, and the words without the flag. With no flag the app is the one of the
// script that started this one: the name goes on in UI_AUDIT_APP, so each script that this one starts reads the same layer.
export function appOf(args) {
  const at = args.indexOf('--app');
  const app = at < 0 ? process.env.UI_AUDIT_APP || null : args[at + 1] ?? '';
  if (app !== null && !NAME.test(app)) stop('APP: --app needs a name of [A-Za-z0-9_-]+', 2);
  if (app) process.env.UI_AUDIT_APP = app;
  return { app, rest: at < 0 ? args : args.filter((_, i) => i !== at && i !== at + 1) };
}

export function filesOf(app, root = gitRoot()) {
  const file = (name, type) => join(root, '.delivery-skills', `${name}${app ? `.${app}` : ''}.${type}`);
  return { layer: file('ui-audit', 'json'), prose: file('ui-audit', 'md'), map: file('ui-map', 'json') };
}
