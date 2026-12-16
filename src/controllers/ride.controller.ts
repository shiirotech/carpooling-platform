import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware.js';
import { dbAll, dbGet, dbRun } from '../db/query.js';
import {
    CreateRideBody,
    SearchRidesQuery,
    ReadAllRidesQuery,
    ReadDriverRidesQuery,
    UpdateRideStatusBody
} from '../schemas/ride.schema.js';
import { AppError } from '../utils/app-error.js';
import { logAudit } from '../utils/audit-log.js';

export const createRide = async (req: AuthRequest, res: Response): Promise<void> => {
    const driver_id = req.user?.id;
    const { vehicle_id, origin, destination, departure, price, seats_offered } = req.body as CreateRideBody;

    // 1. Check vehicle ownership, active status and capacity
    const getVehicleQuery = `SELECT seats FROM vehicles WHERE id = ? AND user_id = ? AND is_deleted = 0`;
    const vehicle = await dbGet<{ seats: number }>(getVehicleQuery, [vehicle_id, driver_id]);

    if (!vehicle) {
        throw new AppError(404, 'Vehicle not found or you do not have permission to use it');
    }

    const maxPassengerSeats = vehicle.seats - 1;

    if (seats_offered > maxPassengerSeats) {
        throw new AppError(
            400,
            `Vehicle capacity exceeded. This vehicle can offer a maximum of ${maxPassengerSeats} passenger seat(s)`
        );
    }

    // 2. Insert the new ride
    const insertRideQuery = `
        INSERT INTO rides (driver_id, vehicle_id, origin, destination, departure, price, seats_offered, status) 
        VALUES (?, ?, ?, ?, ?, ?, ?, 'open')
    `;

    const { lastID: rideId } = await dbRun(
        insertRideQuery,
        [driver_id, vehicle_id, origin, destination, departure, price, seats_offered]
    );

    // 3. Log ride creation
    await logAudit({
        entity_type: 'Ride',
        entity_id: rideId,
        old_status: null,
        new_status: 'open',
        changed_by_id: driver_id!
    });

    res.status(201).json({
        message: 'Ride published successfully',
        ride_id: rideId
    });
};

export const searchRides = async (_req: Request, res: Response): Promise<void> => {
    const {
        origin,
        destination,
        date,
        min_seats: minSeats,
        min_price: minPrice,
        max_price: maxPrice,
        sort_by: sortBy,
        sort_order: sortOrder,
        page,
        limit
    } = res.locals.validated.query as SearchRidesQuery;

    // Whitelist sorting columns (prevent SQL injection)
    const allowedSortColumns: Record<SearchRidesQuery['sort_by'], string> = {
        departure: 'r.departure',
        price: 'r.price'
    };

    const orderByColumn = allowedSortColumns[sortBy];
    const orderDirection = sortOrder === 'desc' ? 'DESC' : 'ASC';
    const offset = (page - 1) * limit;

    // Base WHERE clause: only future rides that are bookable or full
    let whereClause = `
        WHERE datetime(r.departure) > datetime('now') 
        AND r.status IN ('open', 'full')
    `;
    const filterParams: (string | number)[] = [];

    if (origin) {
        // using LIKE for case-insensitive, partial matching ("Warsaw" matches "Warsaw Central")
        whereClause += ` AND r.origin LIKE ?`;
        filterParams.push(`%${origin}%`);
    }

    if (destination) {
        whereClause += ` AND r.destination LIKE ?`;
        filterParams.push(`%${destination}%`);
    }

    if (date) {
        // use SQLite's date() function to ignore the time of day and match just the calendar date
        whereClause += ` AND date(r.departure) = date(?)`;
        filterParams.push(date);
    }

    if (minSeats !== undefined) {
        whereClause += ` AND (r.seats_offered - (SELECT IFNULL(SUM(b.seats), 0) FROM bookings b WHERE b.ride_id = r.id AND b.status = 'accepted')) >= ?`;
        filterParams.push(minSeats);
    }

    if (minPrice !== undefined) {
        whereClause += ` AND r.price >= ?`;
        filterParams.push(minPrice);
    }

    if (maxPrice !== undefined) {
        whereClause += ` AND r.price <= ?`;
        filterParams.push(maxPrice);
    }

    // 1. Count total matching rides for pagination metadata
    const countQuery = `
        SELECT COUNT(*) AS total 
        FROM rides r 
        ${whereClause}
    `;

    const countRow = await dbGet<{ total: number }>(countQuery, filterParams);
    const total = countRow ? countRow.total : 0;
    const totalPages = Math.ceil(total / limit);

    // 2. Fetch paginated, sorted ride records with derived free_seats and driver rating
    const dataQuery = `
        SELECT 
            r.id, 
            r.origin, 
            r.destination, 
            r.departure, 
            r.price, 
            r.seats_offered, 
            r.status,
            u.name AS driver_name,
            (SELECT ROUND(AVG(rt.value), 2) FROM ratings rt WHERE rt.driver_id = r.driver_id) AS driver_avg_rating,
            (r.seats_offered - (SELECT IFNULL(SUM(b.seats), 0) FROM bookings b WHERE b.ride_id = r.id AND b.status = 'accepted')) AS free_seats
        FROM rides r
        JOIN users u ON r.driver_id = u.id
        ${whereClause}
        ORDER BY ${orderByColumn} ${orderDirection}
        LIMIT ? OFFSET ?
    `;

    const rides = await dbAll(dataQuery, [...filterParams, limit, offset]);

    res.status(200).json({
        data: rides,
        pagination: {
            total,
            page,
            limit,
            totalPages
        }
    });
};

