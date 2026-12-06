import { ActionIcon, Badge, Button, Group, Rating, Stack, TagsInput, Text, TextInput, Tooltip } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { TbPencil, TbX } from 'react-icons/tb';
import { workerApiClient } from '../services/api/WorkerApiClient';
import type { PhotoReviewPatch, SerializedPhoto } from '../types/api';

/** Human-in-the-loop corrections: star rating plus overrides for the AI's title, subjects and tags. */
const PhotoReview = ({ photo }: { photo: SerializedPhoto }) => {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState('');
  const [subjects, setSubjects] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);

  const save = useMutation({
    mutationFn: (patch: PhotoReviewPatch) => workerApiClient.updatePhoto(photo.id, patch),
    onSuccess: (updated) => {
      queryClient.setQueryData(['photo', photo.id], updated);
      // Ratings and overrides change ordering and text everywhere photos are listed.
      for (const key of ['search', 'album-photos', 'albums-page', 'dailyPick', 'recent-photos']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      setEditing(false);
    },
  });

  if (!photo.canEdit) return null;

  const overrides = photo.overrides;
  const edited =
    !!overrides && (overrides.shortCaption != null || overrides.subjects != null || overrides.tags != null);

  const startEditing = () => {
    setCaption(photo.shortCaption ?? '');
    setSubjects(photo.subjects);
    setTags(photo.tags);
    setEditing(true);
  };

  return (
    <Stack gap="sm">
      <Group gap="sm" wrap="wrap">
        <Rating
          aria-label="Your rating"
          value={photo.userRating ?? 0}
          onChange={(value) => save.mutate({ userRating: value })}
          size="lg"
        />
        {photo.combinedScore != null && (
          <Tooltip label={photo.userRating != null ? 'Your stars + AI aesthetics' : 'AI aesthetics only'}>
            <Text size="sm" c="dimmed">
              {photo.combinedScore.toFixed(1)} / 10
            </Text>
          </Tooltip>
        )}
        {edited && (
          <Badge variant="light" size="sm">
            edited
          </Badge>
        )}
        <Group gap={4} ml="auto" wrap="nowrap">
          {photo.userRating != null && (
            <Tooltip label="Clear rating">
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label="Clear rating"
                onClick={() => save.mutate({ userRating: null })}
              >
                <TbX size={20} aria-hidden />
              </ActionIcon>
            </Tooltip>
          )}
          {!editing && (
            <Tooltip label="Edit title, subjects and tags">
              <ActionIcon variant="subtle" color="gray" aria-label="Edit details" onClick={startEditing}>
                <TbPencil size={20} aria-hidden />
              </ActionIcon>
            </Tooltip>
          )}
        </Group>
      </Group>

      {editing && (
        <Stack gap="sm">
          <TextInput label="Title" value={caption} maxLength={80} onChange={(e) => setCaption(e.currentTarget.value)} />
          <TagsInput label="Subjects (species)" value={subjects} onChange={setSubjects} />
          <TagsInput label="Tags" value={tags} onChange={setTags} />
          <Group gap="sm">
            <Button
              loading={save.isPending}
              onClick={() => save.mutate({ caption: caption.trim() || null, subjects, tags })}
            >
              Save
            </Button>
            <Button variant="default" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            {edited && (
              <Button
                variant="subtle"
                color="red"
                loading={save.isPending}
                onClick={() => save.mutate({ caption: null, subjects: null, tags: null })}
              >
                Reset to AI
              </Button>
            )}
          </Group>
        </Stack>
      )}

      {save.error && <Text c="red">{save.error instanceof Error ? save.error.message : 'Could not save'}</Text>}
    </Stack>
  );
};

export default PhotoReview;
