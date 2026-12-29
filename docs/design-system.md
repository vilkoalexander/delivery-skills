# Design system

The `design-system` skill scores the design system of a web repository from
its code. The code is the source of truth: the skill reads no design file
and starts no browser.

Use it when UI fixes do not hold. If a page has its own colours, its own
buttons and its own spacing, a fix is made on each page and the next page
breaks it again. With a design system a fix is made in one token or one
component, and each page follows.

[![The five layers, and how the skill works](../diagrams/design-system.svg)](../diagrams/design-system.svg)

## What you want to be true at the end

1. A UI fix is made in one place: a token or a component.
2. A page holds no look. It arranges patterns and domain components, and its
   layout rules use tokens.
3. A new screen is assembled from the patterns. Nobody can make a sixth look
   of a button.

## The five layers

| Layer | Examples | Knows the product |
| --- | --- | --- |
| `tokens` | colours, spacing, type | no |
| `base` | button, input, select | no |
| `patterns` | table, dialog shell, page header | no |
| `domain` | a person picker, the details of one record | yes |
| `pages` | routes and their dialogs | yes |

A layer imports only from the layers above it in the table. The first three
import no product code: you can move them to another product.

## What makes it a system and not a list of components

1. **One direction.** The rule of imports above, and a check that counts
   each import against it.
2. **Tokens in two tiers.** Raw values (`blue-600`, `8px`), then meanings
   (`text-muted`, `surface`, `gap-md`). Components use the meanings. A new
   theme is then one change.
3. **Closed scales.** Colour, type, spacing, radius, shadow, layer order,
   breakpoints and durations are each a short set, not each value that the
   code happens to hold.
4. **A contract for each component.** Named variants and sizes, typed
   inputs, each text an input, and no input that passes a class, a style or
   a colour to the inside.
5. **Composition.** A pattern is made of base components. A domain component
   is made of patterns. Nothing uses a raw element to make its own look.
6. **Behaviour in the lower layers.** Focus, keyboard, contrast, and the
   loading, empty and error states are in base components and patterns, so
   each page gets them.
7. **Checked, not described.** The rules are scripts and a gate. No document
   repeats what the code says.

## How `evaluate` works

Ask Claude to "evaluate the design system". Scripts do the work:

| Script | Gives |
| --- | --- |
| `detect.mjs` | The stack: framework, styling, component library, workshop, lint |
| `values.mjs` | Each literal style value by family, each variable with its uses, each raw value |
| `inventory.mjs` | Each component with its layer, inputs, stories, the raw elements that a base component replaces, and each import against the direction |
| `scorecard.mjs` | A status for each line of the [rubric](../skills/design-system/CHECKLIST.md) |
| `measure.mjs` | The four numbers of the gate |

Claude does two things, and a script checks both. It gives a layer to each
component that no rule could sort. It answers the four judged lines of the
rubric from the files that the script names. A script refuses an answer with
no reason.