// Administrator views all rides regardless of status or departure time (with optional filtering & pagination)
export const readAllRides = async (_req: AuthRequest, res: Response): Promise<void> => {
    const {
        status,
        driver_id: driverId,
        page,
        limit
    } = res.locals.validated.query as ReadAllRidesQuery;

    let whereClause = `WHERE 1=1`;
    const filterParams: (string | number)[] = [];

    if (status) {
        whereClause += ` AND r.status = ?`;
        filterParams.push(status);
    }

    if (driverId !== undefined) {
        whereClause += ` AND r.driver_id = ?`;
        filterParams.push(driverId);
    }

    const offset = (page - 1) * limit;

    // 1. Count total matching rides for pagination metadata
    const countQuery = `SELECT COUNT(*) AS total FROM rides r ${whereClause}`;
    const countRow = await dbGet<{ total: number }>(countQuery, filterParams);
    const total = countRow ? countRow.total : 0;
    const totalPages = Math.ceil(total / limit);

    // 2. Fetch paginated ride records with driver and vehicle details
    const dataQuery = `
        SELECT
            r.id,
            r.origin,
            r.destination,
            r.departure,
            r.price,
            r.seats_offered,
            r.status,
            r.driver_id,
            u.name AS driver_name,
            u.email AS driver_email,
            r.vehicle_id,
            v.make AS vehicle_make,
            v.model AS vehicle_model,
            v.plate_number AS vehicle_plate,
            (r.seats_offered - (SELECT IFNULL(SUM(b.seats), 0) FROM bookings b WHERE b.ride_id = r.id AND b.status = 'accepted')) AS free_seats
        FROM rides r
        JOIN users u ON r.driver_id = u.id
        JOIN vehicles v ON r.vehicle_id = v.id
        ${whereClause}
        ORDER BY r.departure DESC
        LIMIT ? OFFSET ?
    `;

    const rides = await dbAll(dataQuery, [...filterParams, limit, offset]);

    res.status(200).json({
        data: rides,
        pagination: {
            total,
            page,
            limit,
            totalPages
        }
    });
};

export const readDriverRides = async (req: AuthRequest, res: Response): Promise<void> => {
    const driver_id = req.user?.id;
    const { status: statusFilter } = res.locals.validated.query as ReadDriverRidesQuery;

    let ridesQuery = `
        SELECT
            r.id,
            r.origin,
            r.destination,
            r.departure,
            r.price,
            r.seats_offered,
            r.status,
            r.vehicle_id,
            v.make AS vehicle_make,
            v.model AS vehicle_model,
            v.plate_number AS vehicle_plate,
            (r.seats_offered - (SELECT IFNULL(SUM(b.seats), 0) FROM bookings b WHERE b.ride_id = r.id AND b.status = 'accepted')) AS free_seats
        FROM rides r
        JOIN vehicles v ON r.vehicle_id = v.id
        WHERE r.driver_id = ?
    `;

    const params: (string | number)[] = [driver_id!];

    if (statusFilter) {
        ridesQuery += ` AND r.status = ?`;
        params.push(statusFilter);
    }

    ridesQuery += ` ORDER BY r.departure DESC`;

    const rides = await dbAll<{ id: number; [key: string]: unknown }>(ridesQuery, params);

    if (rides.length === 0) {
        res.status(200).json([]);
        return;
    }

    let bookingsQuery = `
        SELECT
            b.id,
            b.seats,
            b.status,
            b.created_at,
            b.ride_id,
            b.passenger_id,
            u.name AS passenger_name,
            u.email AS passenger_email
        FROM bookings b
        JOIN rides r ON b.ride_id = r.id
        JOIN users u ON b.passenger_id = u.id
        WHERE r.driver_id = ?
    `;

    if (statusFilter) {
        bookingsQuery += ` AND r.status = ?`;
    }

    bookingsQuery += ` ORDER BY b.created_at DESC`;

    const bookings = await dbAll<{ ride_id: number; [key: string]: unknown }>(bookingsQuery, params);

    const bookingsByRideId: Record<number, typeof bookings> = {};
    for (const booking of bookings) {
        if (!bookingsByRideId[booking.ride_id]) {
            bookingsByRideId[booking.ride_id] = [];
        }
        bookingsByRideId[booking.ride_id].push(booking);
    }

    const ridesWithBookings = rides.map((ride) => ({
        ...ride,
        bookings: bookingsByRideId[ride.id] || []
    }));

    res.status(200).json(ridesWithBookings);
};

