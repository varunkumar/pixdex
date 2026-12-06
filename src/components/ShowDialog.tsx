import { Button, Group, Loader, Stack, Text, VisuallyHidden } from '@mantine/core';
import { useEffect, useRef, type ReactNode } from 'react';
import { MdClose } from 'react-icons/md';
import { keepOpen } from './mosaic/keepOpen';
import { Control } from './mosaic/MosaicControls';

/** The dark page of a show: a modal dialog with a hidden heading. Escape closes it. */
export default function ShowDialog(props: { label: string; title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.focus();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="pdx-mosaic"
      aria-label={props.label}
      tabIndex={-1}
      onClose={keepOpen}
      onCancel={(event) => {
        event.preventDefault();
        props.onClose();
      }}
    >
      <VisuallyHidden>
        <h1>{props.title}</h1>
      </VisuallyHidden>
      {props.children}
    </dialog>
  );
}

type Close = { label: string; onClick: () => void };

const CloseOnly = ({ label, onClick }: Close) => (
  <Group className="pdx-mosaic-toolbar">
    <Control label={label} onClick={onClick}>
      <MdClose size={26} />
    </Control>
  </Group>
);

/** A message in the middle of the page, with the close button and what the user can do. */
export function ShowNotice(props: { text: string; actions?: { label: string; onClick: () => void }[]; close: Close }) {
  return (
    <>
      <Stack className="pdx-mosaic-notice" align="center" justify="center">
        <Text role="alert">{props.text}</Text>
        {props.actions?.map((action) => (
          <Button key={action.label} onClick={action.onClick}>
            {action.label}
          </Button>
        ))}
      </Stack>
      <CloseOnly {...props.close} />
    </>
  );
}

export function ShowLoading(props: { label: string; close: Close }) {
  return (
    <>
      <Stack className="pdx-mosaic-notice" align="center" justify="center">
        <Loader color="gray" aria-label={props.label} />
      </Stack>
      <CloseOnly {...props.close} />
    </>
  );
}
