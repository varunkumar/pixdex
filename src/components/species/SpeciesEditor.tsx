import { ActionIcon, Badge, Button, Group, Stack, Text, Tooltip } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { TbPlus, TbTrash } from 'react-icons/tb';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { refreshSpecies, speciesError } from '../../services/speciesKeys';
import type { SerializedPhoto, SpeciesChoice } from '../../types/api';
import SpeciesPicker from './SpeciesPicker';

/**
 * The species of a photo as chips, and the edited mark. An album owner removes one species with its delete icon, adds one with
 * "Add", or resets to the model. Each change saves the full list, so it keeps only the species shown.
 */
const SpeciesEditor = ({ photo }: { photo: SerializedPhoto }) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const edited = photo.overrides?.species != null;
  const species = photo.species ?? [];
  const choices: SpeciesChoice[] = species.map(({ common, scientific }) => ({ common, scientific }));

  // The mutation stays pending until the photo is read again, so a second change never starts from the old list.
  const refresh = async () => {
    refreshSpecies(queryClient);
    await queryClient.invalidateQueries({ queryKey: ['photo', photo.id] });
  };
  const save = useMutation({
    mutationFn: (list: SpeciesChoice[]) => workerApiClient.setPhotoSpecies([photo.id], list),
    onSuccess: () => {
      setOpen(false);
      return refresh();
    },
  });
  const reset = useMutation({
    mutationFn: () => workerApiClient.resetPhotoSpecies([photo.id]),
    onSuccess: () => {
      setOpen(false);
      return refresh();
    },
  });
  const busy = save.isPending || reset.isPending;
  const error = save.error ?? reset.error;
  const change = (list: SpeciesChoice[]) => {
    reset.reset();
    save.mutate(list);
  };

  return (
    <>
      {species.map((sp) => {
        // An owner's species has no model score: show no percentage for it.
        const detail = edited ? sp.scientific : `${sp.scientific} · ${Math.round(sp.score * 100)}%`;
        return (
          <Tooltip key={sp.scientific} label={detail}>
            <Badge
              variant="light"
              color="teal"
              size="md"
              tt="none"
              fw={500}
              tabIndex={0}
              className="pdx-chip"
              aria-label={`${sp.common} · ${detail}`}
              rightSection={
                photo.canEdit ? (
                  <ActionIcon
                    size={14}
                    variant="transparent"
                    c="inherit"
                    className="pdx-chip-remove"
                    disabled={busy}
                    aria-label={`Remove ${sp.common}`}
                    onClick={() => change(choices.filter((c) => c.scientific !== sp.scientific))}
                  >
                    <TbTrash size={11} aria-hidden />
                  </ActionIcon>
                ) : undefined
              }
            >
              {sp.common}
            </Badge>
          </Tooltip>
        );
      })}
      {edited && (
        <Badge variant="outline" color="gray" size="sm" tt="none" fw={400}>
          edited
        </Badge>
      )}
      {photo.canEdit && !open && (
        <Button
          size="compact-xs"
          variant="subtle"
          color="gray"
          leftSection={<TbPlus size={14} aria-hidden />}
          aria-label="Add species"
          onClick={() => {
            save.reset();
            reset.reset();
            setOpen(true);
          }}
        >
          Add
        </Button>
      )}
      {photo.canEdit && open && (
        <Stack gap="xs" w="100%">
          <SpeciesPicker disabled={busy} onPick={(s) => change([...choices.filter((c) => c.scientific !== s.scientific), s])} />
          <Group gap="xs">
            {edited && (
              <Button size="xs" variant="light" loading={reset.isPending} disabled={busy} onClick={() => reset.mutate()}>
                Reset to model
              </Button>
            )}
            <Button size="xs" variant="subtle" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </Group>
        </Stack>
      )}
      {photo.canEdit && error != null && (
        <Text size="xs" c="red" role="alert" w="100%">
          {speciesError(error)}
        </Text>
      )}
    </>
  );
};

export default SpeciesEditor;
