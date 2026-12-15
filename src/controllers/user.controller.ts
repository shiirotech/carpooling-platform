import { Response } from 'express';
import bcrypt from 'bcrypt';
import { AuthRequest } from '../middleware/auth.middleware.js';
import { dbAll, dbGet, dbRun } from '../db/query.js';
import { SafeUser } from '../models/user.model.js';
import {
    UpdateProfileBody,
    ChangePasswordBody,
    UpdateUserRolesBody
} from '../schemas/user.schema.js';
import { AppError } from '../utils/app-error.js';

export const readProfile = async (req: AuthRequest, res: Response): Promise<void> => {
    const user_id = req.user?.id;

    const query = `SELECT id, name, email, roles FROM users WHERE id = ?`;
    const row = await dbGet<SafeUser>(query, [user_id]);

    if (!row) {
        throw new AppError(404, 'User not found');
    }

    res.status(200).json(row);
};

export const updateProfile = async (req: AuthRequest, res: Response): Promise<void> => {
    const user_id = req.user?.id;
    const { name, email } = req.body as UpdateProfileBody;

    const getUserQuery = `SELECT email FROM users WHERE id = ?`;
    const currentUser = await dbGet<{ email: string }>(getUserQuery, [user_id]);

    if (!currentUser) {
        throw new AppError(404, 'User not found');
    }

    const fields: string[] = [];
    const params: (string | number)[] = [];

    if (name !== undefined) {
        fields.push('name = ?');
        params.push(name);
    }

    if (email !== undefined) {
        fields.push('email = ?');
        params.push(email);

        if (email !== currentUser.email) {
            fields.push('token_version = token_version + 1');
        }
    }

    params.push(user_id!);

    const query = `UPDATE users SET ${fields.join(', ')} WHERE id = ?`;

    try {
        await dbRun(query, params);
    } catch (err) {
        if (err instanceof Error && err.message.includes('UNIQUE')) {
            throw new AppError(409, 'Email is already in use');
        }
        throw err;
    }

    res.status(200).json({ message: 'Profile updated successfully' });
};

export const changePassword = async (req: AuthRequest, res: Response): Promise<void> => {
    const user_id = req.user?.id;
    const { oldPassword, newPassword } = req.body as ChangePasswordBody;

    const query = `SELECT password_hash FROM users WHERE id = ?`;
    const row = await dbGet<{ password_hash: string }>(query, [user_id]);

    if (!row) {
        throw new AppError(404, 'User not found');
    }

    const matches = await bcrypt.compare(oldPassword, row.password_hash);

    if (!matches) {
        throw new AppError(401, 'Incorrect current password');
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    const updateQuery = `UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?`;
    await dbRun(updateQuery, [newHash, user_id]);

    res.status(200).json({ message: 'Password updated successfully' });
};

// admin
export const readAllUsers = async (_req: AuthRequest, res: Response): Promise<void> => {
    const query = `SELECT id, name, email, roles FROM users`;
    const rows = await dbAll<SafeUser>(query);

    res.status(200).json(rows);
};

// admin
export const updateUserRoles = async (req: AuthRequest, res: Response): Promise<void> => {
    const { id: target_id } = res.locals.validated.params as { id: number };
    const { roles: newRoles } = req.body as UpdateUserRolesBody;

    // 1. Fetch user's current roles
    const getUserQuery = `SELECT roles FROM users WHERE id = ?`;
    const targetRow = await dbGet<{ roles: string }>(getUserQuery, [target_id]);

    if (!targetRow) {
        throw new AppError(404, 'User not found');
    }

    if (newRoles === targetRow.roles) {
        res.status(200).json({ message: 'User roles unchanged' });
        return;
    }

    const currentRoles = targetRow.roles.split(',');
    const proposedRoles = newRoles.split(',');

    const losingAdminRole = currentRoles.includes('Administrator') && !proposedRoles.includes('Administrator');
    const losingDriverRole = currentRoles.includes('Driver') && !proposedRoles.includes('Driver');
    const losingPassengerRole = currentRoles.includes('Passenger') && !proposedRoles.includes('Passenger');

    if (target_id === req.user?.id && losingAdminRole) {
        throw new AppError(400, 'Administrators cannot remove their own Administrator role');
    }

    // 2. If losing Driver role, verify no active/future rides exist
    if (losingDriverRole) {
        const checkDriverRides = `
            SELECT COUNT(*) as count FROM rides
            WHERE driver_id = ? AND status NOT IN ('finished', 'cancelled')
        `;

        const row = await dbGet<{ count: number }>(checkDriverRides, [target_id]);

        if (row && row.count > 0) {
            throw new AppError(400, 'Cannot remove Driver role while user has active or scheduled future rides');
        }
    }

    // 3. If losing Passenger role, verify no active/future bookings exist
    if (losingPassengerRole) {
        const checkPassengerBookings = `
            SELECT COUNT(*) as count FROM bookings b
            JOIN rides r ON b.ride_id = r.id
            WHERE b.passenger_id = ?
            AND b.status NOT IN ('rejected', 'cancelled')
            AND r.status NOT IN ('finished', 'cancelled')
        `;

        const row = await dbGet<{ count: number }>(checkPassengerBookings, [target_id]);

        if (row && row.count > 0) {
            throw new AppError(400, 'Cannot remove Passenger role while user has active or upcoming ride bookings');
        }
    }

    // 4. Apply role update and invalidate existing sessions
    const updateQuery = `UPDATE users SET roles = ?, token_version = token_version + 1 WHERE id = ?`;
    await dbRun(updateQuery, [newRoles, target_id]);

    res.status(200).json({ message: 'User roles updated successfully' });
};