import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient, TOKEN_STORAGE_KEY, USER_STORAGE_KEY } from '../api/client';
import { AuthProvider } from '../context/AuthContext';
import type { EventDto } from '../types/api';
import { EventsDashboardPage } from './EventsDashboardPage';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      listEvents: vi.fn(),
      searchEvents: vi.fn(),
      bookTickets: vi.fn(),
    },
  };
});

const UPCOMING_EVENTS: EventDto[] = [
  {
    id: 'evt-1',
    code: 'ROCK-2027',
    name: 'Midnight Rock Live',
    venue: 'DY Patil Stadium',
    category: 'CONCERT',
    startsAt: '2027-07-10T18:30:00.000Z',
    ticketPricePaise: 150000,
    seatsAvailable: 42,
    deletedAt: null,
    createdAt: '2026-06-01T10:00:00.000Z',
    updatedAt: '2026-06-01T10:00:00.000Z',
  },
  {
    id: 'evt-2',
    code: 'DEVCONF-27',
    name: 'Cloud Engineering Summit',
    venue: 'Bengaluru Expo',
    category: 'CONFERENCE',
    startsAt: '2027-08-12T09:00:00.000Z',
    ticketPricePaise: 250000,
    seatsAvailable: 0,
    deletedAt: null,
    createdAt: '2026-06-01T10:00:00.000Z',
    updatedAt: '2026-06-01T10:00:00.000Z',
  },
];

