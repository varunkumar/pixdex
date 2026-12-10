import { usePageTitle } from '../hooks/usePageTitle';
import {
  ActionIcon,
  Anchor,
  Badge,
  Box,
  Card,
  Group,
  Image,
  Skeleton,
  Stack,
  Switch,
  Text,
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { TbArrowLeft, TbCalendar, TbChevronRight, TbCopy, TbUser } from 'react-icons/tb';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { usePalette } from '../hooks/usePalette';
import { usePrefetchImage } from '../hooks/usePrefetchImage';
import { MOSAIC_PHOTO_TRANSITION } from '../mosaic/board';
import { workerApiClient } from '../services/api/WorkerApiClient';
import { copyText } from '../services/copy';
import { formatPhotoDate } from '../services/exif';
import { photoFillWidth } from '../services/photoSize';
import { getOriginalImageUrl, getOriginalUrl } from '../services/originals';
import { CLOSED_SECTIONS, splitFaces, type OpenFaceSections } from '../services/faces';
import BackLink from './BackLink';
import FaceOverlay from './FaceOverlay';
import FavoriteButton from './FavoriteButton';
import Lightbox from './Lightbox';
import PhotoActions from './PhotoActions';
import PhotoDescription from './PhotoDescription';
import PhotoFaces from './PhotoFaces';
import PhotoInfo from './PhotoInfo';
import PhotoReview from './PhotoReview';
import PhotoTags from './PhotoTags';

const PhotoDetail = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const fromMosaic = (location.state as { mosaic?: boolean } | null)?.mosaic === true;
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    data: photo,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['photo', id],
    queryFn: () => workerApiClient.getPhoto(id),
    enabled: id !== '',
  });

  const [showFaces, setShowFaces] = useState(false);
  // Tied to a photo id, so moving to another photo closes the hidden face sections again.
  const [opened, setOpened] = useState<{ id: string; sections: OpenFaceSections } | null>(null);
  const sections = opened?.id === id ? opened.sections : CLOSED_SECTIONS;
  const { data: faces = [] } = useQuery({
    queryKey: ['photo-faces', id],
    queryFn: () => workerApiClient.getPhotoFaces(id),
    enabled: id !== '',
  });

  // history.state.idx is the entry's position in this tab (React Router browser history);
  // a replace gives the entry a new key, so the key alone is not a reliable signal.
  const historyIdx = (window.history.state as { idx?: number } | null)?.idx;
  const canGoBack = typeof historyIdx === 'number' ? historyIdx > 0 : location.key !== 'default';

  const originalImage = photo ? getOriginalImageUrl(photo) : null;
  const originalStatus = usePrefetchImage(originalImage);
  // The thumbnail has only 400 px on its long side: without the original, the page does not grow it past that.
  const fillWidth = photoFillWidth(
    photo?.width ?? null,
    photo?.height ?? null,
    originalStatus === 'ready' || originalStatus === 'loading'
  );
  const lightboxOpen = searchParams.get('lightbox') === '1';

  const openLightbox = () => navigate({ search: '?lightbox=1' }, { state: { lightbox: true } });
  const closeLightbox = () => {
    if ((location.state as { lightbox?: boolean } | null)?.lightbox) {
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete('lightbox');
    setSearchParams(next, { replace: true });
  };

  const palette = usePalette(id, photo ? workerApiClient.thumbnailUrl(photo) : null, photo?.palette);
  usePageTitle(photo ? (photo.shortCaption ?? photo.filename ?? 'Photo') : undefined);
  if (isLoading) {
    return (
      <Stack>
        <Skeleton height={360} />
        <Skeleton height={120} />
      </Stack>
    );
  }

  if (error || !photo) {
    return (
      <Stack align="flex-start">
        <Title order={1} fz="md" fw={400} c="red">
          {error instanceof Error ? error.message : 'Photo not found'}
        </Title>
        {canGoBack ? (
          <Anchor component="button" type="button" onClick={() => navigate(-1)}>
            ← Back
          </Anchor>
        ) : (
          <Anchor component={Link} to="/search">
            Back to search
          </Anchor>
        )}
      </Stack>
    );
  }

  const thumbnail = workerApiClient.thumbnailUrl(photo);
  const originalUrl = getOriginalUrl(photo);
  const date = formatPhotoDate(photo.dateTime);
  const albumHref = photo.album ? `/albums/${encodeURIComponent(photo.album)}` : null;
  const alt = photo.filename ?? photo.id;
  const title = photo.shortCaption ?? photo.filename ?? 'Photo';
  // The boxes follow the People chips: the same faces in the same order, so the numbers match.
  const boxedFaces = splitFaces(faces, photo.canEdit, sections).shown;
  const dateLine = [date, photo.filename && photo.filename !== title ? photo.filename : null].filter(Boolean);

  return (
    <Stack gap="md">
      {canGoBack ? (
        <Anchor
          component="button"
          type="button"
          size="sm"
          onClick={() => navigate(-1)}
          w="fit-content"
          className="pdx-target"
        >
          <TbArrowLeft aria-hidden style={{ marginRight: 6 }} /> Back
        </Anchor>
      ) : (
        <BackLink to={albumHref ?? '/search'}>{albumHref ? 'Back to album' : 'Back to search'}</BackLink>
      )}

      <div className="pdx-detail">
        <Stack gap="xs" className="pdx-detail-photo">
          <UnstyledButton
            onClick={openLightbox}
            aria-label="Open full-size photo"
            style={{ cursor: 'zoom-in', display: 'block', width: '100%' }}
          >
            <Box pos="relative" w={fillWidth} maw="100%" style={{ verticalAlign: 'top' }}>
              <Image
                src={originalStatus === 'ready' && originalImage ? originalImage : thumbnail}
                alt={alt}
                fit="contain"
                radius="md"
                w="100%"
                bg="var(--mantine-color-default-hover)"
                // Only a photo opened from the mosaic grows out of its card.
                style={fromMosaic ? { viewTransitionName: MOSAIC_PHOTO_TRANSITION } : undefined}
              />
              {showFaces && <FaceOverlay faces={boxedFaces} />}
            </Box>
          </UnstyledButton>
          {boxedFaces.length > 0 && (
            <Switch
              size="xs"
              label={
                <Group gap={6} component="span" wrap="nowrap">
                  <TbUser aria-hidden /> Show people on photo
                </Group>
              }
              checked={showFaces}
              onChange={(e) => setShowFaces(e.currentTarget.checked)}
            />
          )}
        </Stack>

        <Card withBorder className="pdx-detail-panel">
          <Stack gap="sm">
            <Group justify="space-between" align="flex-start" wrap="nowrap">
              <Box>
                <Title order={1} size="h3">
                  {title}
                </Title>
                {dateLine.length > 0 && (
                  <Text size="sm" c="dimmed" mt={4} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <TbCalendar aria-hidden /> {dateLine.join(' · ')}
                  </Text>
                )}
              </Box>
              <FavoriteButton photo={photo} variant="detail" />
            </Group>

            <PhotoActions photo={photo} />
            <PhotoReview photo={photo} />

            <PhotoFaces
              photoId={photo.id}
              canEdit={photo.canEdit}
              open={sections}
              onOpenChange={(next) => setOpened({ id, sections: next })}
            />

            {photo.description && <PhotoDescription text={photo.description} />}
            <PhotoTags photo={photo} palette={palette} />
            <PhotoInfo photo={photo} />

            {(photo.suggestedCaption || photo.suggestedHashtags.length > 0) && (
              <details className="pdx-disclosure">
                <summary>
                  <TbChevronRight size={18} aria-hidden className="pdx-chevron" /> Suggested caption
                </summary>
                <Stack gap="xs" mt="sm">
                  <Text size="sm">{photo.suggestedCaption}</Text>
                  {photo.suggestedHashtags.length > 0 && (
                    <Group gap="xs">
                      {photo.suggestedHashtags.map((tag) => (
                        <Badge key={tag} variant="light" tt="none">
                          #{tag}
                        </Badge>
                      ))}
                    </Group>
                  )}
                  <Tooltip label="Copy to clipboard">
                    <ActionIcon
                      variant="default"
                      size="lg"
                      aria-label="Copy to clipboard"
                      onClick={() => {
                        const hashtags = photo.suggestedHashtags.map((t) => `#${t}`).join(' ');
                        void copyText(`${photo.suggestedCaption ?? ''}\n\n${hashtags}`.trim());
                      }}
                    >
                      <TbCopy size={18} aria-hidden />
                    </ActionIcon>
                  </Tooltip>
                </Stack>
              </details>
            )}
          </Stack>
        </Card>
      </div>

      <Lightbox
        opened={lightboxOpen}
        onClose={closeLightbox}
        thumbnailSrc={thumbnail}
        originalSrc={originalImage}
        originalStatus={originalStatus}
        alt={alt}
        title={photo.shortCaption ?? photo.filename ?? undefined}
        fallbackHref={originalUrl}
      />
    </Stack>
  );
};

export default PhotoDetail;
