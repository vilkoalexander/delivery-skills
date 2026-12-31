# React Review Checklist

Eight categories. Walk them in order. Each rule is tagged **[hard]** (always
report), **[prefer]** (report unless the file gives a reason not to) or
**[context]** (report only with a concrete consequence in this file). Name the
consequence: "this is wrong" without "because X breaks" is not a finding.

## Before you start

### Version baseline

Read the installed versions before applying §2 below:

```bash
node -e 'const p=require("./package.json");for(const k of ["react","react-native","expo","next","typescript"])console.log(k,(p.dependencies||{})[k]||(p.devDependencies||{})[k]||"-")'
```

Two switches change the rules:

- **React 19** — `forwardRef` is obsolete (`ref` is a prop); ref callbacks may
  return a cleanup. On React 18 those rules do not apply.
- **React Compiler** — look for `babel-plugin-react-compiler` or
  `experiments.reactCompiler`. When it is enabled, the over-/under-memoization
  rules in §2 invert: manual `useMemo`/`useCallback` becomes noise,
  not diligence. When it is absent, manual memoization still matters.

### Tooling coverage

Do not assume what lint catches. When the dispatch handed you the static
gate's coverage lines, use them and skip the command. Otherwise run once
per review:

```bash
npx eslint --print-config <file> | grep -E '"(react-hooks/|react/jsx-key|no-console|@typescript-eslint/no-explicit-any)' 
```

Rules that resolve to `"error"` are the build's job — skip them. Rules that
resolve to `"warn"` do not fail the build and get scrolled past — still report
them. Rules that are **absent** (`rules-of-hooks`, `exhaustive-deps`,
`jsx-key`, `no-console`, any a11y plugin) have zero automated coverage and are
squarely this skill's job. `scripts/scan.sh` targets the absent set.

For the full picture — every analyzer the repository has or lacks, and the
strict recipe for each missing one — `bash
${CLAUDE_PLUGIN_ROOT}/skills/delivery-pipeline/scripts/static-gate.sh
coverage` and its `STATIC-SETUP.md`.

## Severity floor

Always 🔴, regardless of effort:

- a hook called conditionally, in a loop, or after an early return
- an effect with a subscription, timer, listener or fetch and no cleanup
- an unbounded list rendered with `.map()` inside a scroll container on React
  Native

## 1. Over-engineering & scope

The most common defect in AI-generated code. The bias is toward too much.

- **[hard] Speculative generality** — props, branches, or config that no caller
  uses. A `variant` prop with one variant. A callback that is always the same.
- **[prefer] Premature abstraction** — a generic component built for one caller.
  Generalize on the second use, not the first.
- **[prefer] Wrapper with no value** — a component that only forwards props to
  one child. Inline it.
- **[hard] Reinvention** — re-implements something the shared layers already do.
  **Run `scripts/inventory.sh` before judging this.** Name the replacement by
  its real export, not a guess.
- **[context] Size** — could this be 25 lines instead of 90? Ask what the file
  would lose if cut in half. If nothing essential, cut it.
- **[hard] Dead code** — unused imports, exports, props, state, branches.

## 2. React correctness & smells

Check the version baseline above first — React 19 and the React Compiler
each flip rules in this section.

### Effects — the top smell

`useEffect` is for syncing with systems outside React. Everything else has a
better tool. The named anti-patterns and their replacements:

| Anti-pattern | Replacement | Tag |
| --- | --- | --- |
| State derived from props/state | compute during render | [hard] |
| Effect caching an expensive calc | `useMemo` | [prefer] |
| Effect resetting all state when a prop changes | `key` prop on the component | [prefer] |
| Effect adjusting *some* state when a prop changes | `setState` during render, guarded | [context] |
| Effect sharing logic between handlers | plain function called by both | [prefer] |
| Chain of effects each triggering the next | compute it all in the event handler | [hard] |
| Effect doing app init | module-level guard, or do it at the root | [context] |
| Effect notifying the parent of a state change | call the parent callback in the same handler | [prefer] |
| Effect subscribing to an external store | `useSyncExternalStore` | [context] |
| Effect fetching data | fine — but it needs abort/ignore cleanup | [hard] |

Rule of thumb: code that runs *because the component was displayed* belongs in
an effect. Everything else belongs in an event.

