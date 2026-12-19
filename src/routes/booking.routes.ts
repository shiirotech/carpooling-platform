import { Router } from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.middleware.js';
import {
    createBooking,
    respondToBooking,
    cancelBooking,
    readAllBookings
} from '../controllers/booking.controller.js';
import { validate } from '../middleware/validate.middleware.js';
import { idParamSchema } from '../schemas/common.schema.js';
import {
    readBookingsQuerySchema,
    createBookingBodySchema,
    respondToBookingBodySchema
} from '../schemas/booking.schema.js';

const router = Router();

// Passenger booking actions
router.post(
    '/',
    authenticateToken,
    requireRole('Passenger', 'Driver,Passenger'),
    validate({ body: createBookingBodySchema }),
    createBooking
);
router.get(
    '/',
    authenticateToken,
    requireRole('Passenger', 'Driver,Passenger'),
    validate({ query: readBookingsQuerySchema }),
    readAllBookings
);
router.delete(
    '/:id',
    authenticateToken,
    requireRole('Passenger', 'Driver,Passenger'),
    validate({ params: idParamSchema }),
    cancelBooking
);

// Driver booking actions
router.put(
    '/:id',
    authenticateToken,
    requireRole('Driver', 'Driver,Passenger'),
    validate({ params: idParamSchema, body: respondToBookingBodySchema }),
    respondToBooking
);

export default router;