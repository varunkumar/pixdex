import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../test/renderWithProviders';
import { PhotoLightbox } from '../PhotoLightbox';

describe('PhotoLightbox', () => {
  // In development React mounts twice: the first cleanup calls close(), and the browser fires that close
  // event as a task, after the second showModal(). The late event must not close the preview.
  it('ignores a close event that arrives while the dialog is open again', () => {
    const onClose = vi.fn();
    renderWithProviders(<PhotoLightbox photos={[{ id: 'p1', url: '' }]} index={0} picks={[]} onIndex={vi.fn()} onPick={vi.fn()} onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { hidden: true });
    expect(dialog).toHaveAttribute('open');
    fireEvent(dialog, new Event('close'));
    expect(onClose).not.toHaveBeenCalled();
    (dialog as HTMLDialogElement).close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
