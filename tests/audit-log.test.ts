import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import { resetDb, loginAs, authHeader } from './helpers.js';

describe('Audit Log API (/api/audit-logs - C2)', () => {
    beforeEach(async () => {
        await resetDb();
    });

    describe('Access Control & Read-Only Enforcement', () => {
        it('restricts access to Administrators only (401 unauthenticated, 403 non-admin)', async () => {
            const noAuth = await request(app).get('/api/audit-logs');
            expect(noAuth.status).toBe(401);

            const { token: d1Token } = await loginAs('d1@test.com');
            const driverRes = await request(app).get('/api/audit-logs').set(authHeader(d1Token));
            expect(driverRes.status).toBe(403);

            const { token: p1Token } = await loginAs('p1@test.com');
            const passRes = await request(app).get('/api/audit-logs').set(authHeader(p1Token));
            expect(passRes.status).toBe(403);

            const { token: dpToken } = await loginAs('dp@test.com');
            const dpRes = await request(app).get('/api/audit-logs').set(authHeader(dpToken));
            expect(dpRes.status).toBe(403);
        });

        it('is strictly read-only (POST/DELETE return 404)', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');

            const postRes = await request(app)
                .post('/api/audit-logs')
                .set(authHeader(adminToken))
                .send({ entity_type: 'Ride', entity_id: 1, new_status: 'open' });
            expect(postRes.status).toBe(404);

            const delRes = await request(app)
                .delete('/api/audit-logs/1')
                .set(authHeader(adminToken));
            expect(delRes.status).toBe(404);
        });
    });

    describe('GET /api/audit-logs', () => {
        it('returns seeded audit logs with actor details and pagination metadata (newest first)', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');

            const res = await request(app)
                .get('/api/audit-logs')
                .set(authHeader(adminToken));

            expect(res.status).toBe(200);
            expect(res.body.pagination).toEqual({
                total: 4,
                page: 1,
                limit: 20,
                totalPages: 1
            });
            expect(res.body.data).toHaveLength(4);
            expect(res.body.data[0]).toMatchObject({
                id: 4,
                entity_type: 'Booking',
                entity_id: 2,
                old_status: 'pending',
                new_status: 'accepted',
                changed_by_id: 3,
                changed_by_name: 'Driver Two',
                changed_by_email: 'd2@test.com',
                changed_by_roles: 'Driver'
            });
        });

        it('filters by entity_type, entity_id, changed_by_id, date range and paginates', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');

            const ridesOnly = await request(app)
                .get('/api/audit-logs?entity_type=Ride')
                .set(authHeader(adminToken));
            expect(ridesOnly.status).toBe(200);
            expect(ridesOnly.body.pagination.total).toBe(2);
            expect(ridesOnly.body.data.every((l: { entity_type: string }) => l.entity_type === 'Ride')).toBe(true);

            const byActor = await request(app)
                .get('/api/audit-logs?changed_by_id=2')
                .set(authHeader(adminToken));
            expect(byActor.status).toBe(200);
            expect(byActor.body.pagination.total).toBe(2); // ride 1 open and ride 5 cancelled

            const today = new Date().toISOString().slice(0, 10);
            const dateRange = await request(app)
                .get(`/api/audit-logs?from_date=${today}&to_date=${today}`)
                .set(authHeader(adminToken));
            expect(dateRange.status).toBe(200);
            expect(dateRange.body.pagination.total).toBe(4);

            const page2 = await request(app)
                .get('/api/audit-logs?page=2&limit=2')
                .set(authHeader(adminToken));
            expect(page2.status).toBe(200);
            expect(page2.body.pagination).toEqual({
                total: 4,
                page: 2,
                limit: 2,
                totalPages: 2
            });
            expect(page2.body.data).toHaveLength(2);
        });

        it('rejects invalid filter and date range query params with 400', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');

            const badType = await request(app)
                .get('/api/audit-logs?entity_type=Vehicle')
                .set(authHeader(adminToken));
            expect(badType.status).toBe(400);

            const badId = await request(app)
                .get('/api/audit-logs?entity_id=-5')
                .set(authHeader(adminToken));
            expect(badId.status).toBe(400);

            const invertedDates = await request(app)
                .get('/api/audit-logs?from_date=2026-12-31&to_date=2026-01-01')
                .set(authHeader(adminToken));
            expect(invertedDates.status).toBe(400);

            const badLimit = await request(app)
                .get('/api/audit-logs?limit=500')
                .set(authHeader(adminToken));
            expect(badLimit.status).toBe(400);
        });
    });

    describe('GET /api/audit-logs/:id', () => {
        it('returns a single audit log entry by ID, 400 on invalid ID and 404 when missing', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');

            const res = await request(app)
                .get('/api/audit-logs/1')
                .set(authHeader(adminToken));
            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({
                id: 1,
                entity_type: 'Ride',
                entity_id: 1,
                old_status: null,
                new_status: 'open',
                changed_by_email: 'd1@test.com'
            });

            const badId = await request(app)
                .get('/api/audit-logs/abc')
                .set(authHeader(adminToken));
            expect(badId.status).toBe(400);

            const notFound = await request(app)
                .get('/api/audit-logs/9999')
                .set(authHeader(adminToken));
            expect(notFound.status).toBe(404);
        });
    });
});