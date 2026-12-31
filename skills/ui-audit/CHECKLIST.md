# UI Audit Checklist

Eight categories. Walk them in order for each state. Each rule has a tag
and a default severity. Change the severity only with a reason:

- **[hard]**: always report. Default 🟡.
- **[prefer]**: report it. Do not report it if the screen gives a reason for it.
  Default ⚪.
- **[context]**: report it only with a concrete consequence for the user.
  Default ⚪.

Full-page screenshots are cut at an inner scroll container. Scroll it in the
walk.

Name the consequence. "This is wrong" without "because the user cannot X" is
not a finding.

## Before you start

- Read the project layer, `.delivery-skills/ui-audit.md`: the brand, the base
  components and the exceptions. An element in `Exceptions` is not a finding.
- Read the capture lines for this state first: the screenshot of each width,
  `console`, `requests`, `overflow`, `geometry`, `rawKeys`, `standIns`,
  `axe` and `brokenImages`.
  `findings.mjs` makes findings from these lines. Do not find them again.
- Read the component file that the map names for the screen. The suspected
  source of a finding comes from it.
- Find the shared component or style that causes the defect. Use its path in
  `rootCause`. One shared cause gives one group, so one fix closes many
  findings.
- A state that you cannot reach is `UNREACHED: <reason>`. A write check on a
  shared instance is `SKIPPED: shared`. Never drop a state.

## Severity

| Severity | Value | When |
| --- | --- | --- |
| 🔴 | `red` | The user cannot finish the task, the app loses data, or the app shows wrong data |
| 🟡 | `yellow` | A visible defect that a user sees and remembers |
| ⚪ | `white` | Polish. The user finishes the task and does not see a defect |

Always 🔴 (a rule that is always 🔴 here overrides its tag):

- A blank screen, a crash or a screen that never stops loading.
- Data that the screen shows wrong: a wrong record, a wrong total, a wrong
  date.
- Input that the app loses: a dialog that closes on a click outside and
  removes what the user typed, with no warning.
- A delete or a send with no confirmation step.

## 1. Broken

- **[hard] Dead control.** A button, link or menu item does nothing, or it
  goes to a 404 or an error page.
- **[hard] Dialog does not open or does not close.** Test the close button,
  `Escape` and the cancel button.
- **[hard] Data not shown.** The request succeeds, but the screen shows
  nothing or shows a placeholder.
- **[hard] Wrong data.** A value on the screen is not the same as the value
  in the record, the list or the detail screen. A total is not the sum of
  the rows that a filter leaves.
- **[hard] Role mismatch.** A role sees an entry point, and the action then
  fails with a 403, a blank screen or a dead button. A hidden entry point for
  that role is correct. The audit uses one role. Do not compare roles unless
  the map has more than one.
- **[hard] Action that does not finish.** A save, filter or search shows no
  result and no error.

## 2. Forms

- **[hard] No validation message.** An empty or invalid value gives no message,
  or the message is not near the field.
- **[hard] Wrong validation.** A valid value is refused, or an invalid value
  is accepted.
- **[hard] Submit with invalid data.** The submit button is enabled and
  sends a form that the server then refuses.
- **[hard] Lost input.** Close, cancel or a route change removes typed input
  with no warning. A refused submit clears the form.
- **[hard] Error that stays.** The message stays after the user corrects the
  field, so a valid value looks wrong.
- **[prefer] Paste refused.** A field refuses a pasted value: a password or a
  code from a message.
- **[prefer] Failure only in a message that goes away.** A failed save shows
  only a toast that closes, and nothing is left on the form.
- **[prefer] Required field not marked.** The user finds out only after the
  submit.
- **[prefer] Wrong mask or format.** A phone, date or number field accepts
  a format that the app cannot use, or it shows a format that the user does
  not know.
- **[context] No feedback after submit.** The user does not know if the save
  worked.

## 3. Layout

`overflow` in the capture lines covers horizontal overflow and clipped text
that the DOM shows. `geometry` covers crowded rows, text flush under a list,
a note at the weight of the name, cut text, small controls at phone
width, text under 11 px, a heading nearer to the block before it, and a
layout that moves under the pointer. Report here what the screenshot shows
and these checks do not.

- **[hard] Broken at 390 px.** Content is out of the screen, a control cannot
  be touched, or a table has no scroll.
- **[hard] Overlap.** One element covers another, and the user cannot read it
  or click it.
