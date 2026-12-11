import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient } from '../api/client';
import type { BookingDto, EventDto } from '../types/api';
import { BookModal } from './BookModal';
import { EventCard } from './EventCard';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      bookTickets: vi.fn(),
    },
  };
});

const BASE_EVENT: EventDto = {
  id: 'evt-card-1',
  code: 'JAZZ-2027',
  name: 'Blue Note Live',
  venue: 'Mumbai Club',
  category: 'CONCERT',
  startsAt: '2027-09-01T19:00:00.000Z',
  ticketPricePaise: 100000,
  seatsAvailable: 5,
  deletedAt: null,
  createdAt: '2026-06-01T10:00:00.000Z',
  updatedAt: '2026-06-01T10:00:00.000Z',
};

describe('EventCard & BookModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('disables Book button with a reason label when sold out or when event has already started', () => {
    const { rerender } = render(
      <EventCard
        event={{ ...BASE_EVENT, seatsAvailable: 0 }}
        nowMs={new Date('2026-06-01T12:00:00.000Z').getTime()}
        onBookClick={vi.fn()}
      />,
    );
    const soldOutBookBtn = screen.getByRole('button', { name: /^book$/i });
    expect(soldOutBookBtn).toBeDisabled();
    expect(screen.getByText(/sold out/i)).toBeInTheDocument();

    rerender(
      <EventCard
        event={{ ...BASE_EVENT, startsAt: '2026-05-01T19:00:00.000Z', seatsAvailable: 10 }}
        nowMs={new Date('2026-06-01T12:00:00.000Z').getTime()}
        onBookClick={vi.fn()}
      />,
    );
    const startedBookBtn = screen.getByRole('button', { name: /^book$/i });
    expect(startedBookBtn).toBeDisabled();
    expect(screen.getByText(/already started/i)).toBeInTheDocument();

    rerender(
      <EventCard
        event={BASE_EVENT}
        nowMs={new Date('2026-06-01T12:00:00.000Z').getTime()}
        onBookClick={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /^book$/i })).toBeEnabled();
    expect(screen.queryByText(/already started/i)).not.toBeInTheDocument();
  });

  it('enforces quantity bounds 1..seatsAvailable via steppers and input validation', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <BookModal
          event={{ ...BASE_EVENT, seatsAvailable: 3 }}
          onClose={vi.fn()}
          onBooked={vi.fn()}
        />
      </MemoryRouter>,
    );

    const qtyInput = screen.getByLabelText(/number of tickets/i);
    const decBtn = screen.getByRole('button', { name: /decrease tickets/i });
    const incBtn = screen.getByRole('button', { name: /increase tickets/i });

    expect(qtyInput).toHaveValue(1);
    expect(decBtn).toBeDisabled();
    expect(incBtn).toBeEnabled();

    await user.click(incBtn);
    await user.click(incBtn);
    expect(qtyInput).toHaveValue(3);
    expect(incBtn).toBeDisabled();
    expect(screen.getByText(/3,000/)).toBeInTheDocument();

    for (const invalidQty of ['0', '-1', '1.5', '4']) {
      await user.clear(qtyInput);
      await user.type(qtyInput, invalidQty);
      await user.click(screen.getByRole('button', { name: /confirm booking/i }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /enter a whole number between 1 and 3/i,
      );
    }
    expect(apiClient.bookTickets).not.toHaveBeenCalled();
  });

  it('shows live total, surfaces server errors cleanly, and renders an in-modal confirmation success state', async () => {
    const user = userEvent.setup();
    const onBooked = vi.fn();
    const onClose = vi.fn();

    render(
      <MemoryRouter>
        <BookModal event={BASE_EVENT} onClose={onClose} onBooked={onBooked} />
      </MemoryRouter>,
    );

    const qtyInput = screen.getByLabelText(/number of tickets/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '2');
    expect(screen.getByText(/2,000/)).toBeInTheDocument();

    vi.mocked(apiClient.bookTickets).mockRejectedValueOnce(
      new ApiError(409, 'CONFLICT', 'Not enough seats available for this event'),
    );
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not enough seats available for this event',
    );
    expect(onBooked).not.toHaveBeenCalled();

    vi.mocked(apiClient.bookTickets).mockResolvedValueOnce({
      id: 'bkg-ok',
      userId: 'user-1',
      eventId: BASE_EVENT.id,
      tickets: 2,
      unitPricePaise: 100000,
      totalPricePaise: 200000,
      status: 'CONFIRMED',
      bookedAt: '2026-06-01T12:00:00.000Z',
      cancelledAt: null,
    });
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(onBooked).toHaveBeenCalledWith(BASE_EVENT.id, 2);
    });
    expect(vi.mocked(apiClient.bookTickets).mock.calls).toHaveLength(2);
    const firstKey = vi.mocked(apiClient.bookTickets).mock.calls[0]?.[2];
    const retryKey = vi.mocked(apiClient.bookTickets).mock.calls[1]?.[2];
    expect(typeof firstKey).toBe('string');
    expect(firstKey?.length).toBeGreaterThan(8);
    expect(retryKey).toBe(firstKey);
    expect(await screen.findByRole('status')).toHaveTextContent(/booking confirmed/i);
    expect(screen.getByRole('link', { name: /view my bookings/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /done/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it('generates a fresh Idempotency-Key when ticket quantity changes after an error', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <BookModal event={BASE_EVENT} onClose={vi.fn()} onBooked={vi.fn()} />
      </MemoryRouter>,
    );

    vi.mocked(apiClient.bookTickets).mockRejectedValueOnce(
      new ApiError(500, 'INTERNAL_ERROR', 'Temporary glitch'),
    );
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));
    await screen.findByRole('alert');

    await user.click(screen.getByRole('button', { name: /increase tickets/i }));
    vi.mocked(apiClient.bookTickets).mockResolvedValueOnce({
      id: 'bkg-changed',
      userId: 'user-1',
      eventId: BASE_EVENT.id,
      tickets: 2,
      unitPricePaise: 100000,
      totalPricePaise: 200000,
      status: 'CONFIRMED',
      bookedAt: '2026-06-01T12:00:00.000Z',
      cancelledAt: null,
    });
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(vi.mocked(apiClient.bookTickets)).toHaveBeenCalledTimes(2);
    });
    const firstKey = vi.mocked(apiClient.bookTickets).mock.calls[0]?.[2];
    const secondKey = vi.mocked(apiClient.bookTickets).mock.calls[1]?.[2];
    expect(typeof firstKey).toBe('string');
    expect(typeof secondKey).toBe('string');
    expect(secondKey).not.toBe(firstKey);
  });

  it('closes BookModal when Escape is pressed', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <MemoryRouter>
        <BookModal event={BASE_EVENT} onClose={onClose} onBooked={vi.fn()} />
      </MemoryRouter>,
    );

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('prevents parent space-y-* margins from shifting fixed modal backdrop off top edge', () => {
    render(
      <MemoryRouter>
        <BookModal event={BASE_EVENT} onClose={vi.fn()} onBooked={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('dialog')).toHaveClass('!mt-0', 'fixed', 'inset-0');
  });

  it('TC82 – escapes malicious HTML/script payloads safely in EventCard and BookModal without DOM injection', () => {
    const xssPayload = '<script>window.__xss=1</script><img src=x onerror="window.__xss=2">';
    const { container } = render(
      <MemoryRouter>
        <EventCard
          event={{ ...BASE_EVENT, name: xssPayload, venue: xssPayload }}
          nowMs={new Date('2026-06-01T12:00:00.000Z').getTime()}
          onBookClick={vi.fn()}
        />
        <BookModal
          event={{ ...BASE_EVENT, name: xssPayload, venue: xssPayload }}
          onClose={vi.fn()}
          onBooked={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(screen.getAllByText(xssPayload).length).toBeGreaterThanOrEqual(2);
  });

  it('TC87 – displays clear failure alert and never renders confirmed booking on network error', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.bookTickets).mockRejectedValueOnce(new TypeError('Failed to fetch'));

    render(
      <MemoryRouter>
        <BookModal event={BASE_EVENT} onClose={vi.fn()} onBooked={vi.fn()} />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not complete booking/i);
    expect(screen.queryByText(/booking confirmed/i)).not.toBeInTheDocument();
  });

  it('prevents duplicate API requests when Confirm Booking is submitted twice synchronously before re-render', async () => {
    let resolveBooking!: (value: BookingDto) => void;
    vi.mocked(apiClient.bookTickets).mockImplementation(
      () =>
        new Promise<BookingDto>((resolve) => {
          resolveBooking = resolve;
        }),
    );

    render(
      <MemoryRouter>
        <BookModal event={BASE_EVENT} onClose={vi.fn()} onBooked={vi.fn()} />
      </MemoryRouter>,
    );

    const submitButton = screen.getByRole('button', { name: /confirm booking/i });
    const form = submitButton.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(apiClient.bookTickets).toHaveBeenCalledTimes(1);

    resolveBooking({
      id: 'bkg-double-1',
      userId: 'user-1',
      eventId: BASE_EVENT.id,
      tickets: 1,
      unitPricePaise: BASE_EVENT.ticketPricePaise,
      totalPricePaise: BASE_EVENT.ticketPricePaise,
      bookedAt: '2026-06-02T12:00:00.000Z',
      cancelledAt: null,
      status: 'CONFIRMED',
    });
    expect(await screen.findByText(/booking confirmed!/i)).toBeInTheDocument();
  });

  it('disables Confirm Booking when seatsAvailable reaches zero in an open modal', () => {
    render(
      <MemoryRouter>
        <BookModal
          event={{ ...BASE_EVENT, seatsAvailable: 0 }}
          onClose={vi.fn()}
          onBooked={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('button', { name: /confirm booking|sold out/i })).toBeDisabled();
  });

  it('moves keyboard focus into BookModal on open, traps Tab inside dialog, and restores focus on close', async () => {
    const user = userEvent.setup();

    function ModalHarness() {
      const [open, setOpen] = useState(false);
      return (
        <MemoryRouter>
          <button type="button" onClick={() => setOpen(true)}>
            Launch Book Modal
          </button>
          {open && (
            <BookModal event={BASE_EVENT} onClose={() => setOpen(false)} onBooked={vi.fn()} />
          )}
        </MemoryRouter>
      );
    }

    render(<ModalHarness />);

    const launcher = screen.getByRole('button', { name: /launch book modal/i });
    await user.click(launcher);

    const dialog = screen.getByRole('dialog');
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    for (let i = 0; i < 8; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(launcher).toHaveFocus();
  });
});
