import { Text, UnstyledButton } from '@mantine/core';
import { useState } from 'react';

const LONG = 180;

/** The AI description: three lines, with a toggle for a long one. The full text stays in the page for Find. */
const PhotoDescription = ({ text }: { text: string }) => {
  const [open, setOpen] = useState(false);
  const long = text.length > LONG;
  return (
    <div>
      <Text size="sm" lineClamp={long && !open ? 3 : undefined}>
        {text}
      </Text>
      {long && (
        <UnstyledButton
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          style={{ fontSize: 'var(--mantine-font-size-xs)', color: 'var(--mantine-color-dimmed)' }}
        >
          {open ? 'Less' : 'More'}
        </UnstyledButton>
      )}
    </div>
  );
};

export default PhotoDescription;
