# End-to-End Tests (Playwright)

Real browser end-to-end tests exercising the live Vite React SPA, Express API, and PostgreSQL database:

- `user-booking-flow.spec.ts`: Full booking lifecycle (`TC100`), registration, login/logout (`TC96`), sold-out disabled UI (`TC88`), URL-persisted search filters, seat decrement after booking, **My Bookings** cancellation confirmation dialog, and seat restoration.
- `admin-and-responsive.spec.ts`: Admin event creation, read-only seat edit (`ADR-003`), add-seats, soft-delete confirmation (`ADR-002`), live browser DOM XSS non-execution (`TC82`), and responsive viewport layout verification at `1280x800`, `768x1024`, and `375x812` (`TC90`).

## Running Locally

```bash
npm run test:e2e
```

Playwright automatically boots the backend (`http://localhost:4000/api/health`) and frontend (`http://localhost:5173`) web servers if not already running. Ensure database migrations and seed data (`npm run db:migrate && npm run db:seed`) have been applied first.
