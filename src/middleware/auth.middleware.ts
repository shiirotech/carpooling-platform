import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import db from '../db/database.js';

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

export const authenticateToken = (req: AuthRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        res.status(401).json({ error: 'Access denied. No token provided' });
        return;
    }

    jwt.verify(token, JWT_SECRET, (err, decoded) => {
        if (err) {
            res.status(403).json({ error: 'Invalid or expired token' });
            return;
        }

        const payload = decoded as { id: number; roles: string; exp?: number };

        // Check if token has been revoked via logout
        const checkRevokedQuery = `SELECT 1 FROM revoked_tokens WHERE token = ?`;
        db.get(checkRevokedQuery, [token], (dbErr, row) => {
            if (dbErr) {
                res.status(500).json({ error: 'Database error while verifying token' });
                return;
            }

            if (row) {
                res.status(401).json({ error: 'Token has been revoked. Please log in again' });
                return;
            }

            req.user = { id: payload.id, roles: payload.roles };
            req.token = token;
            req.tokenExp = payload.exp;

            next();
        });
    });
};

// quick helper to protect routes meant only for specific roles
export const requireRole = (...allowedRoles: string[]) => {
    return (req: AuthRequest, res: Response, next: NextFunction): void => {
        if (!req.user) {
            res.status(401).json({ error: 'Not authenticated' });
            return;
        }

        if (!allowedRoles.includes(req.user.roles)) {
            res.status(403).json({ error: `Access denied. Requires one of: ${allowedRoles.join(', ')}` });
            return;
        }

        next();
    };
};