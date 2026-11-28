import { ActionIcon, Group, Menu, Text, Tooltip, UnstyledButton } from '@mantine/core';
import type { ReactNode } from 'react';
import { MdAutorenew, MdClose, MdPause, MdPersonAdd, MdPlayArrow, MdReplay } from 'react-icons/md';
import type { PersonSummary } from '../../types/api';
import FaceTile from '../FaceTile';

/** An icon button with the same text as tooltip and accessible name. It stays inside the dialog. */
export function Control({ label, onClick, children, loading }: { label: string; onClick: () => void; children: ReactNode; loading?: boolean }) {
  return (
    <Tooltip label={label} withinPortal={false}>
      <ActionIcon size="xl" radius="xl" variant="subtle" color="gray.0" aria-label={label} loading={loading} onClick={onClick}>
        {children}
      </ActionIcon>
    </Tooltip>
  );
}

/** Top right icons. A control that cannot be used has no handler and does not show. */
export function MosaicToolbar(props: {
  candidates: PersonSummary[];
  nameOf: (id: string) => string;
  onAdd: (id: string) => void;
  paused: boolean;
  onPause?: () => void;
  onReplay?: () => void;
  onRegenerate?: () => void;
  regenerating: boolean;
  onClose: () => void;
}) {
  return (
    <Group gap={4} className="pdx-mosaic-toolbar">
      {props.candidates.length > 0 && (
        <Menu position="bottom-end" width={260} withinPortal={false}>
          <Menu.Target>
            <ActionIcon size="xl" radius="xl" variant="subtle" color="gray.0" aria-label="Add person" title="Add person">
              <MdPersonAdd size={24} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown mah="60vh" style={{ overflowY: 'auto' }}>
            {props.candidates.map((person) => (
              <Menu.Item
                key={person.id}
                // The face repeats the name of the item, so screen readers skip it.
                leftSection={
                  <span aria-hidden>
                    <FaceTile face={{ ...person.cover!, personName: null }} size={32} round />
                  </span>
                }
                onClick={() => props.onAdd(person.id)}
              >
                {props.nameOf(person.id)}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      )}
      {props.onPause && (
        <Control label={props.paused ? 'Play' : 'Pause'} onClick={props.onPause}>
          {props.paused ? <MdPlayArrow size={26} /> : <MdPause size={26} />}
        </Control>
      )}
      {props.onReplay && (
        <Control label="Replay" onClick={props.onReplay}>
          <MdReplay size={24} />
        </Control>
      )}
      {props.onRegenerate && (
        <Control label="Regenerate" onClick={props.onRegenerate} loading={props.regenerating}>
          <MdAutorenew size={24} />
        </Control>
      )}
      <Control label="Close mosaic" onClick={props.onClose}>
        <MdClose size={26} />
      </Control>
    </Group>
  );
}

/** The selected people as face circles, and the caption of the current face. */
export function MosaicFaces(props: {
  people: PersonSummary[];
  current: string;
  nameOf: (id: string) => string;
  onShow: (id: string) => void;
  /** The person of the page, who stays selected. */
  fixed: string;
  onRemove: (id: string) => void;
  caption: string;
}) {
  return (
    <div className="pdx-mosaic-faces">
      {props.people.length > 1 && (
        <Group gap="md" justify="center">
          {props.people.map((person) => (
            <span key={person.id} className="pdx-mosaic-face">
              <UnstyledButton
                aria-label={`Show ${props.nameOf(person.id)}`}
                aria-pressed={person.id === props.current}
                title={props.nameOf(person.id)}
                onClick={() => props.onShow(person.id)}
              >
                <span aria-hidden>
                  <FaceTile face={{ ...person.cover!, personName: null }} size={48} round />
                </span>
              </UnstyledButton>
              {person.id !== props.fixed && (
                <ActionIcon
                  className="pdx-mosaic-remove"
                  size="xs"
                  radius="xl"
                  color="dark"
                  aria-label={`Remove ${props.nameOf(person.id)}`}
                  onClick={() => props.onRemove(person.id)}
                >
                  <MdClose size={12} />
                </ActionIcon>
              )}
            </span>
          ))}
        </Group>
      )}
      <Text size="sm" c="gray.3" ta="center">
        {props.caption}
      </Text>
    </div>
  );
}
