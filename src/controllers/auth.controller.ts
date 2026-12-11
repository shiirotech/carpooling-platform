import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { dbGet, dbRun } from '../db/query.js';
import { User, SafeUser } from '../models/user.model.js';
import { AuthRequest } from '../middleware/auth.middleware.js';
import { RegisterBody, LoginBody } from '../schemas/auth.schema.js';
import { AppError } from '../utils/app-error.js';

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    throw new Error('FATAL ERROR: JWT_SECRET is not defined in the .env file');
}

export const register = async (req: Request, res: Response): Promise<void> => {
    const { name, email, password, roles } = req.body as RegisterBody;

    const password_hash = await bcrypt.hash(password, 10);

    const query = `INSERT INTO users (name, email, password_hash, roles) VALUES (?, ?, ?, ?)`;

    let lastID: number;
    try {
        const result = await dbRun(query, [name, email, password_hash, roles]);
        lastID = result.lastID;
    } catch (err) {
        if (err instanceof Error && err.message.includes('UNIQUE')) {
            throw new AppError(409, 'Email is already in use');
        }
        throw err;
    }

    const newUser: SafeUser = {
        id: lastID,
        name,
        email,
        roles
    };

    res.status(201).json({ message: 'User registered successfully', user: newUser });
};

export const login = async (req: Request, res: Response): Promise<void> => {
    const { email, password } = req.body as LoginBody;

    const query = `SELECT * FROM users WHERE email = ?`;
    const row = await dbGet<User>(query, [email]);

    if (!row) {
        throw new AppError(401, 'Invalid email or password');
    }

    const passwordMatch = await bcrypt.compare(password, row.password_hash);

    if (!passwordMatch) {
        throw new AppError(401, 'Invalid email or password');
    }

    const token = jwt.sign(
        { id: row.id, roles: row.roles, token_version: row.token_version ?? 0 },
        JWT_SECRET,
        { expiresIn: '24h' }
    );

    const userLogged: SafeUser = {
        id: row.id!,
        name: row.name,
        email: row.email,
        roles: row.roles
    };

    res.status(200).json({ message: 'Login successful', token, user: userLogged });
};

export const logout = async (req: AuthRequest, res: Response): Promise<void> => {
    const token = req.token;
    const expiresAt = req.tokenExp;

    if (!token || !expiresAt) {
        throw new AppError(400, 'Invalid token');
    }

    const insertQuery = `INSERT OR IGNORE INTO revoked_tokens (token, expires_at) VALUES (?, ?)`;
    await dbRun(insertQuery, [token, expiresAt]);

    // Clean up already-expired tokens from the blocklist
    const cleanupQuery = `DELETE FROM revoked_tokens WHERE expires_at <= ?`;
    const nowInSeconds = Math.floor(Date.now() / 1000);

    try {
        await dbRun(cleanupQuery, [nowInSeconds]);
    } catch (cleanupErr) {
        console.error('Failed to clean up expired revoked tokens:', cleanupErr);
    }

    res.status(200).json({ message: 'Logout successful' });
};