# Notices

This plugin contains work derived from the projects below. Each names its license.

## gstack — Copyright (c) 2026 Garry Tan — MIT License

https://github.com/garrytan/gstack

Derived and rewritten:

- `skills/ui-audit/scripts/checks.mjs`, `geometryScript`: the list detection and the thresholds of
  the app profile of `gstack-design-lint` (`lib/design-lint/render-probe-app.ts`): `row-crowding`,
  `copy-flush-under-list`, `note-in-row-weight`, `small-hit-area` and `text-clipped`.
- `skills/ui-audit/scripts/layer.mjs`: the rule that an exception needs a reason, from the
  waivers of the same lint.
- `skills/ui-audit/DESIGN.md`: the orientation test, the task score and the rules for an app,
  from the `design-review` skill.

## hallmark — Copyright (c) 2026 Hallmark contributors — MIT License

https://github.com/Nutlope/hallmark

gstack's design lint is itself derived from hallmark's `sloplint`.

## impeccable — Copyright 2025 Paul Bakaus — Apache License 2.0

https://github.com/pbakaus/impeccable

Ideas and thresholds only, written again in JavaScript; no code is copied.

- `skills/ui-audit/scripts/checks.mjs`, `geometryScript`: `undersized-text` (11 px) and
  `heading-rhythm` (12 px, two headings on a screen, a heading 200 px wide or more), from
  `crates/core/src/browser/page_checks.rs`.
- `skills/ui-audit/scripts/checks.mjs`, `hoverStartScript` and `hoverStepScript`: a forced hover
  and the 0.5 px limit on the boxes around the control, from `crates/browser/src/hover_shift.rs`.

The license: https://www.apache.org/licenses/LICENSE-2.0

## taste-skill — Copyright (c) 2026 Leonxlnx — MIT License

https://github.com/Leonxlnx/taste-skill

Derived and rewritten:

- `skills/ui-audit/scripts/checks.mjs`, `focusStepScript` and `standIns`: the checks `focus-visible`,
  `focus-hidden` and `placeholder` of `skills/taste-skill/scripts/consistency.mjs`.

## ui-ux-pro-max — Copyright (c) 2024 Next Level Builder — MIT License

https://github.com/nextlevelbuilder/ui-ux-pro-max-skill

Derived and rewritten:

- `skills/ui-audit/CHECKLIST.md`, section 2, and the rules `paste-block` and `enter-key` of
  `skills/react-review/scripts/rules/`: rows 120 and 131 to 138 of
  `src/ui-ux-pro-max/data/ux-guidelines.csv`.

## MIT License text

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
