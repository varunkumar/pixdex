import { ActionIcon, Badge, Button, Group, Stack, Text, Tooltip } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { TbPencil } from 'react-icons/tb';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { refreshSpecies, speciesError } from '../../services/speciesKeys';
import type { SerializedPhoto, SpeciesChoice } from '../../types/api';
import InlineConfirm from '../InlineConfirm';
import SpeciesPicker from './SpeciesPicker';

/** The edited mark, and for an album owner the edit button with its panel (pick a species, "Not an animal", reset). */
const SpeciesEditor = ({ photo }: { photo: SerializedPhoto }) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const edited = photo.overrides?.species != null;

  const save = useMutation({
    mutationFn: (species: SpeciesChoice | null) => workerApiClient.setPhotoSpecies([photo.id], species),
    onSuccess: () => {
      setOpen(false);
      setConfirming(false);
      refreshSpecies(queryClient, photo.id);
    },
  });
  const reset = useMutation({
    mutationFn: () => workerApiClient.resetPhotoSpecies([photo.id]),
    onSuccess: () => {
      setOpen(false);
      refreshSpecies(queryClient, photo.id);
    },
  });
  const busy = save.isPending || reset.isPending;
  const error = save.error ?? reset.error;

  return (
    <>
      {edited && (
        <Badge variant="outline" color="gray" size="sm" tt="none" fw={400}>
          edited
        </Badge>
      )}
      {photo.canEdit && !open && (
        <Tooltip label="Edit species">
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label="Edit species"
            onClick={() => {
              save.reset();
              reset.reset();
              setOpen(true);
            }}
          >
            <TbPencil size={16} aria-hidden />
          </ActionIcon>
        </Tooltip>
      )}
      {photo.canEdit && open && (
        <Stack gap="xs" w="100%">
          <SpeciesPicker disabled={busy} onPick={(s) => save.mutate(s)} />
          {confirming ? (
            <InlineConfirm
              message="This photo has no animal?"
              confirmLabel="Confirm"
              loading={save.isPending}
              onConfirm={() => save.mutate(null)}
              onCancel={() => setConfirming(false)}
            />
          ) : (
            <Group gap="xs">
              <Button size="xs" variant="light" color="red" disabled={busy} onClick={() => setConfirming(true)}>
                Not an animal
              </Button>
              {edited && (
                <Button size="xs" variant="light" loading={reset.isPending} disabled={busy} onClick={() => reset.mutate()}>
                  Reset to model
                </Button>
              )}
              <Button size="xs" variant="subtle" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </Group>
          )}
          {error != null && (
            <Text size="xs" c="red" role="alert">
              {speciesError(error)}
            </Text>
          )}
        </Stack>
      )}
    </>
  );
};

export default SpeciesEditor;
