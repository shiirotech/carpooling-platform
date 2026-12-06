import { Router } from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.middleware.js';
import { 
    createRide, 
    searchRides, 
    readAllRides,
    readDriverRides,
    readRideById, 
    updateRideStatus 
} from '../controllers/ride.controller.js';
import { getRideBookings } from '../controllers/booking.controller.js';
import { validate } from '../middleware/validate.middleware.js';
import { idParamSchema } from '../schemas/common.schema.js';
import {
    createRideBodySchema,
    searchRidesQuerySchema,
    readAllRidesQuerySchema,
    readDriverRidesQuerySchema,
    updateRideStatusBodySchema
} from '../schemas/ride.schema.js';

const router = Router();

router.get('/', validate({ query: searchRidesQuerySchema }), searchRides);

router.get(
    '/all',
    authenticateToken,
    requireRole('Administrator'),
    validate({ query: readAllRidesQuerySchema }),
    readAllRides
);

router.get(
    '/driver',
    authenticateToken,
    requireRole('Driver', 'Driver,Passenger'),
    validate({ query: readDriverRidesQuerySchema }),
    readDriverRides
);

router.get('/:id', validate({ params: idParamSchema }), readRideById);

router.get(
    '/:id/bookings',
    authenticateToken,
    requireRole('Driver', 'Driver,Passenger'),
    validate({ params: idParamSchema }),
    getRideBookings
);

router.post(
    '/',
    authenticateToken,
    requireRole('Driver', 'Driver,Passenger'),
    validate({ body: createRideBodySchema }),
    createRide
);

router.put(
    '/:id/status',
    authenticateToken,
    requireRole('Driver', 'Driver,Passenger', 'Administrator'),
    validate({ params: idParamSchema, body: updateRideStatusBodySchema }),
    updateRideStatus
);

export default router;