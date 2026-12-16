import { dbRun } from '../db/query.js';
import { AuditLog } from '../models/audit-log.model.js';

export const logAudit = async (entry: AuditLog): Promise<void> => {
    const query = `
        INSERT INTO audit_logs (entity_type, entity_id, old_status, new_status, changed_by_id)
        VALUES (?, ?, ?, ?, ?)
    `;

    await dbRun(query, [
        entry.entity_type,
        entry.entity_id,
        entry.old_status,
        entry.new_status,
        entry.changed_by_id
    ]);
};