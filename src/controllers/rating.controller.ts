import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware.js';
import { dbAll, dbGet, dbRun } from '../db/query.js';
import { RatingWithDetails } from '../models/rating.model.js';
import { CreateRatingBody, ReadRatingsQuery } from '../schemas/rating.schema.js';
import { AppError } from '../utils/app-error.js';

/*
 * Passenger rates the driver after a ride is finished (1 to 5 and optional comment).
 * Only passengers with an accepted booking can rate and only once per ride.
 */
export const createRating = async (req: AuthRequest, res: Response): Promise<void> => {
    const passenger_id = req.user?.id;
    const { ride_id, value, comment } = req.body as CreateRatingBody;

    // 1. Fetch ride to verify it exists and is finished
    const getRideQuery = `SELECT id, driver_id, status FROM rides WHERE id = ?`;
    const ride = await dbGet<{ id: number; driver_id: number; status: string }>(getRideQuery, [ride_id]);

    if (!ride) {
        throw new AppError(404, 'Ride not found');
    }

    if (ride.driver_id === passenger_id) {
        throw new AppError(400, 'Drivers cannot rate themselves');
    }

    if (ride.status !== 'finished') {
        throw new AppError(400, 'You can only rate a driver after the ride is finished');
    }

    // 2. Verify passenger had an accepted booking for this ride
    const checkBookingQuery = `
        SELECT id FROM bookings 
        WHERE ride_id = ? AND passenger_id = ? AND status = 'accepted'
    `;
    const booking = await dbGet<{ id: number }>(checkBookingQuery, [ride_id, passenger_id]);

    if (!booking) {
        throw new AppError(403, 'Only passengers with an accepted booking for this ride can rate the driver');
    }

    // 3. Insert rating: UNIQUE(ride_id, passenger_id) enforces once-per-ride limit
    const insertRatingQuery = `
        INSERT INTO ratings (value, comment, ride_id, passenger_id, driver_id)
        VALUES (?, ?, ?, ?, ?)
    `;

    let lastID: number;
    try {
        const result = await dbRun(insertRatingQuery, [value, comment, ride_id, passenger_id, ride.driver_id]);
        lastID = result.lastID;
    } catch (err) {
        if (err instanceof Error && err.message.includes('UNIQUE')) {
            throw new AppError(409, 'You have already rated the driver for this ride');
        }
        throw err;
    }

    res.status(201).json({
        message: 'Rating submitted successfully',
        rating_id: lastID,
        value,
        comment,
        ride_id,
        driver_id: ride.driver_id
    });
};

/*
 * Retrieve ratings (publicly readable, supports optional ?driver_id= and ?ride_id= filters).
 * Also returns summary statistics (average_rating and total_ratings) for the matching scope.
 */
export const readRatings = async (_req: Request, res: Response): Promise<void> => {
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

    const summary = await dbGet<{ total_ratings: number; average_rating: number | null }>(summaryQuery, params);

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

    const ratings = await dbAll<RatingWithDetails>(listQuery, params);

    res.status(200).json({
        summary: {
            total_ratings: summary ? summary.total_ratings : 0,
            average_rating: summary ? summary.average_rating : null
        },
        ratings
    });
};

// admin
export const deleteRating = async (_req: AuthRequest, res: Response): Promise<void> => {
    const { id: rating_id } = res.locals.validated.params as { id: number };

    const deleteQuery = `DELETE FROM ratings WHERE id = ?`;
    const { changes } = await dbRun(deleteQuery, [rating_id]);

    if (changes === 0) {
        throw new AppError(404, 'Rating not found');
    }

    res.status(200).json({ message: 'Rating removed successfully' });
};