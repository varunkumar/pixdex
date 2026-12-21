import { Hono, type Context } from 'hono';
import { requireIngestToken, requireProxyToken, requireReadToken } from './auth';
import { approveRoute, denyRoute, enrollRoute, listRequestsRoute, revokeRoute } from './routes/access-requests';
import { requireAdmin } from './admin';
import { guardedWrites } from './access';
import { checkHashesRoute } from './routes/ingest-check-hashes';
import { ingestFacesRoute, pendingFacesRoute, putFaceCropRoute, unscannedFacesRoute } from './routes/ingest-faces';
import { ingestExifRoute } from './routes/ingest-exif';
import { listKnownRoute } from './routes/known';
import { mosaicRoute } from './routes/mosaic';
import { galaxyRoute, togetherRoute } from './routes/galaxy';
import { carouselRoute } from './routes/carousel';
import { faceEmbeddingsRoute, setFaceKnownRoute, upsertKnownPeopleRoute } from './routes/ingest-known';
import { getKnownGalleryRoute, knownGalleryStatusRoute, putKnownGalleryRoute } from './routes/ingest-known-gallery';
import { ingestRatingRoute } from './routes/ingest-rating';
import { ingestSpeciesRoute, pendingSpeciesRoute, speciesSummaryRoute } from './routes/ingest-species';
import { ingestPhotoRoute } from './routes/ingest-photo';
import { ingestPlacesRoute, pendingPlacesRoute } from './routes/ingest-places';
import { ingestRelocateRoute } from './routes/ingest-relocate';
import { ingestRelinkRoute } from './routes/ingest-relink';
import { getIngestThumbnailRoute, getThumbnailRoute, putThumbnailRoute } from './routes/ingest-thumbnail';
import { colorsSummaryRoute, pendingColorsRoute, setColorsRoute } from './routes/ingest-colors';
import { albumContentsRoute } from './routes/album-contents';
import { putSpeciesRoute, deleteSpeciesRoute, suggestSpeciesRoute, listSpeciesRoute, honeycombRoute, getSpeciesRoute, putSpeciesCoverRoute, putSpeciesCoverFramingRoute, deleteSpeciesNameRoute } from './routes/species';
import { getAlbumsRoute, getPhotoRoute, patchPhotoRoute, putAlbumCoverRoute } from './routes/photos';
import { assignFaceRoute, faceCropRoute, personFacesRoute, photoFacesRoute, rejectFaceRoute, unassignFaceRoute, ignoreFacesRoute, restoreFacesRoute } from './routes/faces';
import {
  assignFacesRoute,
  autoFacesRoute,
  reviewAutoFacesRoute,
  createPersonRoute,
  deletePersonLabelRoute,
  deletePersonRoute,
  groupsRoute,
  ignoredFacesRoute,
  listPeopleRoute,
  matchPersonRoute,
  putPersonLabelRoute,
  setPersonCoverRoute,
  renamePersonRoute,
  reviewQueueRoute,
} from './routes/people';
import { searchRoute } from './routes/search';
import { bucketsRoute, timelineRoute } from './routes/timeline';
import { mapPhotosRoute, mapPointsRoute } from './routes/map';
import { dailyPickRoute } from './routes/daily-pick';
import { insightsRoute, onThisDayRoute, refreshInsightsRoute } from './routes/insights';
import { accessPhotoRoute, meRoute, putAlbumSharesRoute } from './routes/shares';
import { putAlbumFramingRoute } from './routes/framing';
import { putAlbumPlaceRoute } from './routes/album-place';
import {
  createJourneyRoute,
  deleteJourneyRoute,
  getJourneyRoute,
  journeyPhotosRoute,
  listJourneysRoute,
  putJourneyRoute,
} from './routes/journeys';
import { deleteFavoriteRoute, putFavoriteRoute } from './routes/favorites';
import type { Env } from './types';

const app = new Hono<{ Bindings: Env }>();

type Handler = (c: Context<{ Bindings: Env }>) => Response | Promise<Response>;

