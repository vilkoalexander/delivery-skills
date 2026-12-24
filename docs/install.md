# Install

Inside Claude Code:

```
/plugin marketplace add vilkoalexander/delivery-skills
/plugin install delivery-skills@vilkoalexander
```

Start a new session so the skills load. The first session offers the setup
wizard; `/delivery-skills:setup` runs it again later.

To update: `claude plugin update delivery-skills@vilkoalexander`.

## Install steps for Claude

For a Claude Code session that was asked to install the plugin.

1. Check `node --version` works. If not, stop and tell the user to install
   Node first.
2. Run `claude plugin marketplace add vilkoalexander/delivery-skills`, then
   `claude plugin install delivery-skills@vilkoalexander`.
3. Run the setup wizard now. The plugin's skills load only in the next
   session, so take the `installPath` of `delivery-skills@vilkoalexander` from
   `claude plugin list --json`, read `skills/setup/SKILL.md` there and follow
   it, with `${CLAUDE_PLUGIN_ROOT}` meaning that path. It asks which stacks
   the user works in, turns the other stacks' review skills off and offers to
   install `ast-grep`.
4. Tell the user to start a new Claude Code session so the skills load, and
   that `claude plugin update delivery-skills@vilkoalexander` updates the
   plugin and `/delivery-skills:setup` changes the stacks later.