- **[hard] Dependency arrays** — missing deps (stale closure) or padded deps
  (extra runs). Only report when `exhaustive-deps` is not active.
- **[hard] State that should be derived** — `useState` + `useEffect` mirroring a
  prop. Genuine resync from an external `value` change is the rare valid case,
  and it deserves a why-comment.
- **[hard] Missing effect cleanup** — subscription, timer, listener, or fetch
  with no teardown. On React 19 a ref callback can return a cleanup; use it
  instead of a paired mount/unmount effect.

### Memoization (no React Compiler)

- **[prefer] Over-memoization** — `useMemo`/`useCallback` whose result feeds no
  memoized child and is cheap to recompute. Costs more than it saves.
- **[prefer] Under-memoization** — inline object/array/function passed to a
  memoized child or a list `renderItem`: new ref every render defeats the memo.
  React Native is more sensitive to this than web — derived list data and
  `renderItem` handlers are the cases that actually pay.

With the React Compiler on, both rules invert: manual memoization is noise and
the finding is the *presence* of hand-written `useMemo`/`useCallback` that the
compiler already does.

### Role fit

`react-screen-authoring/CHECKLIST.md` §1 is the roles table: container, view,
primitive, builder, row container, behaviour hook, query hook, and what each
may import.
This rubric judges a finished file against that table; the two must never
describe different shapes. Apply this subsection when the project has
adopted the split — its lint config carries the role blocks, or
`.delivery-skills/react-screen-authoring.md` exists. Otherwise skip it and say so
in one line.

- **[hard] A container has no effects.** `useEffect` / `useLayoutEffect` in a
  `*Screen.tsx` / `*Page.tsx` → a behaviour hook, a builder, or a query hook,
  whichever the effect was standing in for.
- **[hard] A view never fetches**, directly or through a hook that does. A
  query hook or service client imported under `components/` → the container
  calls it and passes `options` / `status` / `retry` down.
- **[hard] Dependency direction is UI -> lib.** A `lib/` file importing
  `react`, `react-native`, the i18n singleton or anything under `components/`
  is the inversion. Types shared by a component and its logic live beside the
  logic.
- **[hard] Builders take `t`, `locale`, domain labels and clock values as
  arguments**, never as imports. An imported singleton or `Date.now()` inside
  a builder makes its spec untestable in Node.
- **[prefer] A write that belongs to one row is that row's.** A screen that
  keeps a pending-id set or an error map keyed by row id to show per-row
  progress → a row container that owns its mutation.
- **[prefer] Line caps, code lines only:** container 150, view and primitive
  250, hook 100. Over the cap without a file-level exception and its why →
  report; with one → do not.
- **[context] Counted exceptions.** A file-level `eslint-disable` with a why is
  a shape the project chose; report it only when the why no longer holds.

### The rest

- **[hard] List keys** — stable unique `key`/`keyExtractor`; never the array
  index for reorderable data.
- **[hard] Hooks rules** — no hooks in conditionals, loops, or after an early
  return. Always 🔴.
- **[hard] `forwardRef` on React 19** — obsolete. A function component takes
  `ref` as an ordinary prop. A new `forwardRef` in a React 19 codebase is a
  regression.
- **[context] Component doing too much** — fetch + transform + layout + 6
  `useState` in one body → split it the way `react-screen-authoring` lays
  out: derivations to a builder in `lib/`, lifecycle to a behaviour hook,
  the fetch to the container, the rest a view.
- **[prefer] Prop drilling** — a prop threaded through 3+ layers untouched →
  context or composition.
- **[hard] A component never builds an authenticated request itself.** A
  `getToken()` + `fetch` in a component bypasses the project's API client or
  query hook: the retry, the error mapping and the token refresh are gone,
  and it double-fetches when the auth SDK re-creates its token getter.
- **[context] An error boundary reports what it catches** to the project's
  crash or error reporter, or says it is display-only. A boundary that only
  renders a fallback hides the failure from everyone but the user.

## 3. Comment quality

<!-- comment-rules:start — the short form of comment-cleanup/RULES.md, the same text in each checklist -->
The default is no comment; a rename, an extracted function or a type comes
first.

- **[hard] Delete comments that restate the code or describe the change** —
  "now uses", "added", "fixed", a banner, a step number, a doc comment that
  repeats the signature or the types.
