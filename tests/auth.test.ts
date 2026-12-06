import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import { resetDb, loginAs, authHeader, DEMO_PASSWORD } from './helpers.js';

describe('Auth API (/api/auth)', () => {
    beforeEach(async () => {
        await resetDb();
    });

    describe('POST /api/auth/register', () => {
        it('registers a new user with default Passenger role and normalizes email', async () => {
            const res = await request(app)
                .post('/api/auth/register')
                .send({
                    name: 'New Student',
                    email: '  NewStudent@Test.COM  ',
                    password: 'secret123'
                });

            expect(res.status).toBe(201);
            expect(res.body.user).toMatchObject({
                name: 'New Student',
                email: 'newstudent@test.com',
                roles: 'Passenger'
            });
            expect(res.body.user.password_hash).toBeUndefined();
        });

        it('registers a user with Driver,Passenger role', async () => {
            const res = await request(app)
                .post('/api/auth/register')
                .send({
                    name: 'Dual Role User',
                    email: 'dual@test.com',
                    password: 'secret123',
                    roles: 'Driver,Passenger'
                });

            expect(res.status).toBe(201);
            expect(res.body.user.roles).toBe('Driver,Passenger');
        });

        it('rejects self-registration as Administrator with 400', async () => {
            const res = await request(app)
                .post('/api/auth/register')
                .send({
                    name: 'Sneaky Admin',
                    email: 'sneaky@test.com',
                    password: 'secret123',
                    roles: 'Administrator'
                });

            expect(res.status).toBe(400);
            expect(res.body.error).toBeDefined();
        });

        it('rejects invalid input (short name, bad email, short password) with 400', async () => {
            const res = await request(app)
                .post('/api/auth/register')
                .send({
                    name: 'Bob',
                    email: 'not-an-email',
                    password: '123'
                });

            expect(res.status).toBe(400);
            expect(res.body.details.length).toBeGreaterThanOrEqual(3);
        });

        it('rejects duplicate email with 409', async () => {
            const res = await request(app)
                .post('/api/auth/register')
                .send({
                    name: 'Duplicate User',
                    email: 'p1@test.com',
                    password: 'secret123'
                });

            expect(res.status).toBe(409);
            expect(res.body.error).toMatch(/already in use/i);
        });
    });

    describe('POST /api/auth/login', () => {
        it('logs in with valid credentials and returns JWT + SafeUser', async () => {
            const res = await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'd1@test.com',
                    password: DEMO_PASSWORD
                });

            expect(res.status).toBe(200);
            expect(typeof res.body.token).toBe('string');
            expect(res.body.user).toEqual({
                id: 2,
                name: 'Driver One',
                email: 'd1@test.com',
                roles: 'Driver'
            });
            expect(res.body.user.password_hash).toBeUndefined();
        });

        it('supports case-insensitive email on login', async () => {
            const res = await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'ADMIN@TEST.COM',
                    password: DEMO_PASSWORD
                });

            expect(res.status).toBe(200);
            expect(res.body.user.email).toBe('admin@test.com');
        });

        it('rejects wrong password with 401', async () => {
            const res = await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'd1@test.com',
                    password: 'wrong-password'
                });

            expect(res.status).toBe(401);
        });

        it('rejects unknown email with 401', async () => {
            const res = await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'nobody@test.com',
                    password: DEMO_PASSWORD
                });

            expect(res.status).toBe(401);
        });

        it('rejects missing or invalid credentials with 400', async () => {
            const res = await request(app)
                .post('/api/auth/login')
                .send({ email: 'bad-email', password: '' });

            expect(res.status).toBe(400);
        });
    });

    describe('POST /api/auth/logout & Token Revocation', () => {
        it('rejects logout without token (401) and with invalid token (403)', async () => {
            const noTokenRes = await request(app).post('/api/auth/logout');
            expect(noTokenRes.status).toBe(401);

            const badTokenRes = await request(app)
                .post('/api/auth/logout')
                .set(authHeader('invalid.jwt.token'));
            expect(badTokenRes.status).toBe(403);
        });

        it('revokes token on logout so subsequent protected requests fail with 401', async () => {
            const { token } = await loginAs('p1@test.com');

            // token works before logout
            const beforeRes = await request(app)
                .get('/api/users/profile')
                .set(authHeader(token));
            expect(beforeRes.status).toBe(200);

            // logout revokes token
            const logoutRes = await request(app)
                .post('/api/auth/logout')
                .set(authHeader(token));
            expect(logoutRes.status).toBe(200);

            // reusing the same token is immediately rejected
            const afterRes = await request(app)
                .get('/api/users/profile')
                .set(authHeader(token));
            expect(afterRes.status).toBe(401);
            expect(afterRes.body.error).toMatch(/revoked/i);
        });
    });
});