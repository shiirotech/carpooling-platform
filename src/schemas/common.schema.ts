import { z } from 'zod';

// Helper to treat empty or whitespace-only query string values as undefined
export const emptyStringToUndefined = (val: unknown) =>
    typeof val === 'string' && val.trim() === '' ? undefined : val;

export const positiveIntFromString = (fieldName = 'ID') =>
    z
        .string({ error: `${fieldName} must be a positive integer` })
        .trim()
        .regex(/^\d+$/, `${fieldName} must be a positive integer`)
        .transform(Number)
        .refine((val) => Number.isSafeInteger(val) && val > 0, `${fieldName} must be a positive integer`);

export const nonNegativeIntFromString = (fieldName: string) =>
    z
        .string({ error: `${fieldName} must be a non-negative integer` })
        .trim()
        .regex(/^\d+$/, `${fieldName} must be a non-negative integer`)
        .transform(Number)
        .refine((val) => Number.isSafeInteger(val) && val >= 0, `${fieldName} must be a non-negative integer`);

export const nonNegativeNumberFromString = (fieldName: string) =>
    z
        .string({ error: `${fieldName} must be a non-negative number` })
        .trim()
        .refine((val) => val !== '' && !isNaN(Number(val)), `${fieldName} must be a non-negative number`)
        .transform(Number)
        .refine((val) => Number.isFinite(val) && val >= 0, `${fieldName} must be a non-negative number`);

export const optionalTrimmedString = z.preprocess(
    emptyStringToUndefined,
    z.string().trim().optional()
);

export const optionalPositiveIntQuery = (fieldName: string) =>
    z.preprocess(emptyStringToUndefined, positiveIntFromString(fieldName).optional());

export const optionalNonNegativeIntQuery = (fieldName: string) =>
    z.preprocess(emptyStringToUndefined, nonNegativeIntFromString(fieldName).optional());

export const optionalNonNegativeNumberQuery = (fieldName: string) =>
    z.preprocess(emptyStringToUndefined, nonNegativeNumberFromString(fieldName).optional());

export const optionalDateStringQuery = (fieldName: string) =>
    z.preprocess(
        emptyStringToUndefined,
        z
            .string()
            .trim()
            .refine((val) => !isNaN(new Date(val).getTime()), `Invalid ${fieldName} format`)
            .optional()
    );

export const paginationQuerySchema = (defaultLimit = 20) => ({
    page: z.preprocess(
        emptyStringToUndefined,
        positiveIntFromString('Page').optional().default(1)
    ),
    limit: z.preprocess(
        emptyStringToUndefined,
        z
            .string({ error: 'Limit must be an integer between 1 and 100' })
            .trim()
            .regex(/^\d+$/, 'Limit must be an integer between 1 and 100')
            .transform(Number)
            .refine((val) => Number.isSafeInteger(val) && val >= 1 && val <= 100, 'Limit must be an integer between 1 and 100')
            .optional()
            .default(defaultLimit)
    )
});

export const idParamSchema = z.object({
    id: positiveIntFromString('ID')
});

export const RIDE_STATUSES = ['open', 'full', 'departed', 'finished', 'cancelled'] as const;
export const BOOKING_STATUSES = ['pending', 'accepted', 'rejected', 'cancelled'] as const;
export const ALL_USER_ROLES = ['Passenger', 'Driver', 'Driver,Passenger', 'Administrator'] as const;
export const REGISTER_ROLES = ['Passenger', 'Driver', 'Driver,Passenger'] as const;