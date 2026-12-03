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

const router = Router();

router.get('/', searchRides);
router.get('/all', authenticateToken, requireRole('Administrator'), readAllRides);
router.get('/driver', authenticateToken, requireRole('Driver', 'Driver,Passenger'), readDriverRides);
router.get('/:id', readRideById);
router.get('/:id/bookings', authenticateToken, requireRole('Driver', 'Driver,Passenger'), getRideBookings);

router.post('/', authenticateToken, requireRole('Driver', 'Driver,Passenger'), createRide);
router.put('/:id/status', authenticateToken, requireRole('Driver', 'Driver,Passenger', 'Administrator'), updateRideStatus);

export default router;