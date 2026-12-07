# Go to album - design

## Intent

The library has many albums. The owner wants to open an album by name without the Search page.

Goal: from any page, open an album with a few key presses or two taps.

Not goals: a second search page, new album filters, a change to the Albums list.

## Approaches

| Approach | Result |
|---|---|
| A. A name box in the header | Picked. Works from every page. No Worker change. |
| B. A filter box on the Albums page | Shows covers, but needs that page first and a Worker change. |
| C. Albums grouped by year | Good for time, slow when you know the name. |

## Design

- The header keeps the "Albums" link. A small arrow button next to it has the name "Go to album".
- The button opens a panel with a text box and a list. The box has focus.
- An empty box lists the last 5 albums that this viewer opened, then all albums by name.
- Typing filters the list from the first character. Case and accents do not matter.
- Enter opens the first album. The arrow keys select another. Escape closes the panel.
- In the phone drawer, the arrow next to "Albums" shows the same box. It starts closed and does not take focus.
- `⌘K` (Mac) or `Ctrl+K` opens Search with the search box in focus. Albums have no shortcut.

## Constraints

- Names come from `GET /albums?names=1` (query key `album-names`), so the viewer sees only visible albums.
- Recent albums stay in this browser, in a separate list for each email. A name that is not visible does not show.
- Favourites is not in the name list. It stays first on the Albums page.

## Costs

No Worker or database change. The name list reads one row for each visible album, at most once in 5 minutes.
The request starts only when the panel or the drawer opens.

## For the builder

Component names, panel size and the match order.
