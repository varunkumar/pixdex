# Sharing, access and originals

## Share an album

1. Select Share on the album card or album page.
2. Add or remove the Google sign-in emails.

- Each album has one owner: the `OWNER_EMAIL` of the agent that indexed it. An agent cannot add photos to the album of
  another owner.
- Photos with no album are not visible. Put all photos in a folder.
- A viewer cannot rate, edit, set a cover, share or name faces.
- A viewer sees "Shared by <owner>".
- When you remove access, cached images can stay in the browser of the viewer.
- [Person names](people.md#owners-and-names) are private.
- To share an album does not give sign-in access.

For a first setup, see [deployment](deployment.md#first-rollout-album-sharing). Cloudflare Access must protect the
Pages site.

## Invite people

Only members of the Access group `pixdex-approved` can sign in.

1. A new person opens the public `/enroll` page and asks for access.
2. The administrator (`ADMIN_EMAIL`) opens `/admin/access`.
3. The administrator approves or denies the request. "Revoke" removes access later.

For a first setup, see [deployment](deployment.md#first-rollout-invite-only-access).

## Originals

Pages show thumbnails. "View original", the album cover banner, the carousel and the slideshow need the originals
server on your computer.

1. Set up the tunnel and its secrets: [tunnel guide](../agent/cloudflared/README.md).
2. For Google Drive photos, sign in with `index-drive` first.
3. Run `npm run dev -- serve-originals` in `agent/`, and keep the tunnel on.

The browser uses only `/api/originals/:id`. It never gets the tunnel URL or token. The owner can also select "Open in
Google Drive" for a Drive photo.

### Originals of iPhone photos

The Worker keeps no original of an iPhone photo. The original stays in Photos on the phone.

- "Open original" shows only inside the iPhone app. A desktop browser gets no original of these photos.
- The page asks for `pixdex-original://<photo id>`. The app answers from Photos, and only for photos that it indexed.
- The link `pixdex://photo/<id>` opens that photo in the app.

## What goes to public services

A journey sends the places of its stops and the place names that you search to public map services. It sends no
photo. See [journeys](journeys.md#public-map-services).

## Preview as a viewer

For local tests, set `DEV_VIEWER_EMAIL` in `.env`.
