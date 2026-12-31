# Search

Search examines the titles, descriptions, species, tags, environment and places of your photos.

## Use the search box

The box accepts text, albums, people, known personalities, species and dates. Filters show as chips that you can remove.

1. Type at least 3 characters of a name. Suggestions show.
2. Select a suggestion to add a filter. Text alone does not filter by name.
3. Press Enter to search.

- A match can start anywhere in a word. For example, "man" finds "Rahman". Case and accents do not matter. Aliases
  also match.
- Each phrase shows at most 3 suggestions. Select "+N more" to see all.
- If two typed names match, "Add both" shows the number of photos.
- "Sort by" controls the order. The default is best rated. Choose "Best match" to order by how well the text matches.

## Leave out words

Put "without", "no", "not", "except" or "excluding" before a word, or type a minus before it. Photos with that word
do not show.

- Examples: `birds without cages`, `tigers no people`, `birds -cage`.
- The exclusion continues over "or" and "and": `birds without cages or fences`. Other words end it.
- Related words are also left out. For example, "cage" also leaves out "aviary", "enclosure" and "chain-link fence".
- PixdeX checks only the subjects, tags, colors, short caption and species. A word only in the long description does
  not hide a photo.
- A search with only excluded words, for example `no people`, shows all other photos.
- "wild" means "not captive": `wild birds` leaves out birds in a zoo, cage, aviary or enclosure.

## When no photo matches every word

Search first looks for photos that match all your words. If there are none, it shows photos that match some of them.
A note above the results then says "No photo matches every word". Remove a word to get exact matches.

## Similar words

Search also finds related words and spellings. For example, "saree" finds "sari", "deepavali" finds "diwali" and
"boat" finds "sailboat" and "ferry". To find words that need a group, run this in `worker/`:

```bash
npm run vocab-report                # top 300 subject and tag words that no group covers
npm run vocab-report -- --limit 600
```

Add the new groups to `worker/src/search/word-families.json` (words that mean the same) or
`wildlife-synonyms.json` (a general word and its kinds). No re-index is necessary.

## Filter by people

- You can select at most 5 people in total. A photo must contain all of them.
- "Your people" are blue. Known personalities are violet and have a "known" mark. The two lists can contain the same
  real person.
- The Timeline page has the same filter.

## Filter by species

- Type a common or scientific name, then pick the suggestion. An empty box also lists the species.
- Species chips are green. You can select at most 5. A photo must contain all of them.
- The filter uses the same species as the Species pages. It also applies to AI Search.

## Filter by color

- Select a color dot in the "Colors" row. Select it again to remove it. You can select at most 3 colors.
- Or type a color word, for example "red". Select "Red (color)" to add the filter.
- A photo must have all the selected colors as dominant colors. Each photo has at most 3.
- With colors and no text, the photos with the most of the first color come first.
- Select a color in the photo details to search for it.

### Add colors to older photos

The agent and the iPhone app find the colors of each new photo. For photos indexed before, run this in `agent/`:

```bash
npm run dev -- backfill-colors --list                # photos that need colors
npm run dev -- backfill-colors --dry-run --limit 20  # test, writes nothing
npm run dev -- backfill-colors --limit 500           # then check wrangler d1 insights
```

- It reads only the thumbnails from the Worker. It needs no originals and no Google login.
- A photo without a thumbnail stays pending. Five failures in a row stop the run.

## Filter by date

- Use the date range control, or select Today, This week, This month or This year.
- "On this day" shows photos from the same month and day in all years.
- You can type a date: `lion june 2025`, `2025`, `jun 2025` or `2025-06-14`. It becomes a filter and leaves the text.

PixdeX uses the date and time of the camera clock, with no time zone. A photo shows on the day on which you took it, in
every country. The camera clock must be correct for the place.

## AI Search

AI Search is a mode of the Search page. It needs a desktop Chrome with the Prompt API (Gemini Nano).

### Turn on the Prompt API

1. Use a recent desktop Chrome.
2. In `chrome://flags`, turn on the Prompt API for Gemini Nano (for example `#prompt-api-for-gemini-nano`). Flag names
   can change.
3. Install the model from `chrome://on-device-internals`.

Without the API, "Ask AI" does not show.

### Search with it

1. Type a sentence.
2. Select "Ask AI", or press Cmd/Ctrl+Enter. The model changes the sentence into keywords.
3. Edit the keyword chips as necessary. Each result shows its matched keywords.

- PixdeX searches for each keyword and ranks the photos. Rare keywords have more weight.
- "Add keywords" lets you type keywords without the model, for example `diya, rangoli`.
- "Search again" adds your typed keyword and searches again without the model.
- Enter in the main box does a normal search.
- Album, people, known and date chips apply to all keyword searches.
- "Hide people photos" uses subjects and tags, not face data. It does not show if a person filter is active.
- "Leave room for text" prefers photos with empty areas.

The URL keeps the mode, sentence, keywords and switches. Old `/ai-search` links go to the Search page.

The model runs in the browser. Your sentence and images do not go to an AI service. The browser sends only normal
search and thumbnail requests to PixdeX.
