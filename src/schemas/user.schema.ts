import { z } from 'zod';
import { ALL_USER_ROLES } from './common.schema.js';

export const updateProfileBodySchema = z
    .object({
        name: z
            .string({ error: 'Name must be a string' })
            .trim()
            .min(6, 'Name must be at least 6 characters')
            .max(30, 'Name must be at most 30 characters')
            .optional(),
        email: z
            .string({ error: 'Email must be a string' })
            .trim()
            .toLowerCase()
            .pipe(z.email('Invalid email format'))
            .optional()
    })
    .refine((data) => data.name !== undefined || data.email !== undefined, {
        message: 'Provide at least a name or email to update'
    });

export const changePasswordBodySchema = z
    .object({
        oldPassword: z
            .string({ error: 'Current password is required' })
            .min(1, 'Current password is required'),
        newPassword: z
            .string({ error: 'New password is required' })
            .min(6, 'New password must be at least 6 characters')
            .max(128, 'New password must be at most 128 characters')
    })
    .refine((data) => data.newPassword !== data.oldPassword, {
        message: 'New password must be different from current password',
        path: ['newPassword']
    });

export const updateUserRolesBodySchema = z.object({
    roles: z.enum(ALL_USER_ROLES, {
        error: "Invalid roles. Allowed values are: 'Passenger', 'Driver', 'Driver,Passenger', 'Administrator'"
    })
});

export type UpdateProfileBody = z.infer<typeof updateProfileBodySchema>;
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;
export type UpdateUserRolesBody = z.infer<typeof updateUserRolesBodySchema>;