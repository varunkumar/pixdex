# Documentation style

Read this file before you write or change a document. `scripts/check-docs.mjs` enforces the limits in the pre-commit
hook.

## Language

- Use [ASD-STE100 Simplified Technical English](https://en.wikipedia.org/wiki/Simplified_Technical_English).
- Use active voice and simple tenses. Put one idea in each sentence.
- Use at most 20 words in an instruction and 25 words in a description.
- Use one term for one thing.
- Do not use em dashes.
- Do not change code, identifiers or quoted text.

## Where a fact goes

Each fact has one home. Link to it from other places. Do not copy it.

| Fact | Home |
|---|---|
| What the product does and quick setup | `README.md` |
| How a person uses a feature | a guide, `docs/*.md` |
| Rules, routes, files and costs of one area | an agent note, `docs/agents/*.md` |
| Parts, data flow and configuration | `docs/architecture.md` |
| Commands, hooks and conventions | `docs/development.md` |
| Deploys and first-time rollout | `docs/deployment.md` |
| A core rule for all agents | `AGENTS.md` |
| Why a design was selected | `docs/superpowers/` (an archive) |

## What to write

Write a fact only if a reader needs it to use or change the product.

- Write the current behaviour. Delete the old text. Git keeps the history.
- Do not repeat what the code shows: function bodies, component props or test lists.
- Do not write a log of your work, your review or your test session.
- Keep each binding rule with its reason, in one line if possible.
- Keep a measured cost as numbers, with its setup and date. Say what you did not measure.
- Change the applicable text. Do not add a paragraph at the end.

## Structure

An agent note has these parts, in this order. Omit a part that is empty.

1. Title, then one line: when to read the note.
2. `## Parts`: a table of files and routes.
3. `## Rules`: the binding rules. A change must not break them.
4. `## Behaviour`: facts that the code does not make clear. Group them with `###` headings.
5. `## Costs`: Worker CPU, D1 rows, and measured values.

A guide has one section for each task. Use numbered steps for instructions and a list for facts.

- Use a table for values, routes, files and measurements.
- Use a list item of one to three lines. Do not write a paragraph of more than five lines.
- Wrap prose at 120 characters.

## Limits

| File | Words |
|---|---|
| `AGENTS.md` | 2000 (also 200 lines) |
| `README.md` | 800 |
| `docs/agents/*.md` | 1600 |
| All other documents | 1500 |

A prose line has 120 characters at most. A table row has 300 at most.

If a file passes its limit, remove repeated or old text first. Then split the file by area. Do not raise a limit. Do
not join lines or make dense text to pass the check. If you add an agent note, add it to the table in `AGENTS.md`.
