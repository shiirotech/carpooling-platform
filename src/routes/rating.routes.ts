import { Router } from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.middleware.js';
import {
    createRating,
    readRatings,
    deleteRating
} from '../controllers/rating.controller.js';
import { validate } from '../middleware/validate.middleware.js';
import { idParamSchema } from '../schemas/common.schema.js';
import { createRatingBodySchema, readRatingsQuerySchema } from '../schemas/rating.schema.js';

const router = Router();

router.get('/', validate({ query: readRatingsQuerySchema }), readRatings);
router.post(
    '/',
    authenticateToken,
    requireRole('Passenger', 'Driver,Passenger'),
    validate({ body: createRatingBodySchema }),
    createRating
);
router.delete(
    '/:id',
    authenticateToken,
    requireRole('Administrator'),
    validate({ params: idParamSchema }),
    deleteRating
);

export default router;