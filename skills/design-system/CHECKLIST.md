# Design System Checklist

The rubric of the design system. `scripts/scorecard.mjs` reads this file:
each line has an id, and the script gives each id a status. The status is
computed on each run and stored nowhere.

- **measured**: a script decides. The agent does not change the result.
- **judged**: the agent reads the evidence files that `to-judge.json` names,
  answers the question of the line, and writes the verdict with its reason
  in `judged.json`.

| Status | Meaning |
| --- | --- |
| `pass` | The line is true |
| `fail` | The line is not true; the detail says where |
| `not-measured` | The script could not decide; the detail says what is necessary. It is never a pass |
| `not-applicable` | The line does not apply to this component |
| `to-judge` | A judged line with no verdict in `judged.json` |

## A component

For each base component and each pattern. A component is `stable` when each
line is `pass` or `not-applicable`. If not, it is a `candidate`.

| Id | Line | How it is decided | Question for a judged line |
| --- | --- | --- | --- |
| `tokens-only` | Its styles use tokens only | measured: no raw value in its style and template files | |
| `no-product` | It imports no product code and nothing from a higher layer | measured: no import that matches `product`, and no import of a later layer | |
| `composes-lower` | A pattern uses base components, not raw elements | measured: its template has no element that a base component replaces | |
| `states` | Each variant has a story in each required state | measured: a story name holds each required state, and the story file holds each value of each variant input | |
| `content` | Stories with long content, short content and no content | measured: story names hold `long`, `short` and `empty`. Not applicable to a component with no text | |
| `narrow` | No overflow and no cut text in each story at 320 px | measured in the workshop: no overflow row of its stories at 320 px in `stories.json` | |
| `axe` | No axe violation in each story; text contrast 4.5:1, controls 3:1 | measured in the workshop: no axe row of its stories in `stories.json` | |
| `keyboard` | Each interactive story works with the keyboard and shows the focus | measured in the workshop: the Tab key reaches each focusable element of each story, and each one changes its look with the focus. Not applicable to a component with no focusable element | |
| `opens` | Each element that opens a layer shows the layer | measured in the workshop: a click on each such element of each story changes the picture, and the layer is visible and inside the viewport. Not applicable to a component with no such element | |
| `docs` | Its Docs page renders | measured in the workshop: the Docs page of its stories has content and writes no error. Not applicable to a component with no Docs page | |
| `typed-inputs` | Inputs are typed; variants and sizes are named values | measured: each input has a type, and each variant input is a union of named values | |
| `no-passthrough` | No input passes a class, a style or a colour to the inside | measured: no `class`, `className`, `style`, `sx` or `color` input goes to an element of the template | |
| `text-inputs` | Each text is an input | measured: the template has no literal text | |
| `baseline` | A screenshot of each story is in the baseline | measured in the workshop: each story is `ok` and has `baseline: same` in `stories.json`, which is the result of the comparison with the baseline | |
| `family` | States look like one family; the variants differ for a reason | judged, on the stories and the style file | Do the states and variants of this component use the same tokens for the same job, and does each variant differ from the others for a reason that its name gives? |
| `composes` | It sits correctly beside and inside other components | judged, on a story that composes it | Does a story show this component beside or inside another component, and does the component set no margin and no fixed width that the parent must undo? |

## The system

| Id | Line | How it is decided | Question for a judged line |
| --- | --- | --- | --- |
| `usage` | The share of element instances outside the base layer that are system components, for each element type | measured: uses of the component against uses plus raw elements | |
| `conformance` | No place changes the look of a system component from outside | measured: `::ng-deep`, `:deep(` and `!important` in styles of domain, pages and no layer, and a class or a style on a system component there | |
| `raw-values` | No raw value outside the token files | measured: the count of `values.mjs` | |
| `scale-ratio` | Each family has no more distinct values than tokens | measured: for each family, distinct values against tokens | |
| `token-misuse` | No token that nothing uses | measured: tokens with no use. Not measured while the layer names no token files | |
| `direction` | No import against the direction of the layers | measured: the count of `inventory.mjs` | |
| `duplicates` | No two components with the same purpose | judged, from the inventory | Does the inventory hold two components that do the same job for the user, under different names or in different directories? Name them. |
| `stable-share` | Each base component and each pattern is stable | measured: stable components against all | |
| `workshop-builds` | The workshop builds | measured in the workshop: `workshop.json` of the last build has `built: true`, and the code did not change after that build | |
| `naming` | Names are roles; each scale has steps that follow a rule | judged, from the token files | Do the token names say what a value is for and not what it is, and do the steps of each scale follow one rule? |

## What is not evaluated

What a repository cannot show: whether the team trusts the system, funding,
governance, support, and design files.
