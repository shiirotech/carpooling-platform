import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware.js';
import db from '../db/database.js';
import { CreateRatingBody, ReadRatingsQuery } from '../schemas/rating.schema.js';

/*
 * Passenger rates the driver after a ride is finished (1 to 5, optional comment).
 * Only passengers with an accepted booking can rate and only once per ride.
 */
export const createRating = (req: AuthRequest, res: Response): void => {
    const passenger_id = req.user?.id;
    const { ride_id, value, comment } = req.body as CreateRatingBody;

    // 1. Fetch ride to verify it exists and is finished
    const getRideQuery = `SELECT id, driver_id, status FROM rides WHERE id = ?`;

    db.get(getRideQuery, [ride_id], (err, ride: { id: number; driver_id: number; status: string }) => {
        if (err) {
            res.status(500).json({ error: 'Database error while verifying ride' });
            return;
        }

        if (!ride) {
            res.status(404).json({ error: 'Ride not found' });
            return;
        }

        if (ride.driver_id === passenger_id) {
            res.status(400).json({ error: 'Drivers cannot rate themselves' });
            return;
        }

        if (ride.status !== 'finished') {
            res.status(400).json({ error: 'You can only rate a driver after the ride is finished' });
            return;
        }

        // 2. Verify passenger had an accepted booking for this ride
        const checkBookingQuery = `
            SELECT id FROM bookings 
            WHERE ride_id = ? AND passenger_id = ? AND status = 'accepted'
        `;

        db.get(checkBookingQuery, [ride_id, passenger_id], (bErr, booking) => {
            if (bErr) {
                res.status(500).json({ error: 'Database error while verifying booking' });
                return;
            }

            if (!booking) {
                res.status(403).json({ error: 'Only passengers with an accepted booking for this ride can rate the driver' });
                return;
            }

            // 3. Insert rating [UNIQUE(ride_id, passenger_id) enforces once-per-ride limit]
            const insertRatingQuery = `
                INSERT INTO ratings (value, comment, ride_id, passenger_id, driver_id)
                VALUES (?, ?, ?, ?, ?)
            `;

            db.run(insertRatingQuery, [value, comment, ride_id, passenger_id, ride.driver_id], function (insertErr) {
                if (insertErr) {
                    if (insertErr.message.includes('UNIQUE')) {
                        res.status(409).json({ error: 'You have already rated the driver for this ride' });
                    } else {
                        res.status(500).json({ error: 'Failed to submit rating' });
                    }
                    return;
                }

                res.status(201).json({
                    message: 'Rating submitted successfully',
                    rating_id: this.lastID,
                    value,
                    comment,
                    ride_id,
                    driver_id: ride.driver_id
                });
            });
        });
    });
};

/*
 * Retrieve ratings (publicly readable, supports optional ?driver_id= and ?ride_id= filters).
 * Also returns summary statistics (average_rating and total_ratings) for the matching scope.
 */
export const readRatings = (_req: Request, res: Response): void => {
    const { driver_id: driverId, ride_id: rideId } = res.locals.validated.query as ReadRatingsQuery;

    let whereClause = `WHERE 1=1`;
    const params: number[] = [];

    if (driverId !== undefined) {
        whereClause += ` AND rt.driver_id = ?`;
        params.push(driverId);
    }

    if (rideId !== undefined) {
        whereClause += ` AND rt.ride_id = ?`;
        params.push(rideId);
    }

    const summaryQuery = `
        SELECT 
            COUNT(*) AS total_ratings,
            ROUND(AVG(rt.value), 2) AS average_rating
        FROM ratings rt
        ${whereClause}
    `;

    db.get(summaryQuery, params, (sumErr, summary: { total_ratings: number; average_rating: number | null }) => {
        if (sumErr) {
            res.status(500).json({ error: 'Database error while summarizing ratings' });
            return;
        }

        const listQuery = `
            SELECT 
                rt.id,
                rt.value,
                rt.comment,
                rt.ride_id,
                rt.passenger_id,
                rt.driver_id,
                p.name AS passenger_name,
                d.name AS driver_name,
                r.origin,
                r.destination,
                r.departure
            FROM ratings rt
            JOIN users p ON rt.passenger_id = p.id
            JOIN users d ON rt.driver_id = d.id
            JOIN rides r ON rt.ride_id = r.id
            ${whereClause}
            ORDER BY rt.id DESC
        `;

        db.all(listQuery, params, (err, ratings: any[]) => {
            if (err) {
                res.status(500).json({ error: 'Database error while retrieving ratings' });
                return;
            }

            res.status(200).json({
                summary: {
                    total_ratings: summary ? summary.total_ratings : 0,
                    average_rating: summary ? summary.average_rating : null
                },
                ratings
            });
        });
    });
};

// admin
export const deleteRating = (_req: AuthRequest, res: Response): void => {
    const { id: rating_id } = res.locals.validated.params as { id: number };

    const deleteQuery = `DELETE FROM ratings WHERE id = ?`;

    db.run(deleteQuery, [rating_id], function (err) {
        if (err) {
            res.status(500).json({ error: 'Failed to delete rating' });
            return;
        }

        if (this.changes === 0) {
            res.status(404).json({ error: 'Rating not found' });
            return;
        }

        res.status(200).json({ message: 'Rating removed successfully' });
    });
};