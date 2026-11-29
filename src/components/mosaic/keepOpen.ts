import type { SyntheticEvent } from 'react';

/**
 * For the `close` event of a page dialog. A browser can close a modal dialog on a second Escape, whatever the page
 * says. The page decides when it closes, so the dialog opens again while it is still on the page.
 */
export function keepOpen(event: SyntheticEvent<HTMLDialogElement>): void {
  const dialog = event.currentTarget;
  if (event.target === dialog && dialog.isConnected && !dialog.open) dialog.showModal();
}
