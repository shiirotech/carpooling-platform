import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import { resetDb, loginAs, authHeader } from './helpers.js';

describe('Booking API (/api/bookings)', () => {
    beforeEach(async () => {
        await resetDb();
    });

    describe('POST /api/bookings', () => {
        it('creates a pending booking and writes a Booking creation audit log (null -> pending)', async () => {
            const { token: p2Token } = await loginAs('p2@test.com');
            const { token: adminToken } = await loginAs('admin@test.com');

            const res = await request(app)
                .post('/api/bookings')
                .set(authHeader(p2Token))
                .send({ ride_id: 1, seats: 2 });

            expect(res.status).toBe(201);
            expect(res.body).toMatchObject({
                status: 'pending',
                seats: 2,
                ride_id: 1
            });
            expect(res.body.booking_id).toBeTypeOf('number');

            const auditRes = await request(app)
                .get(`/api/audit-logs?entity_type=Booking&entity_id=${res.body.booking_id}`)
                .set(authHeader(adminToken));
            expect(auditRes.status).toBe(200);
            expect(auditRes.body.data[0]).toMatchObject({
                entity_type: 'Booking',
                entity_id: res.body.booking_id,
                old_status: null,
                new_status: 'pending',
                changed_by_id: 6
            });
        });

        it('allows Driver,Passenger to book another driver ride but blocks booking own ride', async () => {
            const { token: dpToken } = await loginAs('dp@test.com');

            // Ride 7 belongs to dp (user 4) -> blocked
            const ownRide = await request(app)
                .post('/api/bookings')
                .set(authHeader(dpToken))
                .send({ ride_id: 7, seats: 1 });
            expect(ownRide.status).toBe(400);
            expect(ownRide.body.error).toMatch(/own rides/i);

            // Ride 1 belongs to d1 (user 2) -> allowed
            const otherRide = await request(app)
                .post('/api/bookings')
                .set(authHeader(dpToken))
                .send({ ride_id: 1, seats: 1 });
            expect(otherRide.status).toBe(201);
        });

        it('blocks duplicate active bookings, over-capacity requests, non-open rides and invalid roles', async () => {
            const { token: p1Token } = await loginAs('p1@test.com');
            const { token: p2Token } = await loginAs('p2@test.com');
            const { token: d1Token } = await loginAs('d1@test.com');

            // p1 already has pending booking 1 on ride 1
            const dupRes = await request(app)
                .post('/api/bookings')
                .set(authHeader(p1Token))
                .send({ ride_id: 1, seats: 1 });
            expect(dupRes.status).toBe(400);
            expect(dupRes.body.error).toMatch(/already have an active or pending booking/i);

            // Ride 1 offers 3 seats; requesting 4 exceeds availability
            const tooMany = await request(app)
                .post('/api/bookings')
                .set(authHeader(p2Token))
                .send({ ride_id: 1, seats: 4 });
            expect(tooMany.status).toBe(400);
            expect(tooMany.body.error).toMatch(/not enough free seats/i);

            // Ride 3 is full, Ride 5 is cancelled
            const fullRide = await request(app)
                .post('/api/bookings')
                .set(authHeader(p1Token))
                .send({ ride_id: 3, seats: 1 });
            expect(fullRide.status).toBe(400);

            const cancelledRide = await request(app)
                .post('/api/bookings')
                .set(authHeader(p2Token))
                .send({ ride_id: 5, seats: 1 });
            expect(cancelledRide.status).toBe(400);

            // Pure Driver cannot create bookings
            const driverAttempt = await request(app)
                .post('/api/bookings')
                .set(authHeader(d1Token))
                .send({ ride_id: 7, seats: 1 });
            expect(driverAttempt.status).toBe(403);
        });
    });

    describe('GET /api/bookings & GET /api/rides/:id/bookings', () => {
        it('returns passenger own bookings with ride/driver/vehicle details and driver own ride bookings', async () => {
            const { token: p1Token } = await loginAs('p1@test.com');
            const { token: d1Token } = await loginAs('d1@test.com');

            const passBookings = await request(app)
                .get('/api/bookings')
                .set(authHeader(p1Token));
            expect(passBookings.status).toBe(200);
            expect(passBookings.body).toHaveLength(2); // bookings 1 and 5
            expect(passBookings.body[0]).toHaveProperty('driver_name');
            expect(passBookings.body[0]).toHaveProperty('vehicle_plate');

            const pendingOnly = await request(app)
                .get('/api/bookings?status=pending')
                .set(authHeader(p1Token));
            expect(pendingOnly.status).toBe(200);
            expect(pendingOnly.body).toHaveLength(1);
            expect(pendingOnly.body[0].status).toBe('pending');

            const badStatus = await request(app)
                .get('/api/bookings?status=invalid')
                .set(authHeader(p1Token));
            expect(badStatus.status).toBe(400);

            const ownRideBookings = await request(app)
                .get('/api/rides/1/bookings')
                .set(authHeader(d1Token));
            expect(ownRideBookings.status).toBe(200);
            expect(ownRideBookings.body).toHaveLength(1);
            expect(ownRideBookings.body[0].passenger_email).toBe('p1@test.com');

            // Driver 1 cannot view bookings on Driver 2's ride 3
            const otherRideBookings = await request(app)
                .get('/api/rides/3/bookings')
                .set(authHeader(d1Token));
            expect(otherRideBookings.status).toBe(404);
        });
    });

    describe('PUT /api/bookings/:id (Driver Decisions & Concurrency)', () => {
        it('rejects a pending booking without consuming seats and logs audit entry', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const { token: adminToken } = await loginAs('admin@test.com');

            const res = await request(app)
                .put('/api/bookings/1')
                .set(authHeader(d1Token))
                .send({ status: 'rejected' });
            expect(res.status).toBe(200);

            const rideRes = await request(app).get('/api/rides/1');
            expect(rideRes.body.free_seats).toBe(3);

            const auditRes = await request(app)
                .get('/api/audit-logs?entity_type=Booking&entity_id=1')
                .set(authHeader(adminToken));
            expect(auditRes.body.data[0]).toMatchObject({
                old_status: 'pending',
                new_status: 'rejected',
                changed_by_id: 2
            });
        });

        it('accepts bookings and automatically transitions ride open -> full with audit logs', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const { token: p2Token } = await loginAs('p2@test.com');
            const { token: adminToken } = await loginAs('admin@test.com');

            // Ride 1 has 3 seats offered and booking 1 (1 seat pending from p1)
            // Create a second booking for 2 seats from p2
            const createRes = await request(app)
                .post('/api/bookings')
                .set(authHeader(p2Token))
                .send({ ride_id: 1, seats: 2 });
            expect(createRes.status).toBe(201);

            // Accept booking 1 (1/3 occupied -> still open)
            const accept1 = await request(app)
                .put('/api/bookings/1')
                .set(authHeader(d1Token))
                .send({ status: 'accepted' });
            expect(accept1.status).toBe(200);
            expect(accept1.body.ride_status).toBe('open');

            // Accept second booking (3/3 occupied -> automatically becomes full)
            const accept2 = await request(app)
                .put(`/api/bookings/${createRes.body.booking_id}`)
                .set(authHeader(d1Token))
                .send({ status: 'accepted' });
            expect(accept2.status).toBe(200);
            expect(accept2.body.ride_status).toBe('full');

            const rideRes = await request(app).get('/api/rides/1');
            expect(rideRes.body.status).toBe('full');
            expect(rideRes.body.free_seats).toBe(0);

            const rideAudit = await request(app)
                .get('/api/audit-logs?entity_type=Ride&entity_id=1')
                .set(authHeader(adminToken));
            expect(rideAudit.body.data[0]).toMatchObject({
                old_status: 'open',
                new_status: 'full',
                changed_by_id: 2
            });
        });

        it('prevents overbooking when two accept requests arrive concurrently', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const { token: p2Token } = await loginAs('p2@test.com');
            const { token: p3Token } = await loginAs('p3@test.com');

            // Ride 2 has 3 seats offered. Two passengers each request 2 seats (2 + 2 = 4 > 3).
            const [b1, b2] = await Promise.all([
                request(app)
                    .post('/api/bookings')
                    .set(authHeader(p2Token))
                    .send({ ride_id: 2, seats: 2 }),
                request(app)
                    .post('/api/bookings')
                    .set(authHeader(p3Token))
                    .send({ ride_id: 2, seats: 2 })
            ]);
            expect(b1.status).toBe(201);
            expect(b2.status).toBe(201);

            // Driver simultaneously accepts both bookings
            const [res1, res2] = await Promise.all([
                request(app)
                    .put(`/api/bookings/${b1.body.booking_id}`)
                    .set(authHeader(d1Token))
                    .send({ status: 'accepted' }),
                request(app)
                    .put(`/api/bookings/${b2.body.booking_id}`)
                    .set(authHeader(d1Token))
                    .send({ status: 'accepted' })
            ]);

            const statuses = [res1.status, res2.status].sort();
            expect(statuses).toEqual([200, 400]);

            // Verify only 2 seats were occupied (1 seat free, never overbooked)
            const rideRes = await request(app).get('/api/rides/2');
            expect(rideRes.body.free_seats).toBe(1);
        });

        it('blocks non-owner drivers (403) and blocks processing bookings after ride departed (400)', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const { token: d2Token } = await loginAs('d2@test.com');

            // Driver 2 cannot respond to booking 1 on Driver 1's ride
            const wrongDriver = await request(app)
                .put('/api/bookings/1')
                .set(authHeader(d2Token))
                .send({ status: 'accepted' });
            expect(wrongDriver.status).toBe(403);

            // Mark Ride 1 as departed, then try to accept pending booking 1
            await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(d1Token))
                .send({ status: 'departed' });

            const afterDepart = await request(app)
                .put('/api/bookings/1')
                .set(authHeader(d1Token))
                .send({ status: 'accepted' });
            expect(afterDepart.status).toBe(400);
            expect(afterDepart.body.error).toMatch(/departed/i);
        });
    });

    describe('DELETE /api/bookings/:id (Passenger Cancellation)', () => {
        it('cancels an accepted booking on a full ride, reopens ride full -> open, and writes audit logs', async () => {
            const { token: p2Token } = await loginAs('p2@test.com');
            const { token: adminToken } = await loginAs('admin@test.com');

            // Booking 2 belongs to p2 (user 6) on full Ride 3
            const cancelRes = await request(app)
                .delete('/api/bookings/2')
                .set(authHeader(p2Token));
            expect(cancelRes.status).toBe(200);
            expect(cancelRes.body.ride_status).toBe('open');

            const rideRes = await request(app).get('/api/rides/3');
            expect(rideRes.body.status).toBe('open');
            expect(rideRes.body.free_seats).toBe(1);

            const bookingAudit = await request(app)
                .get('/api/audit-logs?entity_type=Booking&entity_id=2')
                .set(authHeader(adminToken));
            expect(bookingAudit.body.data[0]).toMatchObject({
                old_status: 'accepted',
                new_status: 'cancelled',
                changed_by_id: 6
            });

            const rideAudit = await request(app)
                .get('/api/audit-logs?entity_type=Ride&entity_id=3')
                .set(authHeader(adminToken));
            expect(rideAudit.body.data[0]).toMatchObject({
                old_status: 'full',
                new_status: 'open',
                changed_by_id: 6
            });
        });

        it('blocks cancelling another passenger booking (404), rejected booking (400) and past ride booking (400)', async () => {
            const { token: p1Token } = await loginAs('p1@test.com');
            const { token: p4Token } = await loginAs('p4@test.com');

            // Booking 2 belongs to p2, not p1
            const otherPassenger = await request(app)
                .delete('/api/bookings/2')
                .set(authHeader(p1Token));
            expect(otherPassenger.status).toBe(404);

            // Booking 5 belongs to p1 and is already rejected
            const alreadyRejected = await request(app)
                .delete('/api/bookings/5')
                .set(authHeader(p1Token));
            expect(alreadyRejected.status).toBe(400);

            // Booking 4 belongs to p4 on finished past Ride 4
            const pastRide = await request(app)
                .delete('/api/bookings/4')
                .set(authHeader(p4Token));
            expect(pastRide.status).toBe(400);
            expect(pastRide.body.error).toMatch(/departure time has passed/i);
        });
    });
});