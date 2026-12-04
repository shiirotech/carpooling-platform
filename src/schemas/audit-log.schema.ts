import { z } from 'zod';
import {
    optionalPositiveIntQuery,
    optionalDateStringQuery,
    paginationQuerySchema
} from './common.schema.js';

export const readAllAuditLogsQuerySchema = z
    .object({
        entity_type: z.preprocess(
            (val) => (typeof val === 'string' && val.trim() !== '' ? val.trim() : undefined),
            z
                .enum(['Ride', 'Booking'], {
                    error: "Invalid entity_type. Allowed values are: 'Ride', 'Booking'"
                })
                .optional()
        ),
        entity_id: optionalPositiveIntQuery('entity_id'),
        changed_by_id: optionalPositiveIntQuery('changed_by_id'),
        from_date: optionalDateStringQuery('from_date'),
        to_date: optionalDateStringQuery('to_date'),
        ...paginationQuerySchema(20)
    })
    .refine(
        (data) =>
            !data.from_date ||
            !data.to_date ||
            new Date(data.from_date) <= new Date(data.to_date),
        { message: 'from_date cannot be later than to_date' }
    );

export type ReadAllAuditLogsQuery = z.infer<typeof readAllAuditLogsQuerySchema>;