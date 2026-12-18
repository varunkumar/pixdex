import { Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import type { SpeciesChoice } from '../../types/api';

/** Finds a species by name among those already in the library, or takes a new name pair. Used by the photo and species pages. */
const SpeciesPicker = ({ onPick, disabled = false }: { onPick: (species: SpeciesChoice) => void; disabled?: boolean }) => {
  const [text, setText] = useState('');
  const [typed, setTyped] = useState('');
  const [other, setOther] = useState(false);
  const [common, setCommon] = useState('');
  const [scientific, setScientific] = useState('');

  // One request for each pause in typing.
  useEffect(() => {
    const timer = setTimeout(() => setTyped(text.trim()), 200);
    return () => clearTimeout(timer);
  }, [text]);

  const found = useQuery({
    queryKey: ['species-suggest', typed],
    queryFn: () => workerApiClient.suggestSpecies(typed),
    enabled: typed.length > 0 && !other,
    staleTime: 60000,
  });

  if (other) {
    const ready = common.trim() !== '' && scientific.trim() !== '';
    return (
      <Group gap="xs" align="flex-end">
        <TextInput
          aria-label="Common name"
          placeholder="Common name"
          size="xs"
          maxLength={120}
          value={common}
          onChange={(e) => setCommon(e.currentTarget.value)}
        />
        <TextInput
          aria-label="Scientific name"
          placeholder="Scientific name"
          size="xs"
          maxLength={200}
          value={scientific}
          onChange={(e) => setScientific(e.currentTarget.value)}
        />
        <Button
          size="xs"
          disabled={!ready || disabled}
          onClick={() => onPick({ common: common.trim(), scientific: scientific.trim() })}
        >
          Save species
        </Button>
        <Button size="xs" variant="subtle" onClick={() => setOther(false)}>
          Back to search
        </Button>
      </Group>
    );
  }
  return (
    <Stack gap="xs">
      <TextInput
        aria-label="Search species"
        placeholder="Search species"
        size="xs"
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
      />
      {found.isError && (
        <Text size="xs" c="red">
          Could not search species
        </Text>
      )}
      {found.data && found.data.length === 0 && (
        <Text size="xs" c="dimmed">
          No match
        </Text>
      )}
      <Group gap={6}>
        {(found.data ?? []).map((s) => (
          <Button
            key={s.scientific}
            size="compact-sm"
            variant="light"
            color="teal"
            disabled={disabled}
            onClick={() => onPick(s)}
          >
            {`${s.common} (${s.scientific})`}
          </Button>
        ))}
        <Button size="compact-sm" variant="subtle" onClick={() => setOther(true)}>
          Use other name
        </Button>
      </Group>
    </Stack>
  );
};

export default SpeciesPicker;