function seedUserSession() {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(
    JSON.stringify({
      sub: 'user-1',
      email: 'alice@example.com',
      role: 'USER',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  );
  localStorage.setItem(TOKEN_STORAGE_KEY, `${header}.${payload}.sig`);
  localStorage.setItem(
    USER_STORAGE_KEY,
    JSON.stringify({
      id: 'user-1',
      name: 'Alice',
      email: 'alice@example.com',
      role: 'USER',
      createdAt: '2026-06-01T10:00:00.000Z',
    }),
  );
}

function LocationSearchObserver() {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
}

function renderDashboard(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthProvider>
        <EventsDashboardPage />
        <LocationSearchObserver />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('EventsDashboardPage & EventSearchFilters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    seedUserSession();
  });

  it('shows loading skeletons while fetching, then renders upcoming event details, disabled sold-out Book reason, empty state, and API error state', async () => {
    let resolveFirstFetch: (events: EventDto[]) => void;
    const pendingPromise = new Promise<EventDto[]>((resolve) => {
      resolveFirstFetch = resolve;
    });
    vi.mocked(apiClient.listEvents).mockReturnValueOnce(pendingPromise);

    const firstRender = renderDashboard();
    expect(screen.getByLabelText(/loading upcoming events/i)).toBeInTheDocument();

    resolveFirstFetch!(UPCOMING_EVENTS);

    expect(await screen.findByText('Midnight Rock Live')).toBeInTheDocument();
    expect(screen.queryByLabelText(/loading upcoming events/i)).not.toBeInTheDocument();
    expect(screen.getByText('ROCK-2027')).toBeInTheDocument();
    expect(screen.getByText(/dy patil stadium/i)).toBeInTheDocument();
    expect(screen.getByText(/42 seats left/i)).toBeInTheDocument();
    expect(screen.getByText('Cloud Engineering Summit')).toBeInTheDocument();

    const bookButtons = screen.getAllByRole('button', { name: /^book$/i });
    expect(bookButtons[0]).toBeEnabled();
    expect(bookButtons[1]).toBeDisabled();
    expect(screen.getByText(/sold out/i)).toBeInTheDocument();
    firstRender.unmount();

    vi.mocked(apiClient.listEvents).mockResolvedValueOnce([]);
    const emptyRender = renderDashboard();
    expect(await screen.findByText(/no upcoming events match/i)).toBeInTheDocument();
    emptyRender.unmount();

    vi.mocked(apiClient.listEvents).mockRejectedValueOnce(
      new ApiError(500, 'INTERNAL_ERROR', 'Failed to load events'),
    );
    renderDashboard();
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load events');
    expect(screen.queryByText(/no upcoming events match/i)).not.toBeInTheDocument();

    vi.mocked(apiClient.listEvents).mockResolvedValueOnce([UPCOMING_EVENTS[0]!]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Midnight Rock Live')).toBeInTheDocument();
  });

  it('persists search filters in the URL, validates inverted ranges, and resets URL cleanly', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.listEvents).mockResolvedValue(UPCOMING_EVENTS);
    vi.mocked(apiClient.searchEvents).mockResolvedValueOnce([UPCOMING_EVENTS[0]!]);

    renderDashboard();
    await screen.findByText('Midnight Rock Live');

    await user.type(screen.getByLabelText(/min price/i), '3000');
    await user.type(screen.getByLabelText(/max price/i), '1000');
    await user.click(screen.getByRole('button', { name: /search events/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /minimum price cannot exceed maximum price/i,
    );
    expect(apiClient.searchEvents).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/min price/i));
    await user.clear(screen.getByLabelText(/max price/i));
    await user.type(screen.getByLabelText(/event name/i), 'Rock');
    await user.type(screen.getByLabelText(/venue/i), 'Stadium');
    await user.selectOptions(screen.getByLabelText(/category/i), 'CONCERT');
    await user.type(screen.getByLabelText(/from date/i), '2027-07-01');
    await user.type(screen.getByLabelText(/to date/i), '2027-07-31');
    await user.type(screen.getByLabelText(/min price/i), '1000');
    await user.type(screen.getByLabelText(/max price/i), '2000');
    await user.click(screen.getByRole('button', { name: /search events/i }));

    await waitFor(() => {
      expect(apiClient.searchEvents).toHaveBeenCalledWith({
        name: 'Rock',
        venue: 'Stadium',
        category: 'CONCERT',
        from: '2027-07-01',
        to: '2027-07-31',
        minPrice: 100000,
        maxPrice: 200000,
      });
    });

    const urlSearch = screen.getByTestId('location-search').textContent ?? '';
    expect(urlSearch).toContain('name=Rock');
    expect(urlSearch).toContain('venue=Stadium');
    expect(urlSearch).toContain('category=CONCERT');
    expect(urlSearch).toContain('from=2027-07-01');
    expect(urlSearch).toContain('to=2027-07-31');
    expect(urlSearch).toContain('minPrice=1000');
    expect(urlSearch).toContain('maxPrice=2000');

    await waitFor(() => {
      expect(screen.queryByText('Cloud Engineering Summit')).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /reset/i }));
    await waitFor(() => {
      expect(apiClient.listEvents).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByTestId('location-search').textContent).toBe('');
  });

  it('hydrates search filters from shared URL query string and calls /api/events/search on mount', async () => {
    vi.mocked(apiClient.searchEvents).mockResolvedValueOnce([UPCOMING_EVENTS[0]!]);

    renderDashboard('/?name=Rock&category=CONCERT&minPrice=1000');

    await waitFor(() => {
      expect(apiClient.searchEvents).toHaveBeenCalledWith({
        name: 'Rock',
        category: 'CONCERT',
        minPrice: 100000,
      });
    });
    expect(apiClient.listEvents).not.toHaveBeenCalled();

    expect(await screen.findByText('Midnight Rock Live')).toBeInTheDocument();
    expect(screen.getByLabelText(/event name/i)).toHaveValue('Rock');
    expect(screen.getByLabelText(/category/i)).toHaveValue('CONCERT');
    expect(screen.getByLabelText(/min price/i)).toHaveValue('1000');
  });

  it('books tickets through BookModal and refreshes seat counts from the server everywhere', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.listEvents)
      .mockResolvedValueOnce(UPCOMING_EVENTS)
      .mockResolvedValueOnce([{ ...UPCOMING_EVENTS[0]!, seatsAvailable: 39 }, UPCOMING_EVENTS[1]!]);
    vi.mocked(apiClient.bookTickets).mockResolvedValueOnce({
      id: 'bkg-1',
      userId: 'user-1',
      eventId: 'evt-1',
      tickets: 3,
      unitPricePaise: 150000,
      totalPricePaise: 450000,
      status: 'CONFIRMED',
      bookedAt: '2026-06-01T12:00:00.000Z',
      cancelledAt: null,
    });

    renderDashboard();
    await screen.findByText('Midnight Rock Live');

    const bookButtons = screen.getAllByRole('button', { name: /^book$/i });
    await user.click(bookButtons[0]!);

    const qtyInput = await screen.findByLabelText(/number of tickets/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '3');
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(apiClient.bookTickets).toHaveBeenCalledWith('evt-1', 3, expect.any(String));
      expect(apiClient.listEvents).toHaveBeenCalledTimes(2);
    });

    expect(await screen.findByText(/39 seats left/i)).toBeInTheDocument();
  });

  it('TC94 – refreshes stale dashboard seat counts when booking fails with 409 conflict', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.listEvents)
      .mockResolvedValueOnce(UPCOMING_EVENTS)
      .mockResolvedValueOnce([{ ...UPCOMING_EVENTS[0]!, seatsAvailable: 0 }, UPCOMING_EVENTS[1]!]);
    vi.mocked(apiClient.bookTickets).mockRejectedValueOnce(
      new ApiError(409, 'CONFLICT', 'Not enough seats available for this event'),
    );

    renderDashboard();
    await screen.findByText('Midnight Rock Live');

    const bookButtons = screen.getAllByRole('button', { name: /^book$/i });
    await user.click(bookButtons[0]!);
    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not enough seats available for this event',
    );
    await waitFor(() => {
      expect(apiClient.listEvents).toHaveBeenCalledTimes(2);
    });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/0 seats available/i)).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /confirm booking|sold out/i }),
    ).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /close booking dialog/i }));
    expect(screen.getAllByText(/0 seats left/i).length).toBeGreaterThanOrEqual(1);
  });

  it('clears stale events, replaces Retry with Clear filters on invalid URL search params, and resets filter errors when navigating', async () => {
    const user = userEvent.setup();
    vi.mocked(apiClient.searchEvents).mockResolvedValue([UPCOMING_EVENTS[0]!]);
    vi.mocked(apiClient.listEvents).mockResolvedValue(UPCOMING_EVENTS);

    function NavControls() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate('/?minPrice=5000&maxPrice=100')}>
          Go Invalid URL
        </button>
      );
    }

    render(
      <MemoryRouter initialEntries={['/?category=CONCERT']}>
        <LocationSearchObserver />
        <NavControls />
        <EventsDashboardPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Midnight Rock Live')).toBeInTheDocument();

    // First trigger local filter validation error inside EventSearchFilters
    const minPriceInput = screen.getByLabelText(/min price/i);
    const maxPriceInput = screen.getByLabelText(/max price/i);
    await user.type(minPriceInput, '900');
    await user.type(maxPriceInput, '100');
    await user.click(screen.getByRole('button', { name: /search events/i }));
    expect(screen.getByText(/minimum price cannot exceed maximum price/i)).toBeInTheDocument();

    // External URL navigation to invalid query params clears stale events + offers Clear filters (not Retry)
    await user.click(screen.getByRole('button', { name: /go invalid url/i }));

    await waitFor(() => {
      expect(screen.queryByText('Midnight Rock Live')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /^retry$/i })).not.toBeInTheDocument();

    const clearFiltersBtn = screen.getByRole('button', { name: /clear filters/i });
    await user.click(clearFiltersBtn);

    await waitFor(() => {
      expect(screen.getByTestId('location-search')).toHaveTextContent('');
    });
    // Local form validation banner must also be cleared once initialValues synced back to empty
    expect(
      screen.queryByText(/minimum price cannot exceed maximum price/i),
    ).not.toBeInTheDocument();
    expect(await screen.findByText('Cloud Engineering Summit')).toBeInTheDocument();
  });
});
