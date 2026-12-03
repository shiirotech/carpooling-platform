import { z } from 'zod';
import { REGISTER_ROLES } from './common.schema.js';

export const registerBodySchema = z.object({
    name: z
        .string({ error: 'Name is required' })
        .trim()
        .min(6, 'Name must be at least 6 characters')
        .max(30, 'Name must be at most 30 characters'),
    email: z
        .string({ error: 'Email is required' })
        .trim()
        .toLowerCase()
        .pipe(z.email('Invalid email format')),
    password: z
        .string({ error: 'Password is required' })
        .min(6, 'Password must be at least 6 characters')
        .max(128, 'Password must be at most 128 characters'),
    roles: z
        .enum(REGISTER_ROLES, {
            error: "Invalid role. Allowed values are: 'Passenger', 'Driver', 'Driver,Passenger'"
        })
        .optional()
        .default('Passenger')
});

export const loginBodySchema = z.object({
    email: z
        .string({ error: 'Email is required' })
        .trim()
        .toLowerCase()
        .pipe(z.email('Invalid email format')),
    password: z
        .string({ error: 'Password is required' })
        .min(1, 'Password is required')
});

export type RegisterBody = z.infer<typeof registerBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;