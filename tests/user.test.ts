import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import { resetDb, loginAs, authHeader, DEMO_PASSWORD } from './helpers.js';

describe('User API (/api/users)', () => {
    beforeEach(async () => {
        await resetDb();
    });

    describe('Profile management', () => {
        it('GET /api/users/profile returns authenticated user without password_hash', async () => {
            const { token } = await loginAs('p1@test.com');

            const res = await request(app)
                .get('/api/users/profile')
                .set(authHeader(token));

            expect(res.status).toBe(200);
            expect(res.body).toEqual({
                id: 5,
                name: 'Pass One',
                email: 'p1@test.com',
                roles: 'Passenger'
            });
            expect(res.body.password_hash).toBeUndefined();
        });

        it('GET /api/users/profile rejects unauthenticated request with 401', async () => {
            const res = await request(app).get('/api/users/profile');
            expect(res.status).toBe(401);
        });

        it('PUT /api/users/profile/update keeps session on name-only edit, invalidates session on email change', async () => {
            const { token } = await loginAs('p1@test.com');

            // Name-only update keeps the current session active
            const nameOnlyRes = await request(app)
                .put('/api/users/profile/update')
                .set(authHeader(token))
                .send({ name: 'Updated Passenger' });
            expect(nameOnlyRes.status).toBe(200);

            const stillActiveRes = await request(app)
                .get('/api/users/profile')
                .set(authHeader(token));
            expect(stillActiveRes.status).toBe(200);
            expect(stillActiveRes.body.name).toBe('Updated Passenger');

            // Email update invalidates the old token
            const emailRes = await request(app)
                .put('/api/users/profile/update')
                .set(authHeader(token))
                .send({ email: 'P1.NEW@test.com' });
            expect(emailRes.status).toBe(200);

            const oldTokenRes = await request(app)
                .get('/api/users/profile')
                .set(authHeader(token));
            expect(oldTokenRes.status).toBe(401);

            // Logging in with the new email issues a valid token
            const { token: freshToken } = await loginAs('p1.new@test.com');
            const profileRes = await request(app)
                .get('/api/users/profile')
                .set(authHeader(freshToken));

            expect(profileRes.status).toBe(200);
            expect(profileRes.body.name).toBe('Updated Passenger');
            expect(profileRes.body.email).toBe('p1.new@test.com');
        });

        it('PUT /api/users/profile/update rejects empty payload (400) and duplicate email (409)', async () => {
            const { token } = await loginAs('p1@test.com');

            const emptyRes = await request(app)
                .put('/api/users/profile/update')
                .set(authHeader(token))
                .send({});
            expect(emptyRes.status).toBe(400);

            const dupRes = await request(app)
                .put('/api/users/profile/update')
                .set(authHeader(token))
                .send({ email: 'd1@test.com' });
            expect(dupRes.status).toBe(409);
        });

        it('PUT /api/users/profile/password changes password and enforces old password check', async () => {
            const { token } = await loginAs('p1@test.com');

            const wrongRes = await request(app)
                .put('/api/users/profile/password')
                .set(authHeader(token))
                .send({ oldPassword: 'wrong-password', newPassword: 'newpassword123' });
            expect(wrongRes.status).toBe(401);

            const shortRes = await request(app)
                .put('/api/users/profile/password')
                .set(authHeader(token))
                .send({ oldPassword: DEMO_PASSWORD, newPassword: '123' });
            expect(shortRes.status).toBe(400);

            const sameRes = await request(app)
                .put('/api/users/profile/password')
                .set(authHeader(token))
                .send({ oldPassword: DEMO_PASSWORD, newPassword: DEMO_PASSWORD });
            expect(sameRes.status).toBe(400);

            const okRes = await request(app)
                .put('/api/users/profile/password')
                .set(authHeader(token))
                .send({ oldPassword: DEMO_PASSWORD, newPassword: 'newpassword123' });
            expect(okRes.status).toBe(200);

            // Existing token is immediately invalidated after password change
            const oldTokenRes = await request(app)
                .get('/api/users/profile')
                .set(authHeader(token));
            expect(oldTokenRes.status).toBe(401);

            // Old password fails, new password works
            const oldLogin = await request(app)
                .post('/api/auth/login')
                .send({ email: 'p1@test.com', password: DEMO_PASSWORD });
            expect(oldLogin.status).toBe(401);

            const newLogin = await request(app)
                .post('/api/auth/login')
                .send({ email: 'p1@test.com', password: 'newpassword123' });
            expect(newLogin.status).toBe(200);
        });
    });

    describe('Administrator user & role management', () => {
        it('GET /api/users lists all users for Admin and blocks non-admins with 403', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');
            const { token: driverToken } = await loginAs('d1@test.com');

            const forbiddenRes = await request(app)
                .get('/api/users')
                .set(authHeader(driverToken));
            expect(forbiddenRes.status).toBe(403);

            const adminRes = await request(app)
                .get('/api/users')
                .set(authHeader(adminToken));
            expect(adminRes.status).toBe(200);
            expect(adminRes.body).toHaveLength(8);
            expect(adminRes.body[0].password_hash).toBeUndefined();
        });

        it('PUT /api/users/:id/roles updates role and invalidates the user existing session', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');
            const { token: oldUserToken } = await loginAs('p4@test.com');

            // User 8 (p4@test.com) only has a booking on finished ride 4
            const res = await request(app)
                .put('/api/users/8/roles')
                .set(authHeader(adminToken))
                .send({ roles: 'Driver' });

            expect(res.status).toBe(200);

            // Old token is immediately rejected with 401
            const staleRes = await request(app)
                .get('/api/users/profile')
                .set(authHeader(oldUserToken));
            expect(staleRes.status).toBe(401);

            // Re-logging in grants a fresh token with the new Driver role
            const { token: newUserToken, user } = await loginAs('p4@test.com');
            expect(user.roles).toBe('Driver');

            const vehiclesRes = await request(app)
                .get('/api/vehicles')
                .set(authHeader(newUserToken));
            expect(vehiclesRes.status).toBe(200);
        });

        it('PUT /api/users/:id/roles blocks removing Driver role while active rides exist', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');

            // User 2 (d1@test.com) has open rides
            const res = await request(app)
                .put('/api/users/2/roles')
                .set(authHeader(adminToken))
                .send({ roles: 'Passenger' });

            expect(res.status).toBe(400);
            expect(res.body.error).toMatch(/cannot remove driver role/i);
        });

        it('PUT /api/users/:id/roles blocks removing Passenger role while active bookings exist', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');

            // User 5 (p1@test.com) has a pending booking on open ride 1
            const res = await request(app)
                .put('/api/users/5/roles')
                .set(authHeader(adminToken))
                .send({ roles: 'Driver' });

            expect(res.status).toBe(400);
            expect(res.body.error).toMatch(/cannot remove passenger role/i);
        });

        it('PUT /api/users/:id/roles prevents Admin from removing their own Administrator role', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');

            const res = await request(app)
                .put('/api/users/1/roles')
                .set(authHeader(adminToken))
                .send({ roles: 'Passenger' });

            expect(res.status).toBe(400);
            expect(res.body.error).toMatch(/own administrator role/i);
        });

        it('PUT /api/users/:id/roles validates role enum, ID format, 404 and Role-Based Access Control', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');
            const { token: passToken } = await loginAs('p1@test.com');

            const forbiddenRes = await request(app)
                .put('/api/users/8/roles')
                .set(authHeader(passToken))
                .send({ roles: 'Driver' });
            expect(forbiddenRes.status).toBe(403);

            const badRoleRes = await request(app)
                .put('/api/users/8/roles')
                .set(authHeader(adminToken))
                .send({ roles: 'SuperAdmin' });
            expect(badRoleRes.status).toBe(400);

            const badIdRes = await request(app)
                .put('/api/users/abc/roles')
                .set(authHeader(adminToken))
                .send({ roles: 'Driver' });
            expect(badIdRes.status).toBe(400);

            const notFoundRes = await request(app)
                .put('/api/users/9999/roles')
                .set(authHeader(adminToken))
                .send({ roles: 'Driver' });
            expect(notFoundRes.status).toBe(404);
        });
    });
});