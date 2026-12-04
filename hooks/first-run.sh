#!/usr/bin/env bash
# SessionStart: until setup has run once on this machine, asks Claude to offer it.
[ -n "${CLAUDE_PLUGIN_DATA:-}" ] || exit 0
[ -f "$CLAUDE_PLUGIN_DATA/setup-done" ] && exit 0
cat <<'JSON'
{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"delivery-skills was just installed and its setup has not run. In your first reply, before anything else, offer once in one line: run /delivery-skills:setup to pick which stacks' review skills stay on (about a minute). If the user says no, run the setup skill's skip command so this offer does not come back."}}
JSON
