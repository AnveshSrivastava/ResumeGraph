import { describe, it, expect, vi } from 'vitest';
import React, { useRef, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { useAccessibleModal } from './useAccessibleModal';

const ModalHarness: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useAccessibleModal(open, () => {
    setOpen(false);
    onClose();
  }, dialogRef);

  return (
    <div>
      <button onClick={() => setOpen(true)}>Open Trigger</button>
      {open && (
        <div role="dialog" aria-modal="true">
          <div ref={dialogRef} tabIndex={-1}>
            <button>First Action</button>
            <button>Last Action</button>
          </div>
        </div>
      )}
    </div>
  );
};

describe('useAccessibleModal', () => {
  it('closes on Escape and traps Tab cycling within modal controls', () => {
    const onClose = vi.fn();
    render(<ModalHarness onClose={onClose} />);

    fireEvent.click(screen.getByText('Open Trigger'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    const first = screen.getByText('First Action');
    const last = screen.getByText('Last Action');

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
