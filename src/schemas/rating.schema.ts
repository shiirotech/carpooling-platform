import { z } from 'zod';
import { optionalPositiveIntQuery } from './common.schema.js';

export const createRatingBodySchema = z.object({
    ride_id: z
        .number({ error: 'Ride ID must be a positive integer' })
        .int('Ride ID must be a positive integer')
        .positive('Ride ID must be a positive integer'),
    value: z
        .number({ error: 'Rating value must be an integer between 1 and 5' })
        .int('Rating value must be an integer between 1 and 5')
        .min(1, 'Rating value must be an integer between 1 and 5')
        .max(5, 'Rating value must be an integer between 1 and 5'),
    comment: z
        .string({ error: 'Comment must be a string' })
        .trim()
        .max(500, 'Comment must be at most 500 characters')
        .nullable()
        .optional()
        .transform((val) => (val && val.length > 0 ? val : null))
});

export const readRatingsQuerySchema = z.object({
    driver_id: optionalPositiveIntQuery('Driver ID'),
    ride_id: optionalPositiveIntQuery('Ride ID')
});

export type CreateRatingBody = z.infer<typeof createRatingBodySchema>;
export type ReadRatingsQuery = z.infer<typeof readRatingsQuerySchema>;