/** A write whose handler authorizes itself (albumRole, photo access or person ownership: 404 no access, 403 viewer). */
function guardedWrite(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, handler: Handler) {
  guardedWrites.add(`${method} ${path}`);
  app.on(method, path, handler);
}

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Internal Server Error' }, 500);
});

app.get('/health', (c) => c.text('ok'));

app.use('/ingest/*', requireIngestToken);
app.post('/ingest/check-hashes', checkHashesRoute);
app.post('/ingest/photo', ingestPhotoRoute);
app.post('/ingest/exif', ingestExifRoute);
app.post('/ingest/relocate', ingestRelocateRoute);
app.post('/ingest/relink', ingestRelinkRoute);
app.post('/ingest/faces/pending', pendingFacesRoute);
app.post('/ingest/faces/unscanned', unscannedFacesRoute);
app.post('/ingest/faces/embeddings', faceEmbeddingsRoute);
app.post('/ingest/faces/known', setFaceKnownRoute);
app.post('/ingest/faces', ingestFacesRoute);
app.put('/ingest/faces/:faceId/crop', putFaceCropRoute);
app.post('/ingest/rating', ingestRatingRoute);
app.post('/ingest/species', ingestSpeciesRoute);
app.post('/ingest/species/pending', pendingSpeciesRoute);
app.post('/ingest/species/summary', speciesSummaryRoute);
app.post('/ingest/places', ingestPlacesRoute);
app.post('/ingest/places/pending', pendingPlacesRoute);
app.post('/ingest/known-people', upsertKnownPeopleRoute);
app.put('/ingest/known-gallery', putKnownGalleryRoute);
app.get('/ingest/known-gallery', getKnownGalleryRoute);
app.get('/ingest/known-gallery/status', knownGalleryStatusRoute);
app.put('/ingest/thumbnail/:contentHash', putThumbnailRoute);
app.get('/ingest/thumbnail/:contentHash', getIngestThumbnailRoute);
app.post('/ingest/colors', setColorsRoute);
app.post('/ingest/colors/pending', pendingColorsRoute);
app.post('/ingest/colors/summary', colorsSummaryRoute);

app.use('/thumbnails/*', requireReadToken);
app.get('/thumbnails/:contentHash', getThumbnailRoute);

app.use('/search', requireReadToken);
app.get('/search', searchRoute);

app.use('/timeline', requireReadToken);
app.use('/timeline/*', requireReadToken);
app.get('/timeline', timelineRoute);
app.get('/timeline/buckets', bucketsRoute);
app.use('/map/*', requireReadToken);
app.get('/map/points', mapPointsRoute);
app.get('/map/photos', mapPhotosRoute);

app.use('/photos/*', requireReadToken);
guardedWrite('PUT', '/photos/species', putSpeciesRoute);
guardedWrite('DELETE', '/photos/species', deleteSpeciesRoute);
app.get('/photos/:id', getPhotoRoute);
app.get('/photos/:id/faces', photoFacesRoute);
guardedWrite('PATCH', '/photos/:id', patchPhotoRoute);

app.use('/people', requireReadToken);
app.use('/people/*', requireReadToken);
app.get('/people', listPeopleRoute);
app.get('/people/known', listKnownRoute);
guardedWrite('POST', '/people', createPersonRoute);
app.get('/people/groups', groupsRoute);
app.get('/people/ignored', ignoredFacesRoute);
app.get('/people/review-queue', reviewQueueRoute);
app.get('/people/mosaic', mosaicRoute);
// Writes only the caller's own cache row.
app.get('/people/galaxy', galaxyRoute);
app.get('/people/together', togetherRoute);
guardedWrite('PATCH', '/people/:id', renamePersonRoute);
guardedWrite('DELETE', '/people/:id', deletePersonRoute);
guardedWrite('POST', '/people/:id/faces', assignFacesRoute);
guardedWrite('POST', '/people/:id/match', matchPersonRoute);
guardedWrite('POST', '/people/:id/cover', setPersonCoverRoute);
app.get('/people/:id/faces', personFacesRoute);
app.get('/people/:id/auto-faces', autoFacesRoute);
guardedWrite('POST', '/people/:id/auto-faces/review', reviewAutoFacesRoute);
guardedWrite('PUT', '/people/:id/label', putPersonLabelRoute);
guardedWrite('DELETE', '/people/:id/label', deletePersonLabelRoute);

