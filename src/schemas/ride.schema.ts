import { z } from 'zod';
import {
    RIDE_STATUSES,
    emptyStringToUndefined,
    optionalPositiveIntQuery,
    nonNegativeIntFromString,
    optionalDateStringQuery,
    paginationQuerySchema
} from './common.schema.js';

const optionalRideStatusQuery = z.preprocess(
    (val) => (typeof val === 'string' && val.trim() !== '' ? val.trim() : undefined),
    z
        .enum(RIDE_STATUSES, {
            error: `Invalid status filter. Allowed values are: ${RIDE_STATUSES.join(', ')}`
        })
        .optional()
);

const isWithinSearchDateRange = (val: string): boolean => {
    const parsed = new Date(val);
    const now = new Date();
    const minDate = new Date(
        Date.UTC(now.getFullYear() - 1, now.getMonth(), now.getDate() - 1, 0, 0, 0, 0)
    );
    const maxDate = new Date(
        Date.UTC(now.getFullYear() + 1, now.getMonth(), now.getDate() + 1, 23, 59, 59, 999)
    );
    return parsed >= minDate && parsed <= maxDate;
};

const optionalPriceQuery = (fieldName: string, max: number) =>
    z.preprocess(
        emptyStringToUndefined,
        z
            .string({ error: `${fieldName} must be a non-negative number with at most 1 decimal place` })
            .trim()
            .regex(
                /^\d+(\.\d)?$/,
                `${fieldName} must be a non-negative number with at most 1 decimal place`
            )
            .transform(Number)
            .refine(
                (val) => Number.isFinite(val) && val >= 0 && val <= max,
                `${fieldName} must be between 0 and ${max}`
            )
            .optional()
    );

const optionalSearchLocation = (fieldName: string) =>
    z.preprocess(
        emptyStringToUndefined,
        z
            .string()
            .trim()
            .max(100, `${fieldName} must be at most 100 characters`)
            .optional()
    );

export const createRideBodySchema = z.object({
    vehicle_id: z
        .number({ error: 'Vehicle ID must be a positive integer' })
        .int('Vehicle ID must be a positive integer')
        .positive('Vehicle ID must be a positive integer'),
    origin: z
        .string({ error: 'Origin is required' })
        .trim()
        .min(1, 'Origin is required')
        .max(100, 'Origin must be at most 100 characters'),
    destination: z
        .string({ error: 'Destination is required' })
        .trim()
        .min(1, 'Destination is required')
        .max(100, 'Destination must be at most 100 characters'),
    departure: z
        .string({ error: 'Departure date is required' })
        .trim()
        .refine((val) => !isNaN(new Date(val).getTime()), 'Invalid departure date format')
        .refine((val) => new Date(val) > new Date(), 'Departure time must be in the future')
        .transform((val) => new Date(val).toISOString()),
    price: z
        .number({ error: 'Price must be a non-negative number' })
        .min(0, 'Price cannot be negative'),
    seats_offered: z
        .number({ error: 'Seats offered must be a positive integer' })
        .int('Seats offered must be a positive integer')
        .positive('Seats offered must be greater than 0')
});

export const searchRidesQuerySchema = z
    .object({
        origin: optionalSearchLocation('Origin'),
        destination: optionalSearchLocation('Destination'),
        date: optionalDateStringQuery('date').refine(
            (val) => val === undefined || isWithinSearchDateRange(val),
            'Departure date must be within 1 year and 1 day from today'
        ),
        min_seats: z.preprocess(
            emptyStringToUndefined,
            nonNegativeIntFromString('Minimum seats')
                .refine((val) => val <= 59, 'Minimum seats cannot exceed 59')
                .optional()
        ),
        min_price: optionalPriceQuery('Minimum price', 1000),
        max_price: optionalPriceQuery('Maximum price', 5000),
        sort_by: z.preprocess(
            emptyStringToUndefined,
            z
                .enum(['departure', 'price'], {
                    error: "Invalid sorting value. Allowed values are: 'departure', 'price'"
                })
                .optional()
                .default('departure')
        ),
        sort_order: z.preprocess(
            (val) => (typeof val === 'string' && val.trim() !== '' ? val.trim().toLowerCase() : undefined),
            z
                .enum(['asc', 'desc'], {
                    error: "Invalid sorting order value. Allowed values are: 'asc', 'desc'"
                })
                .optional()
                .default('asc')
        ),
        ...paginationQuerySchema(10)
    })
    .refine(
        (data) =>
            data.min_price === undefined ||
            data.max_price === undefined ||
            data.min_price <= data.max_price,
        { message: 'Minimum price cannot be greater than maximum price' }
    );

export const readAllRidesQuerySchema = z.object({
    status: optionalRideStatusQuery,
    driver_id: optionalPositiveIntQuery('driver_id'),
    ...paginationQuerySchema(20)
});

export const readDriverRidesQuerySchema = z.object({
    status: optionalRideStatusQuery
});

export const updateRideStatusBodySchema = z.object({
    status: z.enum(['departed', 'finished', 'cancelled'], {
        error: 'Invalid status update. Allowed manual statuses are: departed, finished, cancelled'
    })
});

export type CreateRideBody = z.infer<typeof createRideBodySchema>;
export type SearchRidesQuery = z.infer<typeof searchRidesQuerySchema>;
export type ReadAllRidesQuery = z.infer<typeof readAllRidesQuerySchema>;
export type ReadDriverRidesQuery = z.infer<typeof readDriverRidesQuerySchema>;
export type UpdateRideStatusBody = z.infer<typeof updateRideStatusBodySchema>;