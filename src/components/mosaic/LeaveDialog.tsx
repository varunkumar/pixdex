import { Button, Group, Stack, Text } from '@mantine/core';
import { useEffect, useId, useRef, type ReactElement } from 'react';
import type { LeaveGuard } from './useLeaveGuard';

function Question({ guard }: { guard: LeaveGuard }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const title = useId();
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    stay.current!.focus();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="pdx-leave"
      aria-labelledby={title}
      // The keys and Escape belong to this question, not to the show behind it.
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        guard.stay();
      }}
      // A browser can close a dialog on a second Escape, whatever the page says.
      onClose={(event) => {
        event.stopPropagation();
        if (event.currentTarget.isConnected && !event.currentTarget.open) guard.stay();
      }}
    >
      <Stack gap="sm">
        <h2 id={title}>Leave and lose the video?</h2>
        <Text size="sm">The video is not saved.</Text>
        <Group justify="flex-end" gap="sm">
          <Button ref={stay} onClick={guard.stay}>
            Stay
          </Button>
          <Button variant="default" onClick={guard.leave}>
            Leave
          </Button>
        </Group>
      </Stack>
    </dialog>
  );
}

/**
 * The question before an unsaved video is lost. It is a modal dialog inside the show, so it is above the preview card
 * and also shows in full screen.
 */
export default function LeaveDialog({ guard }: { guard: LeaveGuard }): ReactElement | null {
  return guard.asking ? <Question guard={guard} /> : null;
}
