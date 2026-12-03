import { Router } from 'express';
import {
    createVehicle,
    readVehicles,
    updateVehicle,
    deleteVehicle
} from '../controllers/vehicle.controller.js';
import { authenticateToken, requireRole } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { idParamSchema } from '../schemas/common.schema.js';
import { createVehicleBodySchema, updateVehicleBodySchema } from '../schemas/vehicle.schema.js';

const router = Router();

// all vehicle endpoints require the user to be logged in and have the 'Driver' or 'Driver,Passenger' role
router.use(authenticateToken, requireRole('Driver', 'Driver,Passenger'));

router.post('/', validate({ body: createVehicleBodySchema }), createVehicle);
router.get('/', readVehicles);
router.put('/:id', validate({ params: idParamSchema, body: updateVehicleBodySchema }), updateVehicle);
router.delete('/:id', validate({ params: idParamSchema }), deleteVehicle);

export default router;