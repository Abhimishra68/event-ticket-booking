import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { ApiError, apiClient, TOKEN_STORAGE_KEY, USER_STORAGE_KEY } from '../api/client';
import { AuthProvider } from '../context/AuthContext';
import type { EventDto } from '../types/api';
import { AdminDashboardPage } from './AdminDashboardPage';

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      listEvents: vi.fn(),
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      addSeats: vi.fn(),
      deleteEvent: vi.fn(),
    },
  };
});

const ACTIVE_EVENT: EventDto = {
  id: 'evt-adm-1',
  code: 'ADM-2027',
  name: 'Admin Managed Summit',
  venue: 'Tech Center',
  category: 'CONFERENCE',
  startsAt: '2027-09-15T10:00:00.000Z',
  ticketPricePaise: 100000,
  seatsAvailable: 50,
  deletedAt: null,
  createdAt: '2026-06-01T10:00:00.000Z',
  updatedAt: '2026-06-01T10:00:00.000Z',
};

const PAST_EVENT: EventDto = {
  id: 'evt-adm-past',
  code: 'PAST-2020',
  name: 'Archive Past Show',
  venue: 'Old Auditorium',
  category: 'THEATRE',
  startsAt: '2020-02-15T10:00:00.000Z',
  ticketPricePaise: 50000,
  seatsAvailable: 10,
  deletedAt: null,
  createdAt: '2020-01-01T10:00:00.000Z',
  updatedAt: '2020-01-01T10:00:00.000Z',
};

