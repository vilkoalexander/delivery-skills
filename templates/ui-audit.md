# UI audit layer

What the UI audit needs from this project. Read by `skills/ui-audit/scripts/layer.mjs`.
Everything in `<angle brackets>` is a placeholder — replace it or delete the line.
The app start and sign-in recipe lives in `docs/review/verify.md`.

## Brand

<The colour, type and spacing rules every page keeps. One short paragraph.>

## Base components

<The shared components screens must use, with their import path. One per line.>

## Exceptions

<Each element the audit skips, and why. The `exceptions` list below holds the same names.>

## Settings

Credentials are env var names only (`userEnv`, `passwordEnv`), never values.

```json
{
  "viewports": [1440, 1024, 390],
  "i18nKeyPatterns": ["^[A-Z0-9_]+(\\.[A-Z0-9_]+)+$", "[a-z]+\\.[a-z]+\\.[a-z_.]+"],
  "instances": [{"name": "<instance name>", "url": "<http://localhost:3000>", "shared": true}],
  "seed": null,
  "accounts": [{"role": "<role>", "instance": "<instance name>", "userEnv": "<USER_ENV_NAME>", "passwordEnv": "<PASSWORD_ENV_NAME>"}],
  "signIn": {"url": "</login>", "fill": {"<user selector>": "$USER", "<password selector>": "$PASSWORD"}, "submit": "<submit selector>", "ready": "<selector shown after sign-in>"},
  "exceptions": [],
  "brand": null,
  "palette": []
}
```
