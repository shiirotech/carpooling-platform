import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware.js';
import { dbAll, dbGet } from '../db/query.js';
import { AuditLogWithActor } from '../models/audit-log.model.js';
import { ReadAllAuditLogsQuery } from '../schemas/audit-log.schema.js';
import { AppError } from '../utils/app-error.js';

/*
 * Administrator views audit logs of ride and booking status changes.
 * Supports optional filtering by entity_type, entity_id, changed_by_id,
 * date range (from_date, to_date) and pagination (page, limit).
 */
export const readAllAuditLogs = async (_req: AuthRequest, res: Response): Promise<void> => {
    const {
        entity_type: entityType,
        entity_id: entityId,
        changed_by_id: changedById,
        from_date: fromDate,
        to_date: toDate,
        page,
        limit
    } = res.locals.validated.query as ReadAllAuditLogsQuery;

    let whereClause = `WHERE 1=1`;
    const filterParams: (string | number)[] = [];

    if (entityType) {
        whereClause += ` AND al.entity_type = ?`;
        filterParams.push(entityType);
    }

    if (entityId !== undefined) {
        whereClause += ` AND al.entity_id = ?`;
        filterParams.push(entityId);
    }

    if (changedById !== undefined) {
        whereClause += ` AND al.changed_by_id = ?`;
        filterParams.push(changedById);
    }

    if (fromDate) {
        whereClause += ` AND date(al.created_at) >= date(?)`;
        filterParams.push(fromDate);
    }

    if (toDate) {
        whereClause += ` AND date(al.created_at) <= date(?)`;
        filterParams.push(toDate);
    }

    const offset = (page - 1) * limit;

    // 1. Count total matching audit log entries for pagination metadata
    const countQuery = `
        SELECT COUNT(*) AS total
        FROM audit_logs al
        ${whereClause}
    `;

    const countRow = await dbGet<{ total: number }>(countQuery, filterParams);
    const total = countRow ? countRow.total : 0;
    const totalPages = Math.ceil(total / limit);

    // 2. Fetch paginated audit logs joined with actor details (newest first)
    const dataQuery = `
        SELECT
            al.id,
            al.entity_type,
            al.entity_id,
            al.old_status,
            al.new_status,
            al.created_at,
            al.changed_by_id,
            u.name AS changed_by_name,
            u.email AS changed_by_email,
            u.roles AS changed_by_roles
        FROM audit_logs al
        JOIN users u ON al.changed_by_id = u.id
        ${whereClause}
        ORDER BY al.created_at DESC, al.id DESC
        LIMIT ? OFFSET ?
    `;

    const logs = await dbAll<AuditLogWithActor>(dataQuery, [...filterParams, limit, offset]);

    res.status(200).json({
        data: logs,
        pagination: {
            total,
            page,
            limit,
            totalPages
        }
    });
};

// Administrator views a single audit log entry by ID.
export const readAuditLogById = async (_req: AuthRequest, res: Response): Promise<void> => {
    const { id: log_id } = res.locals.validated.params as { id: number };

    const query = `
        SELECT
            al.id,
            al.entity_type,
            al.entity_id,
            al.old_status,
            al.new_status,
            al.created_at,
            al.changed_by_id,
            u.name AS changed_by_name,
            u.email AS changed_by_email,
            u.roles AS changed_by_roles
        FROM audit_logs al
        JOIN users u ON al.changed_by_id = u.id
        WHERE al.id = ?
    `;

    const log = await dbGet<AuditLogWithActor>(query, [log_id]);

    if (!log) {
        throw new AppError(404, 'Audit log entry not found');
    }

    res.status(200).json(log);
};