function seedSession(role: 'USER' | 'ADMIN') {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(
    JSON.stringify({
      sub: role === 'ADMIN' ? 'admin-1' : 'user-1',
      email: role === 'ADMIN' ? 'admin@eventbooking.dev' : 'user@eventbooking.dev',
      role,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  );
  localStorage.setItem(TOKEN_STORAGE_KEY, `${header}.${payload}.sig`);
  localStorage.setItem(
    USER_STORAGE_KEY,
    JSON.stringify({
      id: role === 'ADMIN' ? 'admin-1' : 'user-1',
      name: role === 'ADMIN' ? 'System Admin' : 'Demo User',
      email: role === 'ADMIN' ? 'admin@eventbooking.dev' : 'user@eventbooking.dev',
      role,
      createdAt: '2026-06-01T10:00:00.000Z',
    }),
  );
}

function PathObserver() {
  const location = useLocation();
  return <output data-testid="current-pathname">{location.pathname}</output>;
}

function renderAdminPage() {
  return render(
    <MemoryRouter>
      <AuthProvider>
        <AdminDashboardPage />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('AdminDashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('hides all admin controls from normal users and redirects /admin back to /', async () => {
    seedSession('USER');
    vi.mocked(apiClient.listEvents).mockResolvedValueOnce([ACTIVE_EVENT]);

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AuthProvider>
          <AppRoutes />
          <PathObserver />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();
    expect(screen.getByTestId('current-pathname')).toHaveTextContent('/');
    expect(screen.queryByRole('link', { name: /^admin$/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /admin event management/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create event/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add seats/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^delete$/i })).not.toBeInTheDocument();
  });

  it('toggles Include Past Events to fetch past non-deleted events', async () => {
    const user = userEvent.setup();
    seedSession('ADMIN');
    vi.mocked(apiClient.listEvents)
      .mockResolvedValueOnce([ACTIVE_EVENT])
      .mockResolvedValueOnce([PAST_EVENT, ACTIVE_EVENT]);

    renderAdminPage();
    expect(await screen.findByText('Admin Managed Summit')).toBeInTheDocument();
    expect(apiClient.listEvents).toHaveBeenCalledWith({ includePast: false });

    await user.click(screen.getByLabelText(/include past events/i));

    await waitFor(() => {
      expect(apiClient.listEvents).toHaveBeenCalledWith({ includePast: true });
    });
    expect(await screen.findByText('Archive Past Show')).toBeInTheDocument();
  });

  it('validates event inputs per backend rules and displays 409 duplicate-code errors directly on the Event Code field', async () => {
    const user = userEvent.setup();
    seedSession('ADMIN');
    vi.mocked(apiClient.listEvents).mockResolvedValueOnce([ACTIVE_EVENT]);

    renderAdminPage();
    await screen.findByText('Admin Managed Summit');

    await user.click(screen.getByRole('button', { name: /create event/i }));

    // Client-side validation matching backend rules (empty fields, negative price, fractional seats)
    await user.type(screen.getByLabelText(/event code/i), 'ADM-2027');
    await user.type(screen.getByLabelText(/event name/i), 'Duplicate Test');
    await user.type(screen.getByLabelText(/venue/i), 'Main Hall');
    await user.type(screen.getByLabelText(/date & time/i), '2027-10-20T09:30');
    await user.type(screen.getByLabelText(/ticket price/i), '-50');
    await user.type(screen.getByLabelText(/seats available/i), '12.5');
    await user.click(screen.getByRole('button', { name: /save event/i }));

    expect(apiClient.createEvent).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/ticket price/i)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/seats available/i)).toHaveAttribute('aria-invalid', 'true');

    // Fix client fields and assert server 409 duplicate code attaches directly to Event Code field
    const priceInput = screen.getByLabelText(/ticket price/i);
    await user.clear(priceInput);
    await user.type(priceInput, '1200');
    const seatsInput = screen.getByLabelText(/seats available/i);
    await user.clear(seatsInput);
    await user.type(seatsInput, '20');

    vi.mocked(apiClient.createEvent).mockRejectedValueOnce(
      new ApiError(409, 'CONFLICT', 'Event with code "ADM-2027" already exists'),
    );
    await user.click(screen.getByRole('button', { name: /save event/i }));

    const codeInput = screen.getByLabelText(/event code/i);
    await waitFor(() => {
      expect(codeInput).toHaveAttribute('aria-invalid', 'true');
    });
    expect(codeInput).toHaveAccessibleDescription(/event with code "ADM-2027" already exists/i);
  });

  it('creates an event and edits event metadata with read-only seats (ADR-003)', async () => {
    const user = userEvent.setup();
    seedSession('ADMIN');
    vi.mocked(apiClient.listEvents).mockResolvedValueOnce([ACTIVE_EVENT]);

    const createdEvent: EventDto = {
      id: 'evt-adm-new',
      code: 'NEW-2027',
      name: 'AI Developers Forum',
      venue: 'Hyderabad Center',
      category: 'CONFERENCE',
      startsAt: '2027-10-20T09:30:00.000Z',
      ticketPricePaise: 120000,
      seatsAvailable: 80,
      deletedAt: null,
      createdAt: '2026-06-01T10:00:00.000Z',
      updatedAt: '2026-06-01T10:00:00.000Z',
    };
    vi.mocked(apiClient.createEvent).mockResolvedValueOnce(createdEvent);

    const updatedEvent: EventDto = {
      ...ACTIVE_EVENT,
      name: 'Updated Tech Summit',
      ticketPricePaise: 180000,
    };
    vi.mocked(apiClient.updateEvent).mockResolvedValueOnce(updatedEvent);

    renderAdminPage();
    await screen.findByText('Admin Managed Summit');

    await user.click(screen.getByRole('button', { name: /create event/i }));
    await user.type(screen.getByLabelText(/event code/i), ' new-2027 ');
    await user.type(screen.getByLabelText(/event name/i), 'AI Developers Forum');
    await user.type(screen.getByLabelText(/venue/i), 'Hyderabad Center');
    await user.selectOptions(screen.getByLabelText(/category/i), 'CONFERENCE');
    await user.type(screen.getByLabelText(/date & time/i), '2027-10-20T09:30');
    await user.type(screen.getByLabelText(/ticket price/i), '1200');
    await user.type(screen.getByLabelText(/seats available/i), '80');
    await user.click(screen.getByRole('button', { name: /save event/i }));

    await waitFor(() => {
      expect(apiClient.createEvent).toHaveBeenCalledWith({
        code: 'NEW-2027',
        name: 'AI Developers Forum',
        venue: 'Hyderabad Center',
        category: 'CONFERENCE',
        startsAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
        ticketPricePaise: 120000,
        seatsAvailable: 80,
      });
    });
    expect(await screen.findByText('AI Developers Forum')).toBeInTheDocument();

    const editButtons = screen.getAllByRole('button', { name: /^edit$/i });
    await user.click(editButtons[0]!);

    const seatsInput = screen.getByLabelText(/seats available/i);
    expect(seatsInput).toBeDisabled();

    const nameInput = screen.getByLabelText(/event name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Updated Tech Summit');

    const priceInput = screen.getByLabelText(/ticket price/i);
    await user.clear(priceInput);
    await user.type(priceInput, '1800');

    await user.click(screen.getByRole('button', { name: /save event/i }));

    await waitFor(() => {
      expect(apiClient.updateEvent).toHaveBeenCalledTimes(1);
    });

    const [calledId, calledPayload] = vi.mocked(apiClient.updateEvent).mock.calls[0]!;
    expect(calledId).toBe(ACTIVE_EVENT.id);
    expect(calledPayload).toEqual({
      code: 'ADM-2027',
      name: 'Updated Tech Summit',
      venue: 'Tech Center',
      category: 'CONFERENCE',
      startsAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      ticketPricePaise: 180000,
    });
    expect('seatsAvailable' in calledPayload).toBe(false);
    expect(await screen.findByText('Updated Tech Summit')).toBeInTheDocument();
  });

  it('validates add-seats whole integer >= 1 and confirms soft-delete with ADR-002 booking impact explanation', async () => {
    const user = userEvent.setup();
    seedSession('ADMIN');
    vi.mocked(apiClient.listEvents).mockResolvedValueOnce([ACTIVE_EVENT]);
    vi.mocked(apiClient.addSeats).mockResolvedValueOnce({
      ...ACTIVE_EVENT,
      seatsAvailable: 75,
    });
    vi.mocked(apiClient.deleteEvent).mockResolvedValueOnce({
      message: 'Event soft-deleted and confirmed bookings cancelled',
      eventId: ACTIVE_EVENT.id,
      deletedAt: '2026-06-02T10:00:00.000Z',
      cancelledBookingsCount: 2,
    });

    renderAdminPage();
    await screen.findByText('Admin Managed Summit');

    await user.click(screen.getByRole('button', { name: /add seats/i }));
    const addInput = screen.getByLabelText(/seats to add/i);
    await user.clear(addInput);
    await user.type(addInput, '0');
    await user.click(screen.getByRole('button', { name: /confirm add seats/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/whole number at least 1/i);
    expect(apiClient.addSeats).not.toHaveBeenCalled();

    await user.clear(addInput);
    await user.type(addInput, '25');
    await user.click(screen.getByRole('button', { name: /confirm add seats/i }));

    await waitFor(() => {
      expect(apiClient.addSeats).toHaveBeenCalledWith(ACTIVE_EVENT.id, 25);
    });
    expect(await screen.findByText(/75/)).toBeInTheDocument();

    // Clicking Delete opens ADR-002 confirmation explaining impact on confirmed bookings
    await user.click(screen.getByRole('button', { name: /^delete$/i }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/confirmed bookings/i);
    expect(dialog).toHaveTextContent(/cancelled/i);
    expect(dialog).toHaveTextContent(/history/i);
    expect(apiClient.deleteEvent).not.toHaveBeenCalled();

    // Dismiss keeps event untouched
    await user.click(screen.getByRole('button', { name: /keep event/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(apiClient.deleteEvent).not.toHaveBeenCalled();

    // Confirming soft-delete calls deleteEvent and displays cancelled count
    await user.click(screen.getByRole('button', { name: /^delete$/i }));
    await user.click(screen.getByRole('button', { name: /confirm delete/i }));

    await waitFor(() => {
      expect(apiClient.deleteEvent).toHaveBeenCalledWith(ACTIVE_EVENT.id);
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByText('Admin Managed Summit')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(/2 confirmed booking/i);
  });

  it('prevents duplicate createEvent and addSeats submissions on synchronous double submit and traps focus in admin modals', async () => {
    const user = userEvent.setup();
    seedSession('ADMIN');

    let resolveCreate!: (event: EventDto) => void;
    let resolveAddSeats!: (event: EventDto) => void;

    vi.mocked(apiClient.listEvents).mockResolvedValue([ACTIVE_EVENT]);
    vi.mocked(apiClient.createEvent).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    vi.mocked(apiClient.addSeats).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAddSeats = resolve;
        }),
    );

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByText('Admin Managed Summit');

    // Open Create Event modal -> focus must enter dialog
    await user.click(screen.getByRole('button', { name: /create event/i }));
    const createDialog = screen.getByRole('dialog');
    await waitFor(() => {
      expect(createDialog.contains(document.activeElement)).toBe(true);
    });

    await user.type(screen.getByLabelText(/event code/i), 'SYNC-CREATE');
    await user.type(screen.getByLabelText(/event name/i), 'Sync Lock Event');
    await user.type(screen.getByLabelText(/venue/i), 'Hall B');
    await user.type(screen.getByLabelText(/date & time/i), '2028-11-15T18:00');
    await user.type(screen.getByLabelText(/ticket price/i), '450');
    await user.type(screen.getByLabelText(/seats available/i), '25');

    const createForm = createDialog.querySelector('form');
    expect(createForm).not.toBeNull();
    fireEvent.submit(createForm!);
    fireEvent.submit(createForm!);

    expect(apiClient.createEvent).toHaveBeenCalledTimes(1);

    resolveCreate({
      ...ACTIVE_EVENT,
      id: 'evt-sync-1',
      code: 'SYNC-CREATE',
      name: 'Sync Lock Event',
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Open Add Seats modal -> synchronous double submit fires addSeats once
    await user.click(screen.getAllByRole('button', { name: /add seats/i })[0]!);
    const seatsDialog = screen.getByRole('dialog');
    await waitFor(() => {
      expect(seatsDialog.contains(document.activeElement)).toBe(true);
    });

    const seatsForm = seatsDialog.querySelector('form');
    expect(seatsForm).not.toBeNull();
    fireEvent.submit(seatsForm!);
    fireEvent.submit(seatsForm!);

    expect(apiClient.addSeats).toHaveBeenCalledTimes(1);

    resolveAddSeats({ ...ACTIVE_EVENT, seatsAvailable: ACTIVE_EVENT.seatsAvailable + 10 });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
