import { Router } from 'express';
import { register, login, logout } from '../controllers/auth.controller.js';
import { authenticateToken } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { registerBodySchema, loginBodySchema } from '../schemas/auth.schema.js';

const router = Router();

router.post('/register', validate({ body: registerBodySchema }), register);
router.post('/login', validate({ body: loginBodySchema }), login);
router.post('/logout', authenticateToken, logout);

export default router;