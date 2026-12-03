import { Router } from 'express';
import {
    readProfile,
    updateProfile,
    changePassword,
    readAllUsers,
    updateUserRoles
} from '../controllers/user.controller.js';
import { authenticateToken, requireRole } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { idParamSchema } from '../schemas/common.schema.js';
import {
    updateProfileBodySchema,
    changePasswordBodySchema,
    updateUserRolesBodySchema
} from '../schemas/user.schema.js';

const router = Router();

// profile management for logged-in users
router.get('/profile', authenticateToken, readProfile);
router.put('/profile/update', authenticateToken, validate({ body: updateProfileBodySchema }), updateProfile);
router.put('/profile/password', authenticateToken, validate({ body: changePasswordBodySchema }), changePassword);

// for admin
router.get('/', authenticateToken, requireRole('Administrator'), readAllUsers);
router.put(
    '/:id/roles',
    authenticateToken,
    requireRole('Administrator'),
    validate({ params: idParamSchema, body: updateUserRolesBodySchema }),
    updateUserRoles
);

export default router;