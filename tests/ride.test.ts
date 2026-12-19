import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import { resetDb, loginAs, authHeader, futureIsoDate } from './helpers.js';

describe('Ride API (/api/rides)', () => {
    beforeEach(async () => {
        await resetDb();
    });

    describe('POST /api/rides', () => {
        it('publishes a new ride and writes a Ride creation audit log (null -> open)', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const { token: adminToken } = await loginAs('admin@test.com');

            const res = await request(app)
                .post('/api/rides')
                .set(authHeader(d1Token))
                .send({
                    vehicle_id: 1,
                    origin: 'Warsaw',
                    destination: 'Lublin',
                    departure: futureIsoDate(12),
                    price: 65.5,
                    seats_offered: 3
                });

            expect(res.status).toBe(201);
            expect(res.body.ride_id).toBeTypeOf('number');

            const auditRes = await request(app)
                .get(`/api/audit-logs?entity_type=Ride&entity_id=${res.body.ride_id}`)
                .set(authHeader(adminToken));
            expect(auditRes.status).toBe(200);
            expect(auditRes.body.data[0]).toMatchObject({
                entity_type: 'Ride',
                entity_id: res.body.ride_id,
                old_status: null,
                new_status: 'open',
                changed_by_id: 2
            });
        });

        it('rejects seats_offered exceeding vehicle passenger capacity (vehicle.seats - 1)', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');

            // Vehicle 1 has 4 total seats -> max 3 passenger seats
            const res = await request(app)
                .post('/api/rides')
                .set(authHeader(d1Token))
                .send({
                    vehicle_id: 1,
                    origin: 'Warsaw',
                    destination: 'Lublin',
                    departure: futureIsoDate(12),
                    price: 50,
                    seats_offered: 4
                });

            expect(res.status).toBe(400);
            expect(res.body.error).toMatch(/capacity exceeded/i);
        });

        it('rejects using another driver vehicle (404), past departure (400) and non-driver roles (403)', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const { token: passToken } = await loginAs('p1@test.com');

            const otherVehicle = await request(app)
                .post('/api/rides')
                .set(authHeader(d1Token))
                .send({
                    vehicle_id: 3, // belongs to d2
                    origin: 'Warsaw',
                    destination: 'Gdansk',
                    departure: futureIsoDate(10),
                    price: 90,
                    seats_offered: 2
                });
            expect(otherVehicle.status).toBe(404);

            const pastRide = await request(app)
                .post('/api/rides')
                .set(authHeader(d1Token))
                .send({
                    vehicle_id: 1,
                    origin: 'Warsaw',
                    destination: 'Gdansk',
                    departure: '2020-01-01T10:00:00.000Z',
                    price: 90,
                    seats_offered: 2
                });
            expect(pastRide.status).toBe(400);

            const passAttempt = await request(app)
                .post('/api/rides')
                .set(authHeader(passToken))
                .send({
                    vehicle_id: 1,
                    origin: 'Warsaw',
                    destination: 'Gdansk',
                    departure: futureIsoDate(10),
                    price: 90,
                    seats_offered: 2
                });
            expect(passAttempt.status).toBe(403);
        });
    });

    describe('GET /api/rides (Public Search & Filtering/Sorting/Pagination)', () => {
        it('publicly returns only future open/full rides with free_seats and driver_avg_rating', async () => {
            const res = await request(app).get('/api/rides');

            expect(res.status).toBe(200);
            // future open/full rides: 1, 2, 3, 7, 8
            expect(res.body.pagination.total).toBe(5);
            expect(res.body.data).toHaveLength(5);

            const fullRide = res.body.data.find((r: { id: number }) => r.id === 3);
            expect(fullRide).toMatchObject({
                status: 'full',
                free_seats: 0,
                driver_avg_rating: 4
            });
        });

        it('filters by origin, destination, date, min_seats and price range', async () => {
            const originRes = await request(app).get('/api/rides?origin=warsaw&destination=lodz');
            expect(originRes.status).toBe(200);
            expect(originRes.body.data).toHaveLength(1);
            expect(originRes.body.data[0].id).toBe(1);

            // Filter by calendar date of Ride 1
            const ride1Date = originRes.body.data[0].departure.slice(0, 10);
            const dateRes = await request(app).get(`/api/rides?date=${ride1Date}`);
            expect(dateRes.status).toBe(200);
            expect(dateRes.body.data.map((r: { id: number }) => r.id)).toEqual([1]);

            // min_seats=1 excludes full ride 3 (free_seats = 0)
            const seatsRes = await request(app).get('/api/rides?min_seats=1');
            expect(seatsRes.status).toBe(200);
            expect(seatsRes.body.data.map((r: { id: number }) => r.id)).not.toContain(3);
            expect(seatsRes.body.pagination.total).toBe(4);

            // Price range 55..90 -> rides 2 (55), 8 (75), 7 (90)
            const priceRes = await request(app).get('/api/rides?min_price=55&max_price=90');
            expect(priceRes.status).toBe(200);
            expect(priceRes.body.pagination.total).toBe(3);
        });

        it('supports sorting by price/departure and pagination, and rejects invalid query params', async () => {
            const sortedDesc = await request(app).get('/api/rides?sort_by=price&sort_order=desc');
            expect(sortedDesc.status).toBe(200);
            const prices = sortedDesc.body.data.map((r: { price: number }) => r.price);
            expect(prices).toEqual([120, 90, 75, 55, 50]);

            const page2 = await request(app).get('/api/rides?sort_by=price&sort_order=asc&page=2&limit=2');
            expect(page2.status).toBe(200);
            expect(page2.body.pagination).toEqual({
                total: 5,
                page: 2,
                limit: 2,
                totalPages: 3
            });
            expect(page2.body.data.map((r: { price: number }) => r.price)).toEqual([75, 90]);

            const badRange = await request(app).get('/api/rides?min_price=100&max_price=50');
            expect(badRange.status).toBe(400);

            const badSort = await request(app).get('/api/rides?sort_by=origin');
            expect(badSort.status).toBe(400);

            const tooManySeats = await request(app).get('/api/rides?min_seats=60');
            expect(tooManySeats.status).toBe(400);

            const tooFarFuture = await request(app).get('/api/rides?date=2099-01-01');
            expect(tooFarFuture.status).toBe(400);

            const tooFarPast = await request(app).get('/api/rides?date=2020-01-01');
            expect(tooFarPast.status).toBe(400);

            const tooHighMinPrice = await request(app).get('/api/rides?min_price=1001');
            expect(tooHighMinPrice.status).toBe(400);

            const tooHighMaxPrice = await request(app).get('/api/rides?max_price=5001');
            expect(tooHighMaxPrice.status).toBe(400);

            const tooManyDecimals = await request(app).get('/api/rides?min_price=50.01');
            expect(tooManyDecimals.status).toBe(400);

            const oneDecimalValid = await request(app).get('/api/rides?min_price=50.5&max_price=90.5');
            expect(oneDecimalValid.status).toBe(200);
        });
    });

    describe('GET /api/rides/all, /api/rides/driver & /api/rides/:id', () => {
        it('GET /api/rides/all lists all rides for Admin with filters and blocks non-admins', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');
            const { token: d1Token } = await loginAs('d1@test.com');

            const forbidden = await request(app).get('/api/rides/all').set(authHeader(d1Token));
            expect(forbidden.status).toBe(403);

            const allRes = await request(app).get('/api/rides/all').set(authHeader(adminToken));
            expect(allRes.status).toBe(200);
            expect(allRes.body.pagination.total).toBe(10);

            const finishedRes = await request(app)
                .get('/api/rides/all?status=finished&driver_id=4')
                .set(authHeader(adminToken));
            expect(finishedRes.status).toBe(200);
            expect(finishedRes.body.pagination.total).toBe(2);
        });

        it('GET /api/rides/driver returns own rides with nested bookings and optional status filter', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');

            const res = await request(app).get('/api/rides/driver').set(authHeader(d1Token));
            expect(res.status).toBe(200);
            expect(res.body).toHaveLength(4); // rides 1, 2, 5, 8

            const ride1 = res.body.find((r: { id: number }) => r.id === 1);
            expect(ride1.bookings).toHaveLength(1);
            expect(ride1.bookings[0]).toMatchObject({ id: 1, status: 'pending' });

            const openOnly = await request(app)
                .get('/api/rides/driver?status=open')
                .set(authHeader(d1Token));
            expect(openOnly.status).toBe(200);
            expect(openOnly.body).toHaveLength(3);
        });

        it('GET /api/rides/:id returns detailed ride info, 400 on invalid ID and 404 on unknown ID', async () => {
            const rideRes = await request(app).get('/api/rides/7');
            expect(rideRes.status).toBe(200);
            // Driver 4 has ratings 5 and 3 -> average 4
            expect(rideRes.body).toMatchObject({
                id: 7,
                origin: 'Lodz',
                destination: 'Krakow',
                driver_avg_rating: 4,
                vehicle_make: 'Skoda'
            });

            const badId = await request(app).get('/api/rides/not-a-number');
            expect(badId.status).toBe(400);

            const missing = await request(app).get('/api/rides/9999');
            expect(missing.status).toBe(404);
        });
    });

    describe('PUT /api/rides/:id/status (Lifecycle & Cascade Cancellation)', () => {
        it('enforces valid lifecycle open -> departed -> finished and blocks invalid transitions', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');

            // Cannot finish before departing
            const prematureFinish = await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(d1Token))
                .send({ status: 'finished' });
            expect(prematureFinish.status).toBe(400);

            // Transition open -> departed
            const departRes = await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(d1Token))
                .send({ status: 'departed' });
            expect(departRes.status).toBe(200);

            // Cannot cancel once departed
            const cancelDeparted = await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(d1Token))
                .send({ status: 'cancelled' });
            expect(cancelDeparted.status).toBe(400);
            expect(cancelDeparted.body.error).toMatch(/already departed/i);

            // Transition departed -> finished
            const finishRes = await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(d1Token))
                .send({ status: 'finished' });
            expect(finishRes.status).toBe(200);

            // Terminal state cannot change further
            const afterFinish = await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(d1Token))
                .send({ status: 'cancelled' });
            expect(afterFinish.status).toBe(400);
        });

        it('cancelling a ride cascades to all active bookings and writes audit logs for both', async () => {
            const { token: d2Token } = await loginAs('d2@test.com');
            const { token: adminToken } = await loginAs('admin@test.com');

            // Ride 3 (full) has 2 accepted bookings (ids 2 and 3)
            const cancelRes = await request(app)
                .put('/api/rides/3/status')
                .set(authHeader(d2Token))
                .send({ status: 'cancelled' });
            expect(cancelRes.status).toBe(200);

            // Both bookings should now be cancelled
            const bookingsRes = await request(app)
                .get('/api/rides/3/bookings')
                .set(authHeader(d2Token));
            expect(bookingsRes.status).toBe(200);
            expect(bookingsRes.body.every((b: { status: string }) => b.status === 'cancelled')).toBe(true);

            // Audit logs should record ride 3 (full -> cancelled) and bookings 2 & 3 (accepted -> cancelled)
            const rideAudit = await request(app)
                .get('/api/audit-logs?entity_type=Ride&entity_id=3')
                .set(authHeader(adminToken));
            expect(rideAudit.body.data[0]).toMatchObject({
                old_status: 'full',
                new_status: 'cancelled',
                changed_by_id: 3
            });

            const booking2Audit = await request(app)
                .get('/api/audit-logs?entity_type=Booking&entity_id=2')
                .set(authHeader(adminToken));
            expect(booking2Audit.body.data[0]).toMatchObject({
                old_status: 'accepted',
                new_status: 'cancelled',
                changed_by_id: 3
            });
        });

        it('enforces ownership for drivers and restricts Admin to cancellation only', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const { token: adminToken } = await loginAs('admin@test.com');

            // Driver 1 cannot modify Driver 2's ride 3
            const otherDriver = await request(app)
                .put('/api/rides/3/status')
                .set(authHeader(d1Token))
                .send({ status: 'cancelled' });
            expect(otherDriver.status).toBe(403);

            // Admin cannot mark a ride as departed
            const adminDepart = await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(adminToken))
                .send({ status: 'departed' });
            expect(adminDepart.status).toBe(400);

            // Admin CAN cancel any driver's open ride
            const adminCancel = await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(adminToken))
                .send({ status: 'cancelled' });
            expect(adminCancel.status).toBe(200);
        });
    });
});