- **[hard] Sticky element covers content.** A header, footer or toast hides
  the field or button that the user needs.
- **[hard] Scroll trap.** The user cannot scroll to the end of a dialog or a
  panel.
- **[prefer] Content jumps.** The layout moves after the load, and the user
  clicks the wrong element.
- **[context] Clipping.** Text is cut, and the cut part is the information
  that the user needs.

## 4. States

- **[hard] Spinner that never ends.** The load fails, and the screen shows
  the spinner for all time.
- **[hard] No error state.** A failed request shows an empty screen, not an
  error with a next step.
- **[prefer] No empty state.** An empty list shows only a table header, with
  no text that says the list is empty.
- **[prefer] No loading state.** The screen shows an empty list or zeros
  before the data comes. The user reads that as "no data".
- **[hard] Long text breaks the layout.** A long name, title or comment pushes
  controls out of the screen or covers them.
- **[context] Empty record.** A record with no optional fields shows
  `undefined`, `null`, `NaN` or an empty label.

## 5. Consistency

Compare the state with the base components and the brand in the project
layer.

- **[hard] Two component libraries on one screen.** For example, a native
  `<select>` next to the base select component.
- **[prefer] Control not from the base components.** A button, input or
  dialog that looks different from the same control on other screens.
  `consistency.mjs` lists each look and `components.mjs` lists each raw
  element in the code. Do not report them again. Judge only a measured
  flag: if the variant is deliberate, add a layer exception.
- **[prefer] Colour not from the brand.** The capture measures colours
  against the layer `palette`. Judge only a measured flag: if the colour is
  deliberate, add a layer exception.
- **[context] Spacing or size.** The capture measures font sizes. Judge only
  a measured flag. Report spacing or control height that is different from
  the other screens only when the user sees it at normal zoom.
- **[context] Same action, different name.** One screen says `Save`, and
  the next says `Apply` for the same action.

## 6. Text

`rawKeys` in the capture lines covers raw i18n keys that match the layer
patterns. Report here only keys that the patterns do not match. `standIns`
covers `lorem ipsum`, `TBD`, an unfilled `{{name}}` and a bare `undefined`,
`null` or `NaN`.

- **[hard] Mixed languages.** One screen shows two UI languages. User data in
  another language is not a finding.
- **[hard] Wrong label for a value.** A raw enum value (`IN_PROGRESS`), an
  ISO date or an unformatted phone number in the UI.
- **[prefer] Wrong date or number format.** A format that is not the format
  of the UI language.
- **[prefer] Typo in UI copy.** Typos in user data are not a finding.
- **[context] Unclear copy.** A label or message that does not tell the user
  what happens or what to do next.

## 7. Accessibility

`axe` in the capture lines covers the serious and critical rules, such as
`label` and `button-name`, and `heading-order`. `geometry` covers a control
that looks the same with the focus of the Tab key, and a control with the
focus under a fixed or sticky element; it does not walk a `WALK` state.
Report here only what these cannot see.

- **[hard] Keyboard trap in a dialog.** `Tab` leaves the dialog, or `Escape`
  does not close it.
- **[hard] No visible focus.** The user cannot see which control has focus.
- **[prefer] Focus not returned.** After a dialog closes, the focus does not
  go back to the control that opened it.
- **[context] Order of focus.** `Tab` moves in an order that is different from
  the order on the screen.

## 8. Friction

Report friction only with a named consequence. All rules are [context].

- **[context] Dead end.** A screen with no way back or no next step, other
  than the browser back button.
- **[context] Action the user cannot find.** The action is in a menu with no
  label, or it appears only on hover.
- **[context] No confirmation before a destructive action.** A delete or a
  send is always 🔴 (see Severity). Other actions are ⚪.
- **[context] Too many steps.** A frequent task needs more steps than the
  same task on another screen.

---

## Do not report

- An element that the project layer lists in `Exceptions`.
- A difference of less than 2 px.
- Taste, or a design that works and could be better. It goes to the design
  review, [DESIGN.md](DESIGN.md), not into these categories.
- A defect that is already a finding, on another screen or at another width.
  Use the same `rootCause` and `symptom`. `findings.mjs` adds it as an
  occurrence.
- A defect that the capture lines already report: console errors, failed
  requests, overflow, geometry, raw keys that match the layer patterns,
  stand-in text, axe serious and critical rules, broken images.
- A fix. The audit finds defects. It does not change code.
