import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { dbGet } from '../db/query.js';
import { AppError } from '../utils/app-error.js';

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    throw new Error('FATAL ERROR: JWT_SECRET is not defined in the .env file');
}

// create a custom interface, which extends Request in order to introduce a 'user' property
export interface AuthRequest extends Request {
    user?: {
        id: number;
        roles: string;
    };
    token?: string;
    tokenExp?: number;
}

export const authenticateToken = async (
    req: AuthRequest,
    _res: Response,
    next: NextFunction
): Promise<void> => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        throw new AppError(401, 'Access denied. No token provided');
    }

    let payload: { id: number; roles: string; token_version?: number; exp?: number };
    try {
        payload = jwt.verify(token, JWT_SECRET) as {
            id: number;
            roles: string;
            token_version?: number;
            exp?: number;
        };
    } catch {
        throw new AppError(403, 'Invalid or expired token');
    }

    // Check if token has been revoked via logout
    const checkRevokedQuery = `SELECT 1 FROM revoked_tokens WHERE token = ?`;
    const revokedRow = await dbGet(checkRevokedQuery, [token]);

    if (revokedRow) {
        throw new AppError(401, 'Token has been revoked. Please log in again');
    }

    // Verify user still exists and token_version matches (invalidates sessions on role/password/email change)
    const checkUserQuery = `SELECT token_version FROM users WHERE id = ?`;
    const userRow = await dbGet<{ token_version: number }>(checkUserQuery, [payload.id]);

    if (!userRow || userRow.token_version !== payload.token_version) {
        throw new AppError(401, 'Session invalidated due to account changes. Please log in again');
    }

    req.user = { id: payload.id, roles: payload.roles };
    req.token = token;
    req.tokenExp = payload.exp;

    next();
};

// quick helper to protect routes meant only for specific roles
export const requireRole = (...allowedRoles: string[]) => {
    return (req: AuthRequest, _res: Response, next: NextFunction): void => {
        if (!req.user) {
            throw new AppError(401, 'Not authenticated');
        }

        if (!allowedRoles.includes(req.user.roles)) {
            throw new AppError(403, `Access denied. Requires one of: ${allowedRoles.join(', ')}`);
        }

        next();
    };
};