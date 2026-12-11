import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient } from '../api/client';
import type { EventDto } from '../types/api';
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

  it('validates ticket range 1..seatsAvailable, shows live total, and surfaces API errors', async () => {
    const user = userEvent.setup();
    const onBooked = vi.fn();
    const onClose = vi.fn();

    render(<BookModal event={BASE_EVENT} onClose={onClose} onBooked={onBooked} />);

    const qtyInput = screen.getByLabelText(/number of tickets/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '6');
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /enter a whole number between 1 and 5/i,
    );
    expect(apiClient.bookTickets).not.toHaveBeenCalled();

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
  });
});
