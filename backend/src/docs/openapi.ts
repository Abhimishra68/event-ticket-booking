const errorResponse = (description: string) => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/ErrorEnvelope' },
    },
  },
});

const eventIdParam = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
  description: 'Event UUID',
};

const bookingIdParam = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
  description: 'Booking UUID',
};

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Event Ticket Booking API',
    version: '1.0.0',
    description:
      'RESTful Event Ticket Booking System built with Express, TypeScript, Prisma, and PostgreSQL. Uses JWT Bearer authentication, integer paise monetary units, UTC timestamps, and atomic conditional updates for concurrency safety.',
  },
  servers: [
    {
      url: '/',
      description: 'Current API host',
    },
  ],
  tags: [
    { name: 'Health', description: 'Service liveness check' },
    { name: 'Auth', description: 'User registration and JWT authentication' },
    { name: 'Events', description: 'Upcoming event listing, search, and Admin CRUD' },
    { name: 'Bookings', description: 'Ticket booking, history, and cancellation' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ErrorDetail: {
        type: 'object',
        properties: {
          field: { type: 'string', example: 'tickets' },
          message: { type: 'string', example: 'tickets must be at least 1' },
        },
        required: ['message'],
      },
      ErrorEnvelope: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string', example: 'Invalid request payload' },
              details: {
                type: 'array',
                items: { $ref: '#/components/schemas/ErrorDetail' },
              },
            },
            required: ['code', 'message'],
          },
        },
        required: ['error'],
      },
      HealthResponse: {
        type: 'object',
        properties: {
          status: { type: 'string', example: 'ok' },
          timestamp: { type: 'string', format: 'date-time' },
        },
        required: ['status', 'timestamp'],
      },
      RegisterRequest: {
        type: 'object',
        required: ['name', 'email', 'password'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 120, example: 'Aarav Sharma' },
          email: { type: 'string', format: 'email', maxLength: 255, example: 'aarav@example.com' },
          password: {
            type: 'string',
            minLength: 8,
            maxLength: 128,
            description: 'Must contain at least 8 characters, one letter, and one number',
            example: 'Pass1234!',
          },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email', example: 'user@eventbooking.dev' },
          password: { type: 'string', example: 'UserPass123!' },
        },
      },
      PublicUser: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string' },
          email: { type: 'string', format: 'email' },
          role: { type: 'string', enum: ['USER', 'ADMIN'] },
          createdAt: { type: 'string', format: 'date-time' },
        },
        required: ['id', 'name', 'email', 'role', 'createdAt'],
      },
      LoginResponse: {
        type: 'object',
        properties: {
          token: { type: 'string' },
          expiresIn: { type: 'string', example: '1h' },
          user: { $ref: '#/components/schemas/PublicUser' },
        },
        required: ['token', 'expiresIn', 'user'],
      },
      EventCategory: {
        type: 'string',
        enum: ['CONCERT', 'CONFERENCE', 'SPORTS', 'THEATRE'],
      },
      Event: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          code: { type: 'string', example: 'CONF-2027-TS' },
          name: { type: 'string', example: 'TypeScript Summit India' },
          venue: { type: 'string', example: 'Bengaluru Convention Hall' },
          category: { $ref: '#/components/schemas/EventCategory' },
          startsAt: { type: 'string', format: 'date-time', description: 'UTC ISO-8601 timestamp' },
          ticketPricePaise: {
            type: 'integer',
            minimum: 0,
            example: 149900,
            description: 'Ticket price stored safely in integer paise (INR x 100)',
          },
          seatsAvailable: { type: 'integer', minimum: 0, example: 120 },
          deletedAt: { type: 'string', format: 'date-time', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
        required: [
          'id',
          'code',
          'name',
          'venue',
          'category',
          'startsAt',
          'ticketPricePaise',
          'seatsAvailable',
          'deletedAt',
          'createdAt',
          'updatedAt',
        ],
      },
      CreateEventRequest: {
        type: 'object',
        required: [
          'code',
          'name',
          'venue',
          'category',
          'startsAt',
          'ticketPricePaise',
          'seatsAvailable',
        ],
        properties: {
          code: { type: 'string', maxLength: 64, example: 'MUSIC-BLR-01' },
          name: { type: 'string', maxLength: 200, example: 'Indie Acoustics Live' },
          venue: { type: 'string', maxLength: 200, example: 'Koramangala Auditorium' },
          category: { $ref: '#/components/schemas/EventCategory' },
          startsAt: { type: 'string', format: 'date-time', example: '2027-07-15T14:30:00.000Z' },
          ticketPricePaise: { type: 'integer', minimum: 0, example: 99900 },
          seatsAvailable: { type: 'integer', minimum: 0, example: 150 },
        },
      },
      UpdateEventRequest: {
        type: 'object',
        description: 'Seats cannot be modified via PUT (use POST /api/events/{id}/add-seats)',
        required: ['code', 'name', 'venue', 'category', 'startsAt', 'ticketPricePaise'],
        properties: {
          code: { type: 'string', maxLength: 64, example: 'MUSIC-BLR-01' },
          name: { type: 'string', maxLength: 200, example: 'Indie Acoustics Live — Encore' },
          venue: { type: 'string', maxLength: 200, example: 'Koramangala Auditorium' },
          category: { $ref: '#/components/schemas/EventCategory' },
          startsAt: { type: 'string', format: 'date-time', example: '2027-07-15T15:30:00.000Z' },
          ticketPricePaise: { type: 'integer', minimum: 0, example: 129900 },
        },
      },
      AddSeatsRequest: {
        type: 'object',
        required: ['seats'],
        properties: {
          seats: { type: 'integer', minimum: 1, example: 25 },
        },
      },
      DeleteEventResponse: {
        type: 'object',
        properties: {
          message: { type: 'string' },
          eventId: { type: 'string', format: 'uuid' },
          deletedAt: { type: 'string', format: 'date-time' },
          cancelledBookingsCount: { type: 'integer', minimum: 0 },
        },
        required: ['message', 'eventId', 'deletedAt', 'cancelledBookingsCount'],
      },
      BookTicketsRequest: {
        type: 'object',
        required: ['tickets'],
        properties: {
          tickets: { type: 'integer', minimum: 1, example: 2 },
        },
      },
      Booking: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          userId: { type: 'string', format: 'uuid' },
          eventId: { type: 'string', format: 'uuid' },
          tickets: { type: 'integer', minimum: 1 },
          unitPricePaise: { type: 'integer', minimum: 0 },
          totalPricePaise: { type: 'integer', minimum: 0 },
          status: { type: 'string', enum: ['CONFIRMED', 'CANCELLED'] },
          bookedAt: { type: 'string', format: 'date-time' },
          cancelledAt: { type: 'string', format: 'date-time', nullable: true },
        },
        required: [
          'id',
          'userId',
          'eventId',
          'tickets',
          'unitPricePaise',
          'totalPricePaise',
          'status',
          'bookedAt',
          'cancelledAt',
        ],
      },
      BookingWithEvent: {
        allOf: [
          { $ref: '#/components/schemas/Booking' },
          {
            type: 'object',
            properties: {
              event: {
                type: 'object',
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  code: { type: 'string' },
                  name: { type: 'string' },
                  venue: { type: 'string' },
                  category: { $ref: '#/components/schemas/EventCategory' },
                  startsAt: { type: 'string', format: 'date-time' },
                  deletedAt: { type: 'string', format: 'date-time', nullable: true },
                },
                required: ['id', 'code', 'name', 'venue', 'category', 'startsAt', 'deletedAt'],
              },
            },
            required: ['event'],
          },
        ],
      },
    },
  },
  paths: {
    '/api/health': {
      get: {
        tags: ['Health'],
        summary: 'Health check',
        responses: {
          200: {
            description: 'Service is healthy',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/HealthResponse' },
              },
            },
          },
        },
      },
    },
    '/api/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new USER account',
        description:
          'Creates a standard USER account with bcrypt password hashing. Self-assigned roles are ignored.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/RegisterRequest' },
            },
          },
        },
        responses: {
          201: {
            description: 'Registered user',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/PublicUser' },
              },
            },
          },
          400: errorResponse('Validation error'),
          409: errorResponse('Email already exists'),
          429: errorResponse('Too many authentication requests'),
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate user and issue JWT',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/LoginRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'Authenticated with JWT token',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/LoginResponse' },
              },
            },
          },
          400: errorResponse('Validation error'),
          401: errorResponse('Invalid credentials'),
          429: errorResponse('Too many authentication requests'),
        },
      },
    },
    '/api/events': {
      get: {
        tags: ['Events'],
        summary: 'List upcoming events (ordered by startsAt ASC)',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'includePast',
            in: 'query',
            required: false,
            schema: { type: 'boolean', default: false },
            description: 'Admin-only flag to include non-deleted past events',
          },
        ],
        responses: {
          200: {
            description: 'List of events',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Event' },
                },
              },
            },
          },
          400: errorResponse('Invalid query parameter'),
          401: errorResponse('Missing or invalid JWT'),
          403: errorResponse('Non-admin attempted includePast=true'),
        },
      },
      post: {
        tags: ['Events'],
        summary: 'Create a new event (Admin only)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateEventRequest' },
            },
          },
        },
        responses: {
          201: {
            description: 'Event created',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Event' },
              },
            },
          },
          400: errorResponse('Validation error'),
          401: errorResponse('Missing or invalid JWT'),
          403: errorResponse('Admin role required'),
          409: errorResponse('Duplicate event code'),
        },
      },
    },
    '/api/events/search': {
      get: {
        tags: ['Events'],
        summary: 'Search upcoming events by name, venue, category, date range, and price range',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'name', in: 'query', schema: { type: 'string' } },
          { name: 'venue', in: 'query', schema: { type: 'string' } },
          { name: 'category', in: 'query', schema: { $ref: '#/components/schemas/EventCategory' } },
          {
            name: 'from',
            in: 'query',
            schema: { type: 'string' },
            description: 'Inclusive start date (YYYY-MM-DD or UTC ISO-8601)',
          },
          {
            name: 'to',
            in: 'query',
            schema: { type: 'string' },
            description: 'Inclusive end date (YYYY-MM-DD or UTC ISO-8601)',
          },
          {
            name: 'minPrice',
            in: 'query',
            schema: { type: 'integer', minimum: 0 },
            description: 'Minimum price in paise',
          },
          {
            name: 'maxPrice',
            in: 'query',
            schema: { type: 'integer', minimum: 0 },
            description: 'Maximum price in paise',
          },
        ],
        responses: {
          200: {
            description: 'Matching upcoming events',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Event' },
                },
              },
            },
          },
          400: errorResponse('Invalid or inverted search filters'),
          401: errorResponse('Missing or invalid JWT'),
        },
      },
    },
    '/api/events/{id}': {
      put: {
        tags: ['Events'],
        summary: 'Update event metadata (Admin only; seats immutable per ADR-003)',
        security: [{ bearerAuth: [] }],
        parameters: [eventIdParam],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdateEventRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'Updated event',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Event' },
              },
            },
          },
          400: errorResponse('Validation error or disallowed seats field'),
          401: errorResponse('Missing or invalid JWT'),
          403: errorResponse('Admin role required'),
          404: errorResponse('Event not found'),
          409: errorResponse('Duplicate event code'),
        },
      },
      delete: {
        tags: ['Events'],
        summary: 'Soft-delete event and cancel confirmed bookings (Admin only, ADR-002)',
        security: [{ bearerAuth: [] }],
        parameters: [eventIdParam],
        responses: {
          200: {
            description: 'Event soft-deleted',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/DeleteEventResponse' },
              },
            },
          },
          400: errorResponse('Invalid event UUID'),
          401: errorResponse('Missing or invalid JWT'),
          403: errorResponse('Admin role required'),
          404: errorResponse('Event not found or already deleted'),
        },
      },
    },
    '/api/events/{id}/add-seats': {
      post: {
        tags: ['Events'],
        summary: 'Atomically add seats to an event (Admin only)',
        security: [{ bearerAuth: [] }],
        parameters: [eventIdParam],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AddSeatsRequest' },
            },
          },
        },
        responses: {
          200: {
            description: 'Updated event with increased seat availability',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Event' },
              },
            },
          },
          400: errorResponse('Invalid seats count (must be integer >= 1) or UUID'),
          401: errorResponse('Missing or invalid JWT'),
          403: errorResponse('Admin role required'),
          404: errorResponse('Event not found'),
        },
      },
    },
    '/api/events/{id}/book': {
      post: {
        tags: ['Bookings'],
        summary: 'Book tickets atomically with price snapshot (concurrency-safe, ADR-007)',
        security: [{ bearerAuth: [] }],
        parameters: [
          eventIdParam,
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: false,
            schema: { type: 'string', minLength: 1, maxLength: 128 },
            description:
              'Optional client-generated idempotency key to prevent duplicate bookings on network retries or double-clicks',
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/BookTicketsRequest' },
            },
          },
        },
        responses: {
          201: {
            description: 'Confirmed booking with historical unit/total price snapshot',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Booking' },
              },
            },
          },
          400: errorResponse('Invalid ticket count or UUID'),
          401: errorResponse('Missing or invalid JWT'),
          404: errorResponse('Event not found or deleted'),
          409: errorResponse('Insufficient seats available or event already started'),
        },
      },
    },
    '/api/bookings/me': {
      get: {
        tags: ['Bookings'],
        summary: 'List authenticated user bookings (newest first) with event details',
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'User bookings list',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/BookingWithEvent' },
                },
              },
            },
          },
          401: errorResponse('Missing or invalid JWT'),
        },
      },
    },
    '/api/bookings/{id}/cancel': {
      post: {
        tags: ['Bookings'],
        summary: 'Cancel own confirmed booking before event starts and restore seats',
        security: [{ bearerAuth: [] }],
        parameters: [bookingIdParam],
        responses: {
          200: {
            description: 'Booking cancelled and tickets returned to event availability',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Booking' },
              },
            },
          },
          400: errorResponse('Invalid booking UUID'),
          401: errorResponse('Missing or invalid JWT'),
          403: errorResponse('Only booking owner can cancel'),
          404: errorResponse('Booking not found'),
          409: errorResponse('Already cancelled or event has already started'),
        },
      },
    },
  },
} as const;
