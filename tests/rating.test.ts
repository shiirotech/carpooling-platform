import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import { resetDb, loginAs, authHeader } from './helpers.js';

describe('Rating API (/api/ratings)', () => {
    beforeEach(async () => {
        await resetDb();
    });

    describe('GET /api/ratings', () => {
        it('publicly lists all ratings with summary statistics', async () => {
            const res = await request(app).get('/api/ratings');

            expect(res.status).toBe(200);
            // Seeded ratings: 5, 4, 3 -> total 3, avg 4
            expect(res.body.summary).toEqual({
                total_ratings: 3,
                average_rating: 4
            });
            expect(res.body.ratings).toHaveLength(3);
        });

        it('filters ratings by driver_id and ride_id, and rejects invalid query params', async () => {
            // Driver 4 has ratings 5 (ride 4) and 3 (ride 10) -> avg 4
            const byDriver = await request(app).get('/api/ratings?driver_id=4');
            expect(byDriver.status).toBe(200);
            expect(byDriver.body.summary).toEqual({
                total_ratings: 2,
                average_rating: 4
            });
            expect(byDriver.body.ratings).toHaveLength(2);

            const byRide = await request(app).get('/api/ratings?ride_id=9');
            expect(byRide.status).toBe(200);
            expect(byRide.body.summary).toEqual({
                total_ratings: 1,
                average_rating: 4
            });
            expect(byRide.body.ratings[0].comment).toBe('Good ride');

            const badQuery = await request(app).get('/api/ratings?driver_id=abc');
            expect(badQuery.status).toBe(400);
        });
    });

    describe('POST /api/ratings', () => {
        it('allows a passenger with an accepted booking to rate a finished ride once and updates driver average', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const { token: p1Token } = await loginAs('p1@test.com');

            // Complete Ride 1 lifecycle: accept booking 1, depart, finish
            await request(app)
                .put('/api/bookings/1')
                .set(authHeader(d1Token))
                .send({ status: 'accepted' });
            await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(d1Token))
                .send({ status: 'departed' });
            await request(app)
                .put('/api/rides/1/status')
                .set(authHeader(d1Token))
                .send({ status: 'finished' });

            // Rate driver 1 (user 2)
            const rateRes = await request(app)
                .post('/api/ratings')
                .set(authHeader(p1Token))
                .send({ ride_id: 1, value: 5, comment: '  Smooth drive!  ' });

            expect(rateRes.status).toBe(201);
            expect(rateRes.body).toMatchObject({
                value: 5,
                comment: 'Smooth drive!',
                ride_id: 1,
                driver_id: 2
            });

            // Driver 1's average rating is now shown on their rides
            const rideRes = await request(app).get('/api/rides/2');
            expect(rideRes.body.driver_avg_rating).toBe(5);

            // Second rating for the same ride is rejected with 409 (DB UNIQUE constraint)
            const duplicateRes = await request(app)
                .post('/api/ratings')
                .set(authHeader(p1Token))
                .send({ ride_id: 1, value: 4 });
            expect(duplicateRes.status).toBe(409);
            expect(duplicateRes.body.error).toMatch(/already rated/i);
        });

        it('normalizes blank/whitespace comments to null', async () => {
            const { token: d1Token } = await loginAs('d1@test.com');
            const { token: p1Token } = await loginAs('p1@test.com');

            await request(app).put('/api/bookings/1').set(authHeader(d1Token)).send({ status: 'accepted' });
            await request(app).put('/api/rides/1/status').set(authHeader(d1Token)).send({ status: 'departed' });
            await request(app).put('/api/rides/1/status').set(authHeader(d1Token)).send({ status: 'finished' });

            const rateRes = await request(app)
                .post('/api/ratings')
                .set(authHeader(p1Token))
                .send({ ride_id: 1, value: 4, comment: '   ' });

            expect(rateRes.status).toBe(201);
            expect(rateRes.body.comment).toBeNull();
        });

        it('enforces business rules: ride must be finished, passenger must have accepted booking, driver cannot self-rate', async () => {
            const { token: p1Token } = await loginAs('p1@test.com');
            const { token: p2Token } = await loginAs('p2@test.com');
            const { token: dpToken } = await loginAs('dp@test.com');

            // Ride 3 is full (not finished) -> 400
            const notFinished = await request(app)
                .post('/api/ratings')
                .set(authHeader(p2Token))
                .send({ ride_id: 3, value: 5 });
            expect(notFinished.status).toBe(400);

            // Ride 4 is finished, but p1 had no accepted booking on it -> 403
            const noBooking = await request(app)
                .post('/api/ratings')
                .set(authHeader(p1Token))
                .send({ ride_id: 4, value: 5 });
            expect(noBooking.status).toBe(403);

            // Ride 4 belongs to driver dp (user 4) -> cannot rate self -> 400
            const selfRate = await request(app)
                .post('/api/ratings')
                .set(authHeader(dpToken))
                .send({ ride_id: 4, value: 5 });
            expect(selfRate.status).toBe(400);
            expect(selfRate.body.error).toMatch(/cannot rate themselves/i);
        });

        it('rejects out-of-range rating values (400) and non-passenger roles (403)', async () => {
            const { token: p1Token } = await loginAs('p1@test.com');
            const { token: d1Token } = await loginAs('d1@test.com');

            const tooHigh = await request(app)
                .post('/api/ratings')
                .set(authHeader(p1Token))
                .send({ ride_id: 4, value: 6 });
            expect(tooHigh.status).toBe(400);

            const floatVal = await request(app)
                .post('/api/ratings')
                .set(authHeader(p1Token))
                .send({ ride_id: 4, value: 3.5 });
            expect(floatVal.status).toBe(400);

            const driverRole = await request(app)
                .post('/api/ratings')
                .set(authHeader(d1Token))
                .send({ ride_id: 4, value: 5 });
            expect(driverRole.status).toBe(403);
        });
    });

    describe('DELETE /api/ratings/:id (Administrator)', () => {
        it('allows Admin to remove an abusive rating and blocks non-admins', async () => {
            const { token: adminToken } = await loginAs('admin@test.com');
            const { token: p4Token } = await loginAs('p4@test.com');

            const forbidden = await request(app)
                .delete('/api/ratings/1')
                .set(authHeader(p4Token));
            expect(forbidden.status).toBe(403);

            // Delete rating 3 (value 3 for driver 4 -> remaining rating for driver 4 is 5)
            const delRes = await request(app)
                .delete('/api/ratings/3')
                .set(authHeader(adminToken));
            expect(delRes.status).toBe(200);

            const driver4Ratings = await request(app).get('/api/ratings?driver_id=4');
            expect(driver4Ratings.body.summary).toEqual({
                total_ratings: 1,
                average_rating: 5
            });

            // Deleting again returns 404
            const notFound = await request(app)
                .delete('/api/ratings/3')
                .set(authHeader(adminToken));
            expect(notFound.status).toBe(404);
        });
    });
});