- **[hard] Delete commented-out code** — git remembers it.
- **[hard] No ticket, PR, SHA, date or link in a comment** — the code does
  not know the outside world; those live in commit messages and PR bodies.
- **[prefer] A comment that stays is one line and one of four kinds** — why
  this and not the obvious alternative, an outside constraint, a warning
  about what breaks if edited, a workaround with its removal condition. On a
  constant or a field: only units, where a number comes from, a domain term,
  or what null means, and only when a rename cannot say it.
- **[context] A missing comment** is a finding only for one of those four
  kinds, with the consequence named.
- **[context] A comment the diff removed** that was still true and one of the
  four kinds — restore it.
- **[hard] A lint, type or check suppression states its reason.**
<!-- comment-rules:end -->

In this stack:

- A restated line reads like `// set loading to true` or `// map over items`,
  or is JSDoc that repeats the prop types.
- The project layer names the files that set the bar for a comment that must
  be there.
- **[context] Mandated TODOs** — a project may require a specific TODO shape
  (for example a label-localisation marker). Check the project layer before
  flagging a TODO as a smell; the finding may be the TODO that is *missing*.

## 4. Styling & design tokens

Read the project's design doc first. The styling system (utility classes, a
theme hook, StyleSheet, CSS modules, styled-components) is whatever the
siblings use — the rule is consistency with it, not a preference.

- **[hard] Raw color literals** — `#0F766E`, `rgb(...)`, `'white'` where the
  project has a token or theme value for it.
- **[hard] Arbitrary values** — `p-[7px]`, `text-[#1C1917]`, `marginTop: 13`
  outside the project's spacing / type scale.
- **[hard] Magic numbers** — literal spacing/radius/font sizes outside the
  documented scale.
- **[hard] The project's "do not" list** — most design docs carry an explicit
  list of forbidden patterns (gradient buttons, icon grids, a banned font).
  Those are findings by definition.
- **[hard] Mixed styling systems** — a `style={{}}` object in a codebase that
  styles with classes, or a class string in one that uses StyleSheet. One
  system per file, matching the siblings.
- **[prefer] A theme-value hook only where classes cannot reach** — an
  icon `color`, `android_ripple`, an animated value. Ordinary styling goes
  through the classes or tokens the siblings use.
- **[prefer] NativeWind: `gap-*`, not `space-x-*` / `space-y-*` /
  `divide-*`.** Those utilities rely on child selectors that native support
  only partly, so the spacing silently disappears on a device.
- **[context] Do not fight a wrapper that owns layout.** A child that pads
  itself inside a screen wrapper that already pads doubles the inset; use
  the wrapper's escape-hatch prop.
- **[context] Conditional styles** — declare both branches rather than only the
  "on" state. A class that only appears conditionally can leave the base style
  undefined instead of reset.
- **[context] Native-only style props** — a few React Native props
  (`columnWrapperStyle`, `contentContainerStyle` on some lists) accept only a
  style object. Using `style` there is correct, not a token violation.

## 5. Shared-code extraction

**Run `scripts/inventory.sh` first.** When something is reusable, name the
correct destination layer. The project layer names the real directories; the
generic shape is:

| Belongs in | When |
| --- | --- |
| generic UI primitives | Styled text, button, input, chip, checkbox, skeleton — no domain knowledge |
| app-level compositions | Rows, cards, form fields, screens, empty states reused across features |
| shared hooks | A hook used by 2+ features |
| shared lib / constants | A pure util or constant used by 2+ features |
| `features/<x>/…` | Reused within one feature only |
| a shared types / schemas package | A data type or validation schema also used by the backend |

- **[prefer] Duplicated block** — same JSX/logic as another file → extract to the
  layer above.
- **[hard] Redefined type** — a type that already exists in the shared types
  package.
- **[hard] Local validation** — hand-rolled checks duplicating a shared schema.
- **[hard] Do not extract on first use.** Single-file use stays local.

## 6. TypeScript

- **[prefer] `any` / `as any`** — type it, or `unknown` + a guard.
- **[prefer] Non-null `!`** — hides a real nullable; handle the null.
- **[hard] Props typing** — a named `type <Component>Props` (or whatever the
  siblings do), not an inline object literal.
