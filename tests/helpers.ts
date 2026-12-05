import request from 'supertest';
import app from '../src/server.js';
import db from '../src/db/database.js';
import { initializeDatabase } from '../src/db/init.js';

export const DEMO_PASSWORD = process.env.DEFAULT_USER_PASSWORD || 'password123';

export const resetDb = async (): Promise<void> => {
    await initializeDatabase(db, { silent: true });
};

export const loginAs = async (
    email: string,
    password: string = DEMO_PASSWORD
): Promise<{ token: string; user: { id: number; name: string; email: string; roles: string } }> => {
    const res = await request(app)
        .post('/api/auth/login')
        .send({ email, password });

    if (res.status !== 200) {
        throw new Error(`Test helper loginAs(${email}) failed with status ${res.status}: ${JSON.stringify(res.body)}`);
    }

    return { token: res.body.token, user: res.body.user };
};

export const authHeader = (token: string): Record<string, string> => ({
    Authorization: `Bearer ${token}`
});

export const futureIsoDate = (daysFromNow = 5): string => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + daysFromNow);
    date.setUTCHours(10, 0, 0, 0);
    return date.toISOString();
};