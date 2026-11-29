import { ActionIcon, Group, Menu, Tooltip } from '@mantine/core';
import type { ReactNode } from 'react';
import { MdAutorenew, MdClose, MdFullscreen, MdFullscreenExit, MdPersonAdd } from 'react-icons/md';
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
  /** The saved mosaics button. */
  saved?: ReactNode;
  onRegenerate?: () => void;
  regenerating: boolean;
  /** The full screen button. */
  full?: boolean;
  onFull?: () => void;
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
      {props.saved}
      {props.onRegenerate && (
        <Control label="Regenerate" onClick={props.onRegenerate} loading={props.regenerating}>
          <MdAutorenew size={24} />
        </Control>
      )}
      {props.onFull && (
        <Control label={props.full ? 'Exit full screen' : 'Full screen'} onClick={props.onFull}>
          {props.full ? <MdFullscreenExit size={26} /> : <MdFullscreen size={26} />}
        </Control>
      )}
      <Control label="Close mosaic" onClick={props.onClose}>
        <MdClose size={26} />
      </Control>
    </Group>
  );
}
