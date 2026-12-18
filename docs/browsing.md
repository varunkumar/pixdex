# Browse and review photos

## Timeline

The `/timeline` page shows photos by date, newest first.

- Select Day, Month or Year. You can also use Ctrl and the mouse wheel, or pinch.
- Day shows all photos.
- Month shows photos with a combined score of 6.0 or more. It shows at least the
  best 3 photos of each group.
- Year shows the best 6 photos of each month.
- If you scrolled past the newest month, a zoom change keeps the month that you
  see.
- Use the rail at the side to go to a month. While you drag it, it shows the month
  below the pointer. A long history shows fewer year labels.
- The URL keeps the zoom, filters and position.

The timeline has the same people filter as [Search](search.md).

## Map

The `/map` page shows where your photos were taken. Only photos with GPS show.

![The photo map with the heatmap and the photos in view](screenshots/map.png)

- Places with many photos are hot on the heatmap. Zoom in to see pins with a count.
- Select a pin to zoom in on it.
- The grid shows the photos in view, best first. Pan or zoom to change it.
- On a phone, select the count at the bottom to open the photos.
- Filter by album and people, as on the Timeline. The map then fits the new photos.
- The URL keeps the filters and the map position.
- On an album page, open the Slideshow menu and select "Map". It shows only if the album has photos with GPS.

## Albums

- To open an album by name, select the arrow next to "Albums" in the header. Type part of the name, then press Enter.
- An empty box lists the 5 albums that you opened last, then all albums.
  On a phone, open the menu and select the arrow next to "Albums".
- Press `⌘K` (Mac) or `Ctrl+K` to open Search with the search box ready.
- The album list shows the cover, name, photo count, date, average rating and
  sharing.
- You can sort by date, name, size or rating. An album opens with the best rated photos first.
- "← All albums" returns to the same page and sort of the list.
- The owner selects a cover with the "Set as cover" icon on a photo. The current
  cover has a blue "Cover" badge.
- Each album page has Photos, People and Species tabs. With a keyboard, use the
  arrow keys to move between tabs. Press Enter to select one.
- Select a person, known personality or species to see only those photos. Only one
  filter is active at a time. Remove its chip to clear it.
- For a person that you created, a link opens all photos of that person.

### Favourites

- Select the heart on a photo tile or in photo details to add it to your Favourites. Select it again to remove it.
- Favourites is an album in the album list. It has the cover banner, the tabs, the filters and the slideshow.
- Only you see your Favourites. You cannot share them.
- A photo leaves your Favourites if you lose access to its album.
- You can keep 2000 favourites.

### Cover banner

The album page shows a large cover with the album name and photo count.

- On the first visit, the browser gets the original cover file and keeps it. It
  keeps one file for each album, often some MB each.
- This needs [Originals](sharing.md#originals).
- If the file is not available, you see a blurred thumbnail. The next visit tries
  again. This also occurs if the browser cannot show the stored copy.
- A format that the browser cannot decode (for example HEIC in Chrome) stays
  blurred.
- The owner can select "Reposition". Drag the cover or use the arrow keys. Zoom up
  to 3x, then save.
- All viewers see this position. A new cover starts in the centre.

## Shows

The Mosaic, the People Galaxy and the album slideshow have their own guide: [shows](shows.md). Journey videos on a
map have theirs: [journeys](journeys.md).

## Photo grids

- Each photo keeps its shape. Columns have different widths, so that they end on
  one line. A page with few photos can have an uneven end.
- With a mouse, point at a photo to see its caption, date and tags.
- On a phone or tablet, each photo has a caption line. The grid has two columns.
  An icon changes it to one column.
- A page has the number of photos that you select.
- The People page and photo grids have sort icons.

## Dashboard

The home page shows these parts:

- The number of photos and albums.
- **On this day:** your photos from today, plus or minus one day, in earlier years. Each year shows at most 12
  photos, best score first. Select a photo to open it.
- **Your photo habits:** facts about your own photos, as tiles. Select a tile to see its chart. Select a topic to
  filter the tiles.
- Recently indexed albums: the 6 albums with the newest indexed photo.
- Recently indexed photos.

Rules for the facts:

- They count only albums that you own.
- Each topic of "Your photo habits" is calculated again every 30 days. A change shows after that.
- A topic with no facts is calculated again on the next day.
- Select **Refresh facts** to calculate all facts and "On this day" again now. Use it after you index a full album.
  It does nothing for facts that are less than 5 minutes old.
- "On this day" changes each day. A new photo can take up to 7 days to show there.
- A fact shows only when it has enough photos.
- A high-scoring photo has a score of 7 or more. See "Rate and correct".
- Dates and times are those of the camera clock. A camera clock that was not changed for a trip keeps its own time.

## Daily pick

The home page shows one nature or wildlife photo each day, without people. PixdeX
selects it from your best photos. It does not use the same album on two days in
sequence.

## Photo details

The photo page puts the common actions at the top: Original, Drive, the album and the map.
People show as small chips. A check means confirmed. A sparkle means auto-matched. Use the
`...` menu on a chip to confirm, set the cover, remove the name or say "Not X".
Editors also see "Photos" on a photo that came from Google Photos. It opens the photo in Google Photos.

A long description fills the free height of the panel, and shows at least two lines. Select "More" to read all of
it. The page shows the season, the species name, one row of tags and the colors as small icon rows. A row of tags
shows four tags. Select "+N more" for the rest. The colors are the photo's dominant colors. Select a color to search
for it. Select "Details" for the
scene text, patterns, camera, lens, exposure, size and format.

## Rate and correct

Use "Your review" on the photo page.

- Give 1 to 5 stars. Select the cross to clear them.
- Select the pencil to correct the title, species and tags. You cannot edit the description or caption.
- A new index run does not change your edits.
- Search uses your words. A corrected species no longer matches the model's word.
- "Reset to AI" removes your edits.

The combined score is 70% your stars and 30% the model score, on a scale of 1 to
10. Without stars, it is the model score. It controls "Best rated", album ratings
and the daily pick.