export const readRideById = async (_req: Request, res: Response): Promise<void> => {
    const { id: ride_id } = res.locals.validated.params as { id: number };

    const query = `
        SELECT 
            r.id, 
            r.origin, 
            r.destination, 
            r.departure, 
            r.price, 
            r.seats_offered, 
            r.status,
            r.driver_id,
            u.name AS driver_name,
            (SELECT ROUND(AVG(rt.value), 2) FROM ratings rt WHERE rt.driver_id = r.driver_id) AS driver_avg_rating,
            v.make AS vehicle_make, 
            v.model AS vehicle_model, 
            v.plate_number AS vehicle_plate,
            (r.seats_offered - (SELECT IFNULL(SUM(b.seats), 0) FROM bookings b WHERE b.ride_id = r.id AND b.status = 'accepted')) AS free_seats
        FROM rides r
        JOIN users u ON r.driver_id = u.id
        JOIN vehicles v ON r.vehicle_id = v.id
        WHERE r.id = ?
    `;

    const ride = await dbGet(query, [ride_id]);

    if (!ride) {
        throw new AppError(404, 'Ride not found');
    }

    res.status(200).json(ride);
};

export const updateRideStatus = async (req: AuthRequest, res: Response): Promise<void> => {
    const { id: ride_id } = res.locals.validated.params as { id: number };
    const user_id = req.user?.id;
    const isAdmin = req.user?.roles === 'Administrator';
    const { status } = req.body as UpdateRideStatusBody;

    // Admins can only cancel rides (not depart or finish on behalf of drivers)
    if (isAdmin && status !== 'cancelled') {
        throw new AppError(400, 'Administrators can only cancel rides');
    }

    // 1. Fetch current ride status and driver_id
    const getRideQuery = `SELECT id, driver_id, status FROM rides WHERE id = ?`;
    const ride = await dbGet<{ id: number; driver_id: number; status: string }>(getRideQuery, [ride_id]);

    if (!ride) {
        throw new AppError(404, 'Ride not found');
    }

    // Non-admins must own the ride
    if (!isAdmin && ride.driver_id !== user_id) {
        throw new AppError(403, 'Access denied. You can only update your own rides');
    }

    const currentStatus = ride.status;

    // Prevent changing terminal states (dead ends)
    if (currentStatus === 'cancelled' || currentStatus === 'finished') {
        throw new AppError(400, `Ride is already ${currentStatus} and cannot be changed further`);
    }

    // Enforce chronological order for drivers
    if (status === 'finished' && currentStatus !== 'departed') {
        throw new AppError(400, 'Ride must be marked as departed before it can be finished');
    }

    if (status === 'departed' && currentStatus === 'departed') {
        throw new AppError(400, 'Ride has already departed');
    }

    if (status === 'cancelled' && currentStatus === 'departed') {
        throw new AppError(400, 'Cannot cancel a ride that has already departed');
    }

    // 2. Update ride status and write audit log
    const updateQuery = `UPDATE rides SET status = ? WHERE id = ?`;
    await dbRun(updateQuery, [status, ride_id]);

    await logAudit({
        entity_type: 'Ride',
        entity_id: ride_id,
        old_status: currentStatus,
        new_status: status,
        changed_by_id: user_id!
    });

    // 3. If ride is cancelled, cascade cancellation to all pending/accepted bookings and write audit logs
    if (status === 'cancelled') {
        const getActiveBookingsQuery = `
            SELECT id, status FROM bookings 
            WHERE ride_id = ? AND status IN ('pending', 'accepted')
        `;
        const activeBookings = await dbAll<{ id: number; status: string }>(getActiveBookingsQuery, [ride_id]);

        if (activeBookings.length > 0) {
            const cancelBookingsQuery = `
                UPDATE bookings SET status = 'cancelled' 
                WHERE ride_id = ? AND status IN ('pending', 'accepted')
            `;
            await dbRun(cancelBookingsQuery, [ride_id]);

            for (const booking of activeBookings) {
                await logAudit({
                    entity_type: 'Booking',
                    entity_id: booking.id,
                    old_status: booking.status,
                    new_status: 'cancelled',
                    changed_by_id: user_id!
                });
            }
        }
    }

    res.status(200).json({ message: `Ride successfully transitioned to ${status}` });
};