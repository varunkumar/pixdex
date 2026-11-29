import { ActionIcon, Group, Popover, Stack, Text, UnstyledButton } from '@mantine/core';
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import { MdClose, MdCollections } from 'react-icons/md';
import type { SavedGroup } from '../../mosaic/saved';
import type { PersonSummary } from '../../types/api';
import FaceTile from '../FaceTile';

/** A saved group whose people the viewer can see. */
export type ShownGroup = SavedGroup & { people: PersonSummary[] };

/** The earlier mosaics of this viewer in this browser. The button shows only if there is one to open. */
export default function SavedList(props: {
  groups: ShownGroup[];
  nameOf: (id: string) => string;
  onOpen: (ids: string[]) => void;
  onDelete: (ids: string[]) => void;
}): ReactElement | null {
  const [open, setOpen] = useState(false);
  if (props.groups.length === 0) return null;
  // Escape closes the list only: without this, the page dialog closes too.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    setOpen(false);
  };
  return (
    <Popover opened={open} onChange={setOpen} position="bottom-end" withinPortal={false} trapFocus>
      <Popover.Target>
        <ActionIcon
          size="xl"
          radius="xl"
          variant="subtle"
          color="gray.0"
          aria-label="Saved mosaics"
          title="Saved mosaics"
          onClick={() => setOpen((v) => !v)}
        >
          <MdCollections size={22} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown className="pdx-mosaic-list" onKeyDown={onKeyDown}>
        <Stack gap={4}>
          {props.groups.map((group) => {
            const names = group.ids.map(props.nameOf).join(', ');
            return (
              <Group key={group.ids.join(',')} gap={4} wrap="nowrap">
                <UnstyledButton
                  className="pdx-mosaic-row"
                  aria-label={`Open mosaic of ${names}`}
                  title={names}
                  onClick={() => {
                    setOpen(false);
                    props.onOpen(group.ids);
                  }}
                >
                  <Group gap={2} wrap="nowrap" aria-hidden>
                    {group.people.map((person) => (
                      <FaceTile key={person.id} face={{ ...person.cover!, personName: null }} size={32} round />
                    ))}
                  </Group>
                  <Text size="xs" c="gray.5" ml="auto">
                    {new Date(group.savedAt).toLocaleDateString()}
                  </Text>
                </UnstyledButton>
                <ActionIcon
                  variant="subtle"
                  color="gray.0"
                  aria-label={`Delete mosaic of ${names}`}
                  onClick={() => props.onDelete(group.ids)}
                >
                  <MdClose size={16} />
                </ActionIcon>
              </Group>
            );
          })}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
