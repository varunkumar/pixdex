# People

## Name faces

The People page (`/people`) shows named people and groups of similar unnamed faces.

1. Name a group, or add it to a person.
2. Keep the tab open until the progress card goes away. PixdeX searches for more faces of that person.

- The "People" card on a photo names or corrects its faces. "Show people on photo" shows numbered boxes.
- The index process also matches new faces to named people.
- The galaxy icon shows how people connect through shared photos. See [shows](shows.md#people-galaxy).

## Person pages

- Photos sort by date, rating or name. The "Faces" tab shows only the faces of that person, in the same order.
- A click on a face opens its photo.
- The "Set as cover" icon selects the picture of the person. The current cover has a blue "Cover" badge. If you remove
  that face, the largest confirmed face is the cover again.
- Only the creator of the person can set a cover, or confirm and reject faces. Other viewers can only look.

## Matching

- Matching never changes a confirmed face.
- A search after a name change examines unnamed faces. After a correction, it also examines the automatic matches of
  the first person.
- "Re-run matching" also examines all automatic matches. It takes more time.
- Groups and matching ignore unclear faces and very small faces.
- Matching uses up to 30 confirmed faces of each person, from different years.

## Correct and review

- "Not X" rejects a match permanently.
- "Remove name" removes the name from a confirmed face.
- "Review suggestions" shows weak matches.
- "Confirm X", in the menu of a photo on the person page, confirms one automatic match.
- "Review auto matches" shows 48 faces, weakest first, all selected. Clear the wrong or unclear faces. Then select
  "Confirm N" or "Confirm N, mark M as Not X".
- Only faces on the screen change.
- Only the creator of the person can review, for faces in their own albums.
- A wrong confirmed face can attract more wrong faces. Use "Not X" to correct it.

The People page shows "N matches to review". "Next: <name>" goes to the next person with the most matches. The count
can be 5 minutes old.

Back returns to the same page and sort, and keeps review selections. A page reload clears them.

## Ignore faces

The album owner can ignore faces, for example of strangers.

- Use "Ignore group", the cross on a face, or "Ignore" on the card of the photo.
- An ignored face is not grouped, matched or shown as a known personality, also for viewers.
- A new scan keeps it ignored. A new photo of that person shows as a new unnamed face.
- To restore it, use "Ignored faces" on the People page, or "Restore" on the photo.
- Small or unclear faces are behind "Other faces (N)" on the photo. You can name or ignore them there.

## Owners and names

You manage the people that you created. Names of other creators are private. You see "Unnamed person" until you select
"Add my name". Only you see that name. To remove it, clear the text.

## Known personalities

The agent can suggest names of public figures from [`agent/known/people.json`](../agent/known/people.json). A
suggestion does not identify, name or assign a face.

```bash
cd agent
npm run dev -- build-known-gallery        # make reference faces (slow)
npm run dev -- backfill-known --dry-run   # test the matches
npm run dev -- backfill-known             # save the matches
```

For list changes, a new computer, backups and all options, see [known personalities](../agent/known/README.md). For the
first rollout, see [deployment](deployment.md#first-rollout-known-personalities).
