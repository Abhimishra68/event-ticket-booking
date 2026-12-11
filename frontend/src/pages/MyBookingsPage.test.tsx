import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { ApiError, apiClient, TOKEN_STORAGE_KEY, USER_STORAGE_KEY } from '../api/client';
import { AuthProvider } from '../context/AuthContext';
import type { BookingWithEventDto } from '../types/api';
import { MyBookingsPage } from './MyBookingsPage';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      listEvents: vi.fn(),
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
    localStorage.clear();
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

  it('requires a confirmation dialog before cancelling, handles dismiss, surfaces errors, and updates UI on confirm', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.listMyBookings).mockResolvedValueOnce(BOOKINGS_FIXTURES);

    renderBookingsPage();
    const cancelBtn = await screen.findByRole('button', { name: /cancel booking/i });

    // Opening confirmation dialog must NOT call cancelBooking immediately
    await user.click(cancelBtn);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(apiClient.cancelBooking).not.toHaveBeenCalled();

    // Dismissing dialog keeps booking CONFIRMED
    await user.click(screen.getByRole('button', { name: /keep booking/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(apiClient.cancelBooking).not.toHaveBeenCalled();
    expect(screen.getAllByRole('button', { name: /cancel booking/i })).toHaveLength(1);

    // Server error during confirm keeps Cancel button visible and displays error
    vi.mocked(apiClient.cancelBooking).mockRejectedValueOnce(
      new ApiError(409, 'CONFLICT', 'Booking is already cancelled'),
    );
    await user.click(cancelBtn);
    await user.click(screen.getByRole('button', { name: /confirm cancellation/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Booking is already cancelled');
    expect(screen.getAllByRole('button', { name: /cancel booking/i })).toHaveLength(1);

    // Confirming cancellation calls API, closes dialog, updates status, and removes Cancel button
    vi.mocked(apiClient.cancelBooking).mockResolvedValueOnce({
      ...BOOKINGS_FIXTURES[0]!,
      status: 'CANCELLED',
      cancelledAt: '2026-06-06T12:00:00.000Z',
    });

    await user.click(cancelBtn);
    await user.click(screen.getByRole('button', { name: /confirm cancellation/i }));

    await waitFor(() => {
      expect(apiClient.cancelBooking).toHaveBeenCalledWith('bkg-future-confirmed');
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /cancel booking/i })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(/booking cancelled/i);
  });

  it('refreshes seat counts on the events dashboard after cancelling a booking', async () => {
    const user = userEvent.setup();
    const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = btoa(
      JSON.stringify({
        sub: 'user-1',
        email: 'user@eventbooking.dev',
        role: 'USER',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    );
    localStorage.setItem(TOKEN_STORAGE_KEY, `${header}.${payload}.sig`);
    localStorage.setItem(
      USER_STORAGE_KEY,
      JSON.stringify({
        id: 'user-1',
        name: 'Demo User',
        email: 'user@eventbooking.dev',
        role: 'USER',
        createdAt: '2026-06-01T10:00:00.000Z',
      }),
    );

    vi.mocked(apiClient.listMyBookings)
      .mockResolvedValueOnce([BOOKINGS_FIXTURES[0]!])
      .mockResolvedValueOnce([
        {
          ...BOOKINGS_FIXTURES[0]!,
          status: 'CANCELLED',
          cancelledAt: '2026-06-06T12:00:00.000Z',
        },
      ]);
    vi.mocked(apiClient.cancelBooking).mockResolvedValueOnce({
      ...BOOKINGS_FIXTURES[0]!,
      status: 'CANCELLED',
      cancelledAt: '2026-06-06T12:00:00.000Z',
    });
    vi.mocked(apiClient.listEvents).mockResolvedValueOnce([
      {
        ...BOOKINGS_FIXTURES[0]!.event,
        ticketPricePaise: 150000,
        seatsAvailable: 42,
        createdAt: '2026-06-01T10:00:00.000Z',
        updatedAt: '2026-06-06T12:00:00.000Z',
      },
    ]);

    render(
      <MemoryRouter initialEntries={['/bookings']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    const cancelBtn = await screen.findByRole('button', { name: /cancel booking/i });
    await user.click(cancelBtn);
    await user.click(screen.getByRole('button', { name: /confirm cancellation/i }));

    await waitFor(() => {
      expect(apiClient.cancelBooking).toHaveBeenCalledWith('bkg-future-confirmed');
      expect(apiClient.listMyBookings).toHaveBeenCalledTimes(2);
    });

    await user.click(screen.getByRole('link', { name: /browse events/i }));

    expect(await screen.findByText(/42 seats left/i)).toBeInTheDocument();
    expect(apiClient.listEvents).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /skip to main content/i })).toHaveAttribute(
      'href',
      '#main-content',
    );
  });

  it('prevents duplicate cancelBooking calls on synchronous double click and traps focus inside dialog', async () => {
    const user = userEvent.setup();

    let resolveCancel!: () => void;
    vi.mocked(apiClient.listMyBookings).mockResolvedValue([BOOKINGS_FIXTURES[0]!]);
    vi.mocked(apiClient.cancelBooking).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCancel = () =>
            resolve({
              id: BOOKINGS_FIXTURES[0]!.id,
              userId: BOOKINGS_FIXTURES[0]!.userId,
              eventId: BOOKINGS_FIXTURES[0]!.eventId,
              tickets: BOOKINGS_FIXTURES[0]!.tickets,
              unitPricePaise: BOOKINGS_FIXTURES[0]!.unitPricePaise,
              totalPricePaise: BOOKINGS_FIXTURES[0]!.totalPricePaise,
              bookedAt: BOOKINGS_FIXTURES[0]!.bookedAt,
              status: 'CANCELLED',
              cancelledAt: '2026-06-06T00:00:00.000Z',
            });
        }),
    );

    renderBookingsPage();

    const cancelBtn = await screen.findByRole('button', { name: /cancel booking/i });
    await user.click(cancelBtn);

    const dialog = screen.getByRole('dialog');
    await waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true);
    });

    const confirmBtn = screen.getByRole('button', { name: /confirm cancellation/i });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(apiClient.cancelBooking).toHaveBeenCalledTimes(1);

    resolveCancel();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
