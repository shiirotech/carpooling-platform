import { Router } from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { idParamSchema } from '../schemas/common.schema.js';
import { readAllAuditLogsQuerySchema } from '../schemas/audit-log.schema.js';
import {
    readAllAuditLogs,
    readAuditLogById
} from '../controllers/audit-log.controller.js';

const router = Router();

// All audit log endpoints are restricted to Administrators and are strictly read-only
router.use(authenticateToken, requireRole('Administrator'));

router.get('/', validate({ query: readAllAuditLogsQuerySchema }), readAllAuditLogs);
router.get('/:id', validate({ params: idParamSchema }), readAuditLogById);

export default router;