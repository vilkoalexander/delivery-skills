# Design Review

The second rubric of the audit. [CHECKLIST.md](CHECKLIST.md) finds defects:
what is broken. This file finds weak design: what works, and a product owner
or a designer would still change.

A design finding is an opinion. It names one principle, one consequence for
the user and one proposal. It is never 🔴. The report shows these findings
in their own section, apart from the defects.

## Before you start

- Read the packet of the screen: `packet.mjs --screen <id>`.
  - `design.users`: who uses the app, and on which device.
  - `design.references` and `design.principles`: the taste of the owner.
    These win over your own taste.
  - `brand`: the rules that each page keeps.
  - `variants`: the looks on this screen that few other screens share.
  - `rawControls`: raw elements in the code of this screen.
- Look at each screenshot of the packet, at each width. Do not open the app.
- Judge the screen, not each state. A dialog or a form is part of its screen.
- Give five findings at most for one screen. Keep the five that change the
  most for the user.

## Principles

Ask each question. Report only a "no" that you can show on the screenshot.

| `principle` | Question |
| --- | --- |
| `purpose` | Does the screen have one job, and does the user see it in three seconds? |
| `hierarchy` | Is the most important thing the largest or the first? Do the title, the data and the actions have different weights? |
| `primary-action` | Is there one main action, and does it look different from the other actions? |
| `grouping` | Are related things near each other and aligned? Are unrelated things apart? |
| `density` | Is the space used well for these users: not empty on a desktop, not crowded on a phone? |
| `affordance` | Does each control look like what it does? Does text that is not a control look like text? |
| `feedback` | Does the screen show where the user is, what is selected and what happened? |
| `wording` | Are the labels the words of the user, short, and the same for the same thing? |
| `defaults` | Does the screen fill in what it can know, and remember what the user chose? |
| `flow` | Does a task go from start to end with no detour, no dead end and no repeated input? |
| `taste` | Does the screen keep the references and the principles of the layer? Quote the one it breaks. |

Use `taste` only with a quote from the layer. With an empty `design` in the
layer, do not use it.

### The orientation test

Do it for each screen, on the first screenshot only. A user lands on this
screen with no context. Can the user tell at once:

1. which app and which part of it this is;
2. which page this is;
3. what the main sections of the page are;
4. what the user can do here;
5. where this page is in the app (a selected menu item, a breadcrumb);
6. how to search or to go back.

Six: no finding. Four or five: one ⚪ finding that names what is missing.
Three or fewer: one 🟡 finding. Use `purpose` for 1 to 4 and `feedback` for
5 and 6.

### An app is not a landing page

For a screen where the user works with data:

- The data is the content. A card, a border or an icon needs a job.
- Dense and readable is correct. Large empty bands are not.
- One accent colour, and it marks the action or the selection.
- A section heading says what the area is or what the user can do there.
- A label stays visible when its field has a value. A placeholder is not a
  label.
- A heading is nearer to its own section than to the one before it.

## Tasks

`tasks` in the packet lists the feature files of the area. Each file is one
task of a user. For each task:

1. Read its `Reach` and `Drive` sections.
2. Follow the task through the screenshots of its states, in that order.
3. Keep a score for the task. Start at 70. Write one line for each step
   that changes it.

   | The step | Change |
   | --- | --- |
   | Hides what the user needs for this step | −15 |
   | Puts a screen, a tour or a confirmation in the way that the task does not need | −15 |
   | Refuses a correct value because of its format, such as dashes in a phone number | −10 |
   | Asks for what the app knows or the task does not need | −10 |
   | Offers a choice that the user cannot tell apart | −5 |
   | Makes the next step obvious | +10 |
   | Recovers from an error and says how to correct it | +10 |
   | Saves a step: a direct link, a default, a remembered value | +5 |

4. Report each step that takes 10 or more, with `principle: "flow"`.
   `screen` and `state` are where the step starts. Give the score line in
   `consequence`, such as "enrol a person: 70 → 45 at step 3".
5. Report one finding for the task when it ends under 30, with the list of
   the steps.

The number does not go in the report alone. The steps that changed it do.

With no feature files, say so in the result and do not guess the tasks.

## A design finding

The example is [`examples/design-finding.json`](examples/design-finding.json): a list with one finding.

- `severity` is `yellow` when a user of the app would see the problem with
  no help. Else it is `white`.
- `rootCause` is the shared component when one causes the problem on many
  screens. Else it is `design <principle> <screen>`.
- `width` is absent when the problem shows at each width.
- `basis` is always `judged`. `findings.mjs` sets it.

## Do not report

- A defect. It goes to the checklist categories.
- A look that `variants` already shows. The consistency table has it. Report
  it only when it causes one of the problems above.
- A change with no consequence that you can name.
- A redesign. One proposal changes one thing.

The orientation test, the task score and the rules for an app are adapted
from gstack's design review. See `NOTICE.md` in the plugin root.
