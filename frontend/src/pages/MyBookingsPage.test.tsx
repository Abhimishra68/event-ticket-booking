import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient } from '../api/client';
import type { BookingWithEventDto } from '../types/api';
import { MyBookingsPage } from './MyBookingsPage';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      listMyBookings: vi.fn(),
      cancelBooking: vi.fn(),
    },
  };
});

const BOOKINGS_FIXTURES: BookingWithEventDto[] = [
  {
    id: 'bkg-future-confirmed',
    userId: 'user-1',
    eventId: 'evt-1',
    tickets: 2,
    unitPricePaise: 150000,
    totalPricePaise: 300000,
    status: 'CONFIRMED',
    bookedAt: '2026-06-05T10:00:00.000Z',
    cancelledAt: null,
    event: {
      id: 'evt-1',
      code: 'FUTURE-LIVE',
      name: 'Future Symphony Night',
      venue: 'Grand Hall',
      category: 'CONCERT',
      startsAt: '2028-09-10T18:30:00.000Z',
      deletedAt: null,
    },
  },
  {
    id: 'bkg-already-cancelled',
    userId: 'user-1',
    eventId: 'evt-2',
    tickets: 1,
    unitPricePaise: 80000,
    totalPricePaise: 80000,
    status: 'CANCELLED',
    bookedAt: '2026-06-03T10:00:00.000Z',
    cancelledAt: '2026-06-04T11:00:00.000Z',
    event: {
      id: 'evt-2',
      code: 'CANC-DEL',
      name: 'Removed Comedy Show',
      venue: 'Laugh Club',
      category: 'THEATRE',
      startsAt: '2028-10-01T20:00:00.000Z',
      deletedAt: '2026-06-04T11:00:00.000Z',
    },
  },
  {
    id: 'bkg-past-confirmed',
    userId: 'user-1',
    eventId: 'evt-3',
    tickets: 4,
    unitPricePaise: 50000,
    totalPricePaise: 200000,
    status: 'CONFIRMED',
    bookedAt: '2020-01-01T10:00:00.000Z',
    cancelledAt: null,
    event: {
      id: 'evt-3',
      code: 'PAST-CONF',
      name: 'Past Marathon Expo',
      venue: 'Expo Center',
      category: 'SPORTS',
      startsAt: '2021-01-15T09:00:00.000Z',
      deletedAt: null,
    },
  },
];

function renderBookingsPage() {
  return render(
    <MemoryRouter>
      <MyBookingsPage />
    </MemoryRouter>,
  );
}

describe('MyBookingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows Cancel button ONLY on CONFIRMED bookings for non-deleted upcoming events', async () => {
    vi.mocked(apiClient.listMyBookings).mockResolvedValueOnce(BOOKINGS_FIXTURES);

    renderBookingsPage();

    expect(await screen.findByText('Future Symphony Night')).toBeInTheDocument();
    expect(screen.getByText('Removed Comedy Show')).toBeInTheDocument();
    expect(screen.getByText('Past Marathon Expo')).toBeInTheDocument();
    expect(screen.getByText(/event cancelled by organizer/i)).toBeInTheDocument();
    expect(screen.getByText(/3,000/)).toBeInTheDocument();

    const cancelButtons = screen.getAllByRole('button', { name: /cancel booking/i });
    expect(cancelButtons).toHaveLength(1);
  });

  it('cancels booking, updates status to CANCELLED, removes Cancel button, and surfaces errors', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.listMyBookings).mockResolvedValueOnce(BOOKINGS_FIXTURES);

    vi.mocked(apiClient.cancelBooking).mockRejectedValueOnce(
      new ApiError(409, 'CONFLICT', 'Booking is already cancelled'),
    );

    renderBookingsPage();
    const cancelBtn = await screen.findByRole('button', { name: /cancel booking/i });

    await user.click(cancelBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Booking is already cancelled');
    expect(screen.getAllByRole('button', { name: /cancel booking/i })).toHaveLength(1);

    vi.mocked(apiClient.cancelBooking).mockResolvedValueOnce({
      ...BOOKINGS_FIXTURES[0]!,
      status: 'CANCELLED',
      cancelledAt: '2026-06-06T12:00:00.000Z',
    });

    await user.click(cancelBtn);

    await waitFor(() => {
      expect(apiClient.cancelBooking).toHaveBeenCalledWith('bkg-future-confirmed');
    });

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /cancel booking/i })).not.toBeInTheDocument();
    });
  });
});
