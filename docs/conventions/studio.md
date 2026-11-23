# Review interface designs in the Studio

Status: required working standard. `npm run check:studio` checks the registry and renders the home page in memory. It is part of `npm run check`.

The Studio shows what each part of INAB should look like, how far the build has come, and what is left. It owns interface design: layouts, colours, controls, wording, and the states a screen shows. Product scope stays in the [project design](../superpowers/specs/2026-10-17-inab-design.md) and architecture stays in [decisions](../README.md); a surface rule that depends on one links it instead of repeating it.

Run `npm run studio:serve` and open `http://localhost:5181/`. It builds the home page, serves only the Studio folder, and rebuilds when a design file, the registry, or the build script changes. It loads the build script afresh each time, so none of these needs a restart. `npm run studio` builds the home page without serving. Opening the built home page directly in a browser also works.

The Studio is not part of the app. The build does not include it. An in-app studio would need its own decision.

The pattern follows the Studio in the Matilda project. No Matilda code or product rules are copied.

## Two lists

- **Surfaces** are the parts of INAB a person sees: the Plan, Accounts, a Register, Reconcile, Tracking balances, setup and migration review, the open file and backups. Each surface has one locked look, or none yet, and a build status.
- **Designs** are the clickable mockups under review. One design file can hold several layouts. A surface points at the one layout that is its locked look.

## What goes in the Studio

- Interface mockups and design drafts for any surface.
- Invented data only. Follow [agent safety and private data](agent-safety.md): no household accounts, payees, amounts, or balances.
- Each mockup is one self-contained page: inline styles and scripts, no network requests, and no imports from the application source.
- A mockup switches layouts with a layout key in the address and lists its keys in a layouts tag the check reads. Prototype-only controls are labelled as prototype parts.
- Never show a count, a badge, or a balance for a capability that is not built. Unbuilt work appears as a quiet item with a "soon" label.

## Where it lives

- `src/ui/studio/registry.json`: the shared rules and the surfaces and designs lists. Nothing else lists Studio content.
- `src/ui/studio/pages/<name>.html`: the design files. A file keeps its name when its status changes.
- `src/ui/studio/index.html`: the home page. It is generated and ignored by Git; do not edit it.
- `src/ui/studio/history.md`: the owner's feedback for each review round, in order.

## Surfaces

Each surface has an identifier, a title, one plain sentence, and a status:

- `matches`: the built surface looks like the locked look. Add evidence, such as a test or a screenshot path.
- `off`: the surface is built but differs. Add a note that says what differs.
- `missing`: the surface is not built. Add a note that says what it waits for.

The locked look names a design and one of its layouts. A surface with no locked look is `missing` and the home page lists it as needing a design. Other layouts worth keeping go in options with a short note.

Each surface keeps its words in three lists, so confirmed and proposed choices stay apart:

- `rules`: what the owner confirmed.
- `proposed`: defaults that are not confirmed yet.
- `questions`: open choices. They appear under To do until they are answered.

A surface marked later shows where a planned capability will appear. It has no locked look, stays `missing`, and sits in its own section instead of To do.

The shared section holds the goals, confirmed rules, proposed defaults, and rejected ideas that apply to every surface.

## Designs

Each design has an identifier, a title, one plain sentence, a file, a kind, a date, and its layouts.

| Kind | Meaning |
| --- | --- |
| `draft` | A new idea for the owner to review. |
| `locked` | The owner accepted it. The verdict holds the owner's words and the date. |
| `archive` | No longer current. The verdict says why. The file stays as a record. |

Each layout has a key, a plain title, and a status: `locked`, `later option`, `draft`, `superseded`, or `rejected`.

## Draft, lock, ship

1. **New idea.** Add a draft design with today's date, then build its file. With the Studio serving, the home page updates as you save.
2. **The owner locks it.** Change the design to locked, record the owner's words and the date, mark the chosen layouts locked, point each affected surface at its layout, and update that surface's confirmed, proposed, and open lists. A lock means the current target; a later draft can replace it without a decision record.
3. **To do.** The home page starts with To do: drafts waiting for review, open questions, surfaces that need a design, and surfaces that are off or missing. Keep no second to-do list for designs.
4. **Ship.** The change that makes a surface match sets it to `matches` and adds its evidence.
5. **Replace.** Archive a design the owner replaced and say what replaced it.

Record each review round in the history file: what the owner liked, what changed, and the verdict.

## Plain words

The home page shows a title, one plain sentence, and a badge for each surface and design. Keep file names, command names, flags, and code identifiers out of titles, lines, and the written choices. The check rejects common path and code patterns.

## Check

`npm run check:studio` fails when a design file has no entry or an entry points to a missing file; an entry lacks a required field, has an unknown kind or status, or has a date that is not a calendar date; a locked or archived design has no verdict; a design has no layouts, a layout has an unknown status, or a listed layout is not declared in its file; a surface points at a layout that does not exist, is not marked locked, or belongs to a design that is not locked; a surface with no locked look is not `missing`, a later surface has a locked look, or a locked layout is used by no surface; an off or missing surface has no note, or a matching surface has no evidence; or a title, line, or written choice is empty or contains a path or code pattern.

The check does not judge the design or prove that a built surface matches. The owner's review does that.
