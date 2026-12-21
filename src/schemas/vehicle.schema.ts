import { z } from 'zod';

export const createVehicleBodySchema = z.object({
    make: z
        .string({ error: 'Vehicle make is required' })
        .trim()
        .min(1, 'Vehicle make is required')
        .max(50, 'Vehicle make must be at most 50 characters'),
    model: z
        .string({ error: 'Vehicle model is required' })
        .trim()
        .min(1, 'Vehicle model is required')
        .max(50, 'Vehicle model must be at most 50 characters'),
    plate_number: z
        .string({ error: 'Plate number is required' })
        .trim()
        .toUpperCase()
        .min(2, 'Plate number must be at least 2 characters')
        .max(20, 'Plate number must be at most 20 characters')
        .regex(/^[A-Z0-9 -]+$/, 'Plate number can only contain letters, numbers, spaces, and hyphens'),
    seats: z
        .number({ error: 'Seats must be an integer' })
        .int('Seats must be an integer')
        .min(2, 'Vehicle must have at least 2 seats (including the driver)')
        .max(60, 'Vehicle seats cannot exceed 60')
});

export const updateVehicleBodySchema = z
    .object({
        make: z
            .string({ error: 'Vehicle make must be a string' })
            .trim()
            .min(1, 'Vehicle make cannot be empty')
            .max(50, 'Vehicle make must be at most 50 characters')
            .optional(),
        model: z
            .string({ error: 'Vehicle model must be a string' })
            .trim()
            .min(1, 'Vehicle model cannot be empty')
            .max(50, 'Vehicle model must be at most 50 characters')
            .optional(),
        plate_number: z
            .string({ error: 'Plate number must be a string' })
            .trim()
            .toUpperCase()
            .min(2, 'Plate number must be at least 2 characters')
            .max(20, 'Plate number must be at most 20 characters')
            .regex(/^[A-Z0-9 -]+$/, 'Plate number can only contain letters, numbers, spaces, and hyphens')
            .optional(),
        seats: z
            .number({ error: 'Seats must be an integer' })
            .int('Seats must be an integer')
            .min(2, 'Vehicle must have at least 2 seats (including the driver)')
            .max(60, 'Vehicle seats cannot exceed 60')
            .optional()
    })
    .refine(
        (data) =>
            data.make !== undefined ||
            data.model !== undefined ||
            data.plate_number !== undefined ||
            data.seats !== undefined,
        { message: 'Provide at least one field to update' }
    );

export type CreateVehicleBody = z.infer<typeof createVehicleBodySchema>;
export type UpdateVehicleBody = z.infer<typeof updateVehicleBodySchema>;