The first run writes `.delivery-skills/design-system.json`: which directory
is which layer, what is product code, and which component replaces which
raw element. Read it in `git diff` and correct it: each number depends on
it. See [Set up your project](project-setup.md#design-system).

The skill reads Angular and React components with text patterns, not a
compiler, and CSS, SCSS, Less, style attributes and Tailwind classes. A
component that it cannot follow is in a `NOT READ` line. With another framework it still counts the values and the
raw elements, and says `stack: unknown` for the components. Styles written
in JavaScript are not read.

## How to read the scorecard

- A base component or a pattern is **stable** when each line of the rubric
  passes. If not, it is a **candidate**, with the lines that fail.
- A line is **measured** by a script or **judged** by Claude. The scorecard
  keeps the two apart.
- **Not measured** is not a pass. Seven lines need a workshop (Storybook)
  and a browser: narrow width, axe, keyboard, the layers that open, the
  Docs page, the screenshot baseline and the workshop build. No component
  is stable until they are measured.
- The system lines show how far the pages are: **usage** (how many buttons
  are the button component), **conformance** (places that change a component
  from outside), **raw values**, and imports against the **direction**.
- `--before <directory>` compares two scorecards: `usage 41% → 78%`.

- A **MESS** line says what is wrong with the values of one family, as a
  count: groups of colours that look the same, named colours used nowhere,
  a text size with many line heights, values off the 4 px grid, shadows
  with two light directions, stacking numbers with no name.

What a repository cannot show is not scored: trust, funding, governance.

## The gate

`measure.mjs check` compares each changed file with the base commit: raw
values, raw elements, imports against the direction, and states with no
story. A number that goes up fails the gate, and no number is stored.
Add it to the static gate when you want each delivery chunk to hold the
line.

## With the UI audit

`ui-audit` looks at the running app and lists defects. `design-system` looks
at the code and scores its structure. They share code and results:

- One library is for both skills, `skills/delivery-pipeline/scripts/lib/ui/`:
  it reads templates, checks a layer file and its exceptions, loads the
  browser, and holds the page scripts that both use. `browser.sh` in
  `skills/delivery-pipeline/scripts/` installs the browser.
- `artifacts.mjs` keeps an index of what each skill made
  (`.delivery-skills/.artifacts.json`, which git ignores): the map, the capture and
  the findings of the audit, the inventory and the scorecard of the design
  system. `artifacts.mjs get <kind>` gives the path and how many commits
  are newer than it; a Node script uses `find(kind)` of the same file. No
  skill reads a result of the other one by its file name.
- `design-system` runs the capture of `ui-audit` for the comparison of
  screens. `ui-audit` imports nothing from `design-system`.

`skills/design-system/examples/made/` holds one example of each file that a
stage writes and another stage or skill reads: the inventory, the values,
the scorecard, the two question lists and the draft. They are the real
output on the test fixture, and a test fails when one differs.

In `skills/design-system/scripts/`, a file is a command line and nothing
more. The code is in `scripts/lib/`, and no command line imports another
one.

The order on a repository that has no system:

1. `ui-audit`. It gives the list of defects, and the capture: a screenshot
   and a copy of each screen.
2. `design-system`: `evaluate`, `design`, `build` (the workshop, the tokens,
   the components), `migrate`. The guide and the comparison of screens use
   the capture of step 1.
3. `ui-audit` again. A finding that is left names one component, not forty
   pages.

## The guide

The skill can explain why each step exists. It asks one time at the start;
the guide is optional and no stage needs it.

| File | What it shows | Needs |
| --- | --- | --- |
| `guide.html` | One part for each principle: layers, one value for one decision, scales, type, roles, usage, states, contracts, structure before taste. Each part has a picture made from the values of your repository | `evaluate` |
| `story.html` | Real screens of your app. Each step puts a mark on the elements that show one principle: a gap 1 px from a more used gap, a colour that the eye reads as another, each font size, each raw element beside a system component. A button shows the screen after the merges you approved | the capture of `ui-audit`, and the draft of `design` |

The marks are not typed by the agent. `story.mjs` reads the computed styles
of the screen copy and the near values of the draft. The idea of a story on
the real screen comes from the `unslop` skill of Damir Sokolovsky.

The values the skill reads are in fifteen families: colour, font family,
font size, font weight, line height, letter spacing, spacing, radius,
border width, shadow, opacity, z-index, breakpoint, duration and easing.
Width and height are not a family: on a page they are layout.

## How `design` works

Ask Claude to "design the design system". It runs `evaluate` first, then:

| Script | Gives |
| --- | --- |
| `proposal.mjs draft` | The whole draft: each value that becomes a token, with a name from a rule; the groups of near values; components that may do one job; elements with no component; the contract of each base component and pattern. With it, a list of questions, each with a closed set of answers |
| `proposal.mjs build` | `proposal.json`, from the draft and the answers. It refuses an answer that is not one of the choices or has no reason |
| `page.mjs` | `proposal.html` for a person who did not see the run: what to decide, each merge as today and after with its reason from `decisions.json`, the component changes, one row per kind of value, then the full list folded |
| `state.mjs` | The approval: the hash of the proposal and the date |

Claude only answers the questions, in `decisions.json`: are two near values
one value, which role a colour has, do two components do the same job,
which layer an unsorted component has, and names for variants that are
numbers.

The values are a copy of the app of today. A value that exists becomes a
token with the same value. Only a **merge** changes a pixel, and the page
lists each merge with the count of uses it moves.

Then the skill stops and you read the page. This is **Stop 1**. Each stop
asks one plain question and says what each answer starts. To correct the
proposal, say what is wrong: Claude changes the layer file or an answer and
builds the proposal again. When you approve, the hash of `proposal.json` is recorded. A later
stage does not start when the proposal changed after the approval.

### A copy of today, or a designed scale

The proposal is a copy of the values of today. For spacing and for text
sizes the draft also offers a designed scale: spacing on a 4 px grid, text
sizes on the steps 12, 14, 16, 18, 20, 24, 30, 36, 48, 60, 72 px. The
question gives the count of places that would move. `designed` is a set of
merges, so the page shows each of them and `migrate` allows them on the
screens. Only the human chooses it. Colours, shadows and stacking have no
designed scale yet: for them the scorecard says what is wrong.

## How `build` works

`build` changes the app, so `chunked-delivery` runs it. The skill gives the
plan and the checks.

| Script | Does |
| --- | --- |
| `chunks.mjs` | Turns the approved proposal into `chunks.json`: the workshop first, then one chunk for each token family that changes, then one for each base component and each pattern. A component comes after each component it uses. Each chunk has its task lines and its checks. Each chunk also has `after`: the workshop, the tokens and the components that it uses. Thus `chunked-delivery` can build components that do not use each other at the same time. The workshop, a token family, and a chunk with a codemod or a lint ban run alone |
| `workshop.mjs` | Finds Storybook and builds it into `.delivery-skills/design-system/workshop/`. In an Nx workspace the build runs with the Nx cache off, because Nx refuses an output directory outside its workspace |
| `workshop.mjs running` | Reads `index.json` of the dev workshop that you open, at `workshop.url` of the layer file. Fails with the error text of the server when the index is broken, and when a built story is not there. With no `url` it prints `NOT CHECKED` |
| `stories.mjs check` | Fails for a component with no story for a required state |
| `stories.mjs shoot` | Opens each story at 1280 and 320 px wide: a screenshot, overflow, axe, keyboard and focus. It waits until two frames in a row are equal, so a background or an icon that comes late is in the shot. A story that throws is `error`; a story that does not come to rest in 3 s is `unstable`. Then it puts the pointer on the first interactive element (`<id>@1280.hover.png`) and clicks up to three elements that open a layer (`<id>@1280.open-<n>.png`): a click that changes no pixel, or a layer that is not visible or is cut by the viewport, is a problem of the story. It also opens the Docs page of each component (`<id>@1280.docs.png`): a page that is empty or writes an error is `error` |
| `stories.mjs shots --only <names>` | Lists each picture of the named components, for the reader |
| `stories.mjs compare --only <names>` | Fails when a story of another component changed against the baseline. `--wave <names>` names the components of the chunks that are built at the same time: a change there does not fail, and its own chunk judges it |
| `stories.mjs accept --only <names>` | Makes the shots of the named components the baseline. Needs the approval of the design |

The baseline, `.delivery-skills/design-system/baseline/`, is committed. The
built workshop and the shots are not.

A chunk of one component is done when the workshop builds, each required
state has a story, no story of another component changed, and the scorecard
has the component as `stable`. The implementer of the chunk also reads each
picture of its components and names the files in its report, and runs
`workshop.mjs running`. A count of stories that are `ok` does not show a
menu that opens with no body. With the workshop, the scorecard also
measures the seven lines that need it: `narrow`, `axe`, `keyboard`,
`opens`, `docs`, `baseline` and `workshop-builds`. `workshop.mjs build` and `stories.mjs
shoot` need no approval, so an evaluation can measure them too.

A merge of two values changes pixels on purpose. The chunk of that token
family lists the stories that changed; you look at each one before it is
accepted.

Angular, React and React Native have a workshop in this version. For
another framework the stage ends with the proposal.

A React Native project gets a web workshop: Storybook with the framework
`@storybook/react-native-web-vite` in `.storybook`, which `storybook build`
builds into a static site. An on-device Storybook (`.rnstorybook`) has no
static build, so it stays beside the web one and the checks do not read it.
The story of a React Native component in a browser proves the layout, the
tokens, the states and the axe result of the web render. It does not prove
behaviour that only the device has, or the fonts of the platform.

## How `migrate` works

`migrate` moves the domain components and the pages to the system. It
needs each component of `build` to be stable.

| Script | Does |
| --- | --- |
| `screens.mjs baseline` | Runs the capture of the UI audit before `build` changes a file, and keeps it in `.delivery-skills/design-system/screens/` |
| `screens.mjs settle` | At the start of `migrate`: compares each screen with the approved merges allowed, and makes the result the new baseline. It fails when `build` changed a screen in a way that no merge explains |
| `areas.mjs` | Turns the findings of the meter into `areas.json`: domain components first, then pages, one area for each chunk. The area of a file is the area of the audit screens that show it; a file that screens of several areas show goes to a `shared` chunk, which runs first; a file that no screen shows is grouped by its directory. An area with more than 25 files is split. The first chunk is the smallest one that names a screen. Each chunk names the screens that show its files. Chunks that share a screen have `after`, so `chunked-delivery` builds only chunks with different screens at the same time |
| `screens.mjs compare --named <screens>` | Captures again. Fails when a screen that the chunk does not name changed, when a named screen changed in a way that no approved merge explains, or when a state can no longer be reached. `--wave <screens>` names the screens of the chunks that are built at the same time: a change there does not fail, and its own chunk judges it |
| `screens.mjs accept --named <screens>` | Makes the new capture of the named screens the baseline |

What is compared: the look of each control and the geometry of the screen,
not the number of records in a list. A merge explains a change only on the
property it was used with: a merge of a text colour does not explain a
border. On a shared instance a size is compared only when the stylesheet
fixes it, not when it follows the text. Pixels are compared only on an
instance that is not shared; on a shared one the output says `pixels: not
compared`. A state that needs a walk is listed as `NOT COMPARED`, and the
chunk asks for that walk.

**Stop 2** is after the first area. You look at what changed on its
screens, and correct the layer or the proposal, or approve. The other
areas run after that.

The screen baseline holds what was on the screens, so git does not keep it.
After the last area, run the UI audit again: with no `components` in its
own layer it takes the base components from the inventory of this skill.
