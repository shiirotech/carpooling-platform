import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import { resetDb, loginAs, authHeader, futureIsoDate } from './helpers.js';

describe('Vehicle API (/api/vehicles)', () => {
    beforeEach(async () => {
        await resetDb();
    });

    describe('Access Control & Listing', () => {
        it('rejects unauthenticated (401), Passenger (403) and Administrator (403)', async () => {
            const noAuth = await request(app).get('/api/vehicles');
            expect(noAuth.status).toBe(401);

            const { token: passToken } = await loginAs('p1@test.com');
            const passRes = await request(app).get('/api/vehicles').set(authHeader(passToken));
            expect(passRes.status).toBe(403);

            const { token: adminToken } = await loginAs('admin@test.com');
            const adminRes = await request(app).get('/api/vehicles').set(authHeader(adminToken));
            expect(adminRes.status).toBe(403);
        });

        it('returns only the logged-in driver own vehicles (including Driver,Passenger)', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const d1Res = await request(app).get('/api/vehicles').set(authHeader(d1Token));
            expect(d1Res.status).toBe(200);
            expect(d1Res.body).toHaveLength(2);
            expect(d1Res.body.map((v: { plate_number: string }) => v.plate_number).sort()).toEqual([
                'LODZ567',
                'WAW1234'
            ]);

            const { token: dpToken } = await loginAs('dp@test.com');
            const dpRes = await request(app).get('/api/vehicles').set(authHeader(dpToken));
            expect(dpRes.status).toBe(200);
            expect(dpRes.body).toHaveLength(1);
            expect(dpRes.body[0].plate_number).toBe('KRK112');
        });
    });

    describe('POST /api/vehicles', () => {
        it('creates a new vehicle and normalizes plate_number to uppercase', async () => {
            const { token } = await loginAs('d1@test.com');

            const res = await request(app)
                .post('/api/vehicles')
                .set(authHeader(token))
                .send({
                    make: 'Mazda',
                    model: '3',
                    plate_number: '  gda9999 ',
                    seats: 5
                });

            expect(res.status).toBe(201);
            expect(res.body.id).toBeTypeOf('number');

            const listRes = await request(app).get('/api/vehicles').set(authHeader(token));
            const created = listRes.body.find((v: { id: number }) => v.id === res.body.id);
            expect(created).toMatchObject({
                make: 'Mazda',
                model: '3',
                plate_number: 'GDA9999',
                seats: 5
            });
        });

        it('rejects duplicate active plate_number with 409 (case-insensitive via normalization)', async () => {
            const { token } = await loginAs('d2@test.com');

            const res = await request(app)
                .post('/api/vehicles')
                .set(authHeader(token))
                .send({
                    make: 'Opel',
                    model: 'Astra',
                    plate_number: 'waw1234',
                    seats: 4
                });

            expect(res.status).toBe(409);
            expect(res.body.error).toMatch(/already registered/i);
        });

        it('rejects invalid vehicle data (seats < 2, float seats, blank fields) with 400', async () => {
            const { token } = await loginAs('d1@test.com');

            const oneSeat = await request(app)
                .post('/api/vehicles')
                .set(authHeader(token))
                .send({ make: 'Smart', model: 'Solo', plate_number: 'SOLO1', seats: 1 });
            expect(oneSeat.status).toBe(400);

            const floatSeat = await request(app)
                .post('/api/vehicles')
                .set(authHeader(token))
                .send({ make: 'Smart', model: 'Two', plate_number: 'TWO22', seats: 3.5 });
            expect(floatSeat.status).toBe(400);

            const missingFields = await request(app)
                .post('/api/vehicles')
                .set(authHeader(token))
                .send({ make: '   ', model: '', plate_number: 'X', seats: 4 });
            expect(missingFields.status).toBe(400);

            const invalidPlate = await request(app)
                .post('/api/vehicles')
                .set(authHeader(token))
                .send({ make: 'Toyota', model: 'Yaris', plate_number: 'WAW@123!', seats: 4 });
            expect(invalidPlate.status).toBe(400);
        });
    });

    describe('PUT /api/vehicles/:id', () => {
        it('updates vehicle details and prevents editing another driver vehicle', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');

            const okRes = await request(app)
                .put('/api/vehicles/1')
                .set(authHeader(d1Token))
                .send({ model: 'Corolla Hybrid' });
            expect(okRes.status).toBe(200);

            // Vehicle 3 belongs to driver 2
            const otherRes = await request(app)
                .put('/api/vehicles/3')
                .set(authHeader(d1Token))
                .send({ model: 'Stolen' });
            expect(otherRes.status).toBe(404);
        });

        it('validates params, empty body and seats >= 2', async () => {
            const { token } = await loginAs('d1@test.com');

            const badId = await request(app)
                .put('/api/vehicles/abc')
                .set(authHeader(token))
                .send({ make: 'Toyota' });
            expect(badId.status).toBe(400);

            const emptyBody = await request(app)
                .put('/api/vehicles/1')
                .set(authHeader(token))
                .send({});
            expect(emptyBody.status).toBe(400);

            const badSeats = await request(app)
                .put('/api/vehicles/1')
                .set(authHeader(token))
                .send({ seats: 1 });
            expect(badSeats.status).toBe(400);
        });

        it('blocks reducing seats below already accepted bookings on active rides', async () => {
            const { token: d2Token } = await loginAs('d2@test.com');

            // Vehicle 3 (3 seats) is used in full Ride 3 which has 2 accepted passenger seats
            // Reducing to 2 total seats leaves only 1 passenger seat -> must be rejected
            const res = await request(app)
                .put('/api/vehicles/3')
                .set(authHeader(d2Token))
                .send({ seats: 2 });

            expect(res.status).toBe(400);
            expect(res.body.error).toMatch(/cannot reduce vehicle seats/i);
        });

        it('increases seats_offered, reopens full ride to open and logs audit entry when seats increase', async () => {
            const { token: d2Token } = await loginAs('d2@test.com');
            const { token: adminToken } = await loginAs('admin@test.com');

            // Vehicle 3 has 3 seats; Ride 3 is full with 2/2 seats booked
            const updateRes = await request(app)
                .put('/api/vehicles/3')
                .set(authHeader(d2Token))
                .send({ seats: 4 });
            expect(updateRes.status).toBe(200);

            const rideRes = await request(app).get('/api/rides/3');
            expect(rideRes.status).toBe(200);
            expect(rideRes.body.seats_offered).toBe(3);
            expect(rideRes.body.status).toBe('open');
            expect(rideRes.body.free_seats).toBe(1);

            const auditRes = await request(app)
                .get('/api/audit-logs?entity_type=Ride&entity_id=3')
                .set(authHeader(adminToken));
            expect(auditRes.status).toBe(200);
            expect(auditRes.body.data[0]).toMatchObject({
                entity_type: 'Ride',
                entity_id: 3,
                old_status: 'full',
                new_status: 'open',
                changed_by_id: 3
            });
        });
    });

    describe('DELETE /api/vehicles/:id (Soft Delete & Deletion Protection)', () => {
        it('blocks deleting a vehicle used in a future non-cancelled ride', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');

            // Vehicle 1 is used in future open rides 1 and 8
            const res = await request(app)
                .delete('/api/vehicles/1')
                .set(authHeader(d1Token));

            expect(res.status).toBe(400);
            expect(res.body.error).toMatch(/future ride/i);
        });

        it('soft-deletes a vehicle with no future active rides, preserves past ride history and frees plate number', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');

            // Vehicle 2 is used in future open ride 2 and cancelled ride 5. Cancel ride 2 first:
            const cancelRes = await request(app)
                .put('/api/rides/2/status')
                .set(authHeader(d1Token))
                .send({ status: 'cancelled' });
            expect(cancelRes.status).toBe(200);

            // Now vehicle 2 can be soft-deleted
            const delRes = await request(app)
                .delete('/api/vehicles/2')
                .set(authHeader(d1Token));
            expect(delRes.status).toBe(200);

            // No longer listed in driver's garage
            const listRes = await request(app).get('/api/vehicles').set(authHeader(d1Token));
            expect(listRes.body.map((v: { id: number }) => v.id)).not.toContain(2);

            // Cannot edit, delete again or publish a new ride with soft-deleted vehicle
            const editDeleted = await request(app)
                .put('/api/vehicles/2')
                .set(authHeader(d1Token))
                .send({ model: 'Updated' });
            expect(editDeleted.status).toBe(404);

            const delAgain = await request(app)
                .delete('/api/vehicles/2')
                .set(authHeader(d1Token));
            expect(delAgain.status).toBe(404);

            const rideWithDeleted = await request(app)
                .post('/api/rides')
                .set(authHeader(d1Token))
                .send({
                    vehicle_id: 2,
                    origin: 'Warsaw',
                    destination: 'Gdansk',
                    departure: futureIsoDate(6),
                    price: 80,
                    seats_offered: 2
                });
            expect(rideWithDeleted.status).toBe(404);

            // Historical ride 5 still preserves full vehicle details
            const pastRide = await request(app).get('/api/rides/5');
            expect(pastRide.status).toBe(200);
            expect(pastRide.body).toMatchObject({
                vehicle_make: 'Honda',
                vehicle_model: 'Civic',
                vehicle_plate: 'LODZ567'
            });

            // Plate number 'LODZ567' can now be re-registered on a new active vehicle
            const reregister = await request(app)
                .post('/api/vehicles')
                .set(authHeader(d1Token))
                .send({
                    make: 'Honda',
                    model: 'Accord',
                    plate_number: 'LODZ567',
                    seats: 5
                });
            expect(reregister.status).toBe(201);
        });
    });
});