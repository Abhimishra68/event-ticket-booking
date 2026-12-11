import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useToast } from '../context/toast-context';
import { ToastProvider } from './ToastProvider';

function ToastHarness() {
  const toast = useToast();
  return (
    <div>
      <button type="button" onClick={() => toast.success('Tickets reserved successfully')}>
        Trigger Success
      </button>
      <button type="button" onClick={() => toast.error('Server unavailable')}>
        Trigger Error
      </button>
    </div>
  );
}

describe('ToastProvider', () => {
  it('renders success and error toasts, supports manual dismissal, and auto-dismisses', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    );

    await user.click(screen.getByRole('button', { name: /trigger success/i }));
    expect(screen.getByText('Tickets reserved successfully')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /trigger error/i }));
    expect(screen.getByText('Server unavailable')).toBeInTheDocument();

    const dismissButtons = screen.getAllByRole('button', { name: /dismiss notification/i });
    await user.click(dismissButtons[0]!);
    expect(screen.queryByText('Tickets reserved successfully')).not.toBeInTheDocument();

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: /trigger success/i }));
      expect(screen.getByText('Tickets reserved successfully')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(5000);
      });

      expect(screen.queryByText('Tickets reserved successfully')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