- **[prefer] Loose unions** — model exclusive states as a discriminated union,
  not independent booleans (`isLoading` + `isError` + `data` all true at once).
- **[hard] Unsafe casts** — a cast across unrelated shapes is a hidden bug.

## 7. Platform: React Native & mobile

Skip this section for a web-only component; the a11y rules move to
`aria-*` / semantic elements there.

- **[hard] Accessibility** — interactive elements need `accessibilityRole`,
  `accessibilityLabel`, and `accessibilityHint` where non-obvious; a `testID`
  when the project drives UI tests. Add `accessibilityState` for
  selected/disabled/checked controls. A `Pressable` marked `accessible` must
  carry the full spoken label — children are not individually focusable.
- **[hard] The pressable owns role and state.** When an indicator (a
  checkbox square, a radio dot, a chevron) sits inside a `Pressable`,
  `accessibilityRole` and `accessibilityState` go on the `Pressable`; the
  indicator is decoration.
- **[hard] Label quality** — the label is a noun phrase naming the control, not
  the visible text dumped verbatim and not "button" (the role already says that).
- **[hard] Tap target** — interactive rows/buttons meet the 44pt minimum.
- **[hard] Text follows the system text size.** `allowFontScaling={false}`
  needs a reason on the line; a font size under 11 has none, a theme size
  such as `text-2xs` included.
- **[prefer] A field takes a pasted value.** `contextMenuHidden` on a
  password or code field stops a password manager.
- **[hard] States** — loading, empty and error handled, not just the happy path.
- **[hard] Lists** — long/unbounded lists use a virtualized list, not `.map()`
  in a `ScrollView`. Always 🔴 when the data is unbounded.
- **[context] Safe area / insets** — padding per screen, not on the root, and a
  scrolling screen under a floating bar owes it bottom clearance.
- **[hard] No single-platform code paths** unless the project ships to one
  platform only. `Platform.OS === 'ios'` with no Android branch is a finding
  on a two-platform app.
- **[hard] Expo in a monorepo: a native package is a direct dependency of
  the app.** Autolinking reads only the app's own `package.json`. A native
  module that arrives transitively (through an auth or UI SDK) is bundled by
  Metro and works in Expo Go, then crashes a standalone build with `Cannot
  find native module`. Add it to the app's `package.json`, at the version the
  root already resolves.
- **[hard] The splash screen is hidden above the error boundary.** On Expo
  SDK 52+ it no longer hides itself; a `hideAsync()` in a component under the
  boundary never runs when that component throws, and the splash covers the
  error screen.
- **[context] Edge-to-edge on Android** — when the app draws under the status
  bar, insets are per screen; a fixed top padding on one platform only is a
  finding.

## 8. Codebase consistency

AI code type-checks and still drifts from house style. Compare to the sibling.

- **[hard] User-facing text goes through the project's i18n layer** when it
  has one — JSX text and the string props a user reads or hears
  (`accessibilityLabel`, `placeholder`, `title`). A JSX-only lint rule does
  not see a string built in a `.ts` helper.
- **[hard] Imports** — use the project's path aliases, never deep relative
  paths (`../../..`).
- **[prefer] Naming & ordering** — handler names (`handleX`), prop order, export
  style match siblings.
- **[prefer] Patterns** — same data-fetching hook, same form primitives, same
  navigation typing as neighboring files.
- **[hard] No milestone names** — nothing named after a wave, sprint, quarter or
  ticket. Names describe behaviour.
- **[prefer] One job per file** — a component file exports its component (and its
  props type), not a grab-bag of unrelated helpers.

---

## Do NOT report

- Anything ESLint already **errors** on in this project (see Tooling coverage above).
- Restating the project's instructions file as if it were a finding.
- Test recommendations the project has decided against. Check the project layer
  first — a mobile app that tests through an end-to-end flow runner only does not want RN unit
  tests suggested.
- Deep performance analysis (list virtualization internals, re-render
  profiling, Hermes) — name the concern once and point at the project's perf
  guidance, do not duplicate it.
- Arbitrary values inside a design-system primitive's own file — that is
  its implementation. Flag them at call sites, and never copy them outward.
- Style-only rewrites of untouched sibling/legacy code. Review the file in front
  of you; do not commission a migration.
