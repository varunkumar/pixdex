import { ActionIcon, Combobox, Popover, ScrollArea, Text, TextInput, useCombobox } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { MdArrowDropDown } from 'react-icons/md';
import { useNavigate } from 'react-router-dom';
import { useMe } from '../hooks/useMe';
import { workerApiClient } from '../services/api/WorkerApiClient';
import { matchesQuery, normalizeName } from '../services/personMatch';
import { recentAlbums } from '../services/recentAlbums';

interface Props {
  autoFocus?: boolean;
  /** Called when an album opens and on Escape, so the caller can close. */
  onClose: () => void;
}

/** A name box and an album list. It reads the same cached name list as the search box. */
export const AlbumJump = ({ autoFocus = false, onClose }: Props) => {
  const navigate = useNavigate();
  const { email } = useMe();
  const [text, setText] = useState('');
  // The list is always on screen. Mantine handles Enter and the arrow keys only for an open list.
  const combobox = useCombobox({ opened: true });
  const { data: names, isError } = useQuery({
    queryKey: ['album-names'],
    queryFn: () => workerApiClient.getAlbums(),
    staleTime: 5 * 60 * 1000,
  });

  const query = text.trim();
  const prefix = normalizeName(query);
  const starts = (name: string) => normalizeName(name).startsWith(prefix);
  const recent = query === '' && email && names ? recentAlbums(email).filter((n) => names.includes(n)) : [];
  // By name without regard to case. With text, names that start with it come first.
  const rest = (names ?? [])
    .filter((n) => !recent.includes(n) && matchesQuery(query, [n], 1))
    .sort((a, b) => (query === '' ? 0 : Number(starts(b)) - Number(starts(a))) || a.localeCompare(b));

  // Enter opens the first album until the arrow keys select another.
  const { selectFirstOption } = combobox;
  useEffect(() => {
    selectFirstOption();
  }, [query, names, recent.length, selectFirstOption]);

  const option = (name: string) => (
    <Combobox.Option key={name} value={name}>
      {name}
    </Combobox.Option>
  );

  return (
    <Combobox
      store={combobox}
      onOptionSubmit={(name) => {
        onClose();
        void navigate(`/albums/${encodeURIComponent(name)}`);
      }}
    >
      <Combobox.EventsTarget>
        <TextInput
          aria-label="Album name"
          placeholder="Go to album"
          data-autofocus={autoFocus || undefined}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          // An open combobox keeps Escape from the popover around it, so close here.
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
          }}
        />
      </Combobox.EventsTarget>
      <ScrollArea.Autosize mah={autoFocus ? 320 : 200} type="auto" mt={4}>
        <Combobox.Options aria-label="Albums">
          {recent.length > 0 ? (
            <>
              <Combobox.Group label="Recent">{recent.map(option)}</Combobox.Group>
              <Combobox.Group label="All albums">{rest.map(option)}</Combobox.Group>
            </>
          ) : (
            rest.map(option)
          )}
        </Combobox.Options>
      </ScrollArea.Autosize>
      {isError && !names && (
        <Text size="sm" c="red" p="xs">
          Could not load albums
        </Text>
      )}
      {names && rest.length + recent.length === 0 && (
        <Text size="sm" c="dimmed" p="xs">
          {query === '' ? 'No albums yet' : 'No album matches'}
        </Text>
      )}
    </Combobox>
  );
};

/** The arrow next to the header "Albums" link. */
export const AlbumJumpButton = () => {
  const [opened, setOpened] = useState(false);
  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-start" width={300} trapFocus returnFocus shadow="md">
      <Popover.Target>
        <ActionIcon variant="subtle" color="white" aria-label="Go to album" onClick={() => setOpened((o) => !o)}>
          <MdArrowDropDown size={20} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown p="xs">{opened && <AlbumJump autoFocus onClose={() => setOpened(false)} />}</Popover.Dropdown>
    </Popover>
  );
};
