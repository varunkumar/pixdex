import { Group, Text, Title } from '@mantine/core';
import type { ReactElement } from 'react';
import { MdClose, MdPerson } from 'react-icons/md';
import { Control } from '../mosaic/MosaicControls';

/** The selected person: name, photos and the closest people. */
export default function PersonCard(props: {
  name: string;
  photos: number;
  /** The names of the closest people. Empty for a lone star. */
  closest: string[];
  onOpen: () => void;
  onClose: () => void;
}): ReactElement {
  return (
    <Group className="pdx-galaxy-card" justify="space-between" wrap="nowrap" gap="xs">
      <div aria-live="polite">
        <Title order={2} size="h5">
          {props.name}
        </Title>
        <Text size="xs" c="gray.4">
          {props.photos} {props.photos === 1 ? 'photo' : 'photos'}
        </Text>
        <Text size="xs" c="gray.4">
          {props.closest.length > 0 ? `Closest: ${props.closest.join(', ')}` : 'No shared photos'}
        </Text>
      </div>
      <Group gap={0} wrap="nowrap">
        <Control label="Open person" onClick={props.onOpen}>
          <MdPerson size={24} />
        </Control>
        <Control label="Close person" onClick={props.onClose}>
          <MdClose size={22} />
        </Control>
      </Group>
    </Group>
  );
}