app.use('/faces/*', requireReadToken);
app.get('/faces/:id/crop', faceCropRoute);
guardedWrite('POST', '/faces/ignore', ignoreFacesRoute);
guardedWrite('POST', '/faces/restore', restoreFacesRoute);
guardedWrite('POST', '/faces/:id/assign', assignFaceRoute);
guardedWrite('POST', '/faces/:id/reject', rejectFaceRoute);
guardedWrite('POST', '/faces/:id/unassign', unassignFaceRoute);

app.use('/albums', requireReadToken);
app.get('/albums', getAlbumsRoute);

app.use('/albums/contents', requireReadToken);
app.get('/albums/contents', albumContentsRoute);
app.get('/species', requireReadToken, listSpeciesRoute);
app.get('/species/suggest', requireReadToken, suggestSpeciesRoute);
app.get('/species/honeycomb', requireReadToken, honeycombRoute);
app.get('/species/:name', requireReadToken, getSpeciesRoute);
guardedWrite('PUT', '/species/:name/cover', putSpeciesCoverRoute);
guardedWrite('PUT', '/species/:name/cover/framing', putSpeciesCoverFramingRoute);
guardedWrite('DELETE', '/species/:name', deleteSpeciesNameRoute);


app.use('/albums/carousel', requireReadToken);
app.get('/albums/carousel', carouselRoute);

app.use('/albums/cover', requireReadToken);
guardedWrite('PUT', '/albums/cover', putAlbumCoverRoute);

app.use('/albums/shares', requireReadToken);
guardedWrite('PUT', '/albums/shares', putAlbumSharesRoute);

app.use('/albums/framing', requireReadToken);
guardedWrite('PUT', '/albums/framing', putAlbumFramingRoute);
app.use('/albums/place', requireReadToken);
guardedWrite('PUT', '/albums/place', putAlbumPlaceRoute);

// Journeys: each route checks that the caller is the creator (404 for others) and that the albums are visible.
app.use('/journeys', requireReadToken);
app.use('/journeys/*', requireReadToken);
app.get('/journeys', listJourneysRoute);
guardedWrite('POST', '/journeys', createJourneyRoute);
// Before /journeys/:id, so that "photos" is not read as an id.
app.get('/journeys/photos', journeyPhotosRoute);
app.get('/journeys/:id', getJourneyRoute);
guardedWrite('PUT', '/journeys/:id', putJourneyRoute);
guardedWrite('DELETE', '/journeys/:id', deleteJourneyRoute);

// Each write touches only the caller's own row, and PUT checks that the photo is visible.
app.use('/favorites/*', requireReadToken);
guardedWrite('PUT', '/favorites/:photoId', putFavoriteRoute);
guardedWrite('DELETE', '/favorites/:photoId', deleteFavoriteRoute);

app.use('/access/*', requireReadToken);
app.get('/access/photo/:id', accessPhotoRoute);

app.use('/me', requireReadToken);
app.get('/me', meRoute);

// Public enroll: bearer proxy token only (no viewer identity); not a guardedWrite.
app.use('/enroll', requireProxyToken);
app.post('/enroll', enrollRoute);

// Admin: READ_TOKEN plus viewer first (401), then admin only (404 to everyone else). /enroll is not under /admin.
app.use('/admin/*', requireReadToken, requireAdmin);
app.get('/admin/requests', listRequestsRoute);
guardedWrite('POST', '/admin/requests/:id/approve', approveRoute);
guardedWrite('POST', '/admin/requests/:id/deny', denyRoute);
guardedWrite('POST', '/admin/requests/:id/revoke', revokeRoute);

app.use('/daily-pick', requireReadToken);
app.get('/daily-pick', dailyPickRoute);

app.use('/insights/*', requireReadToken);
// The static path first: :topic would take it otherwise. Both GETs write only the caller's own cache row.
app.get('/insights/on-this-day', onThisDayRoute);
app.get('/insights/:topic', insightsRoute);
guardedWrite('POST', '/insights/refresh', refreshInsightsRoute);

export default app;
