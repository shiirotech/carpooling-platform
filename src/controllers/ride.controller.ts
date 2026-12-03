import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware.js';
import db from '../db/database.js';
import {
    CreateRideBody,
    SearchRidesQuery,
    ReadAllRidesQuery,
    ReadDriverRidesQuery,
    UpdateRideStatusBody
} from '../schemas/ride.schema.js';

export const createRide = (req: AuthRequest, res: Response): void => {
    const driver_id = req.user?.id;
    const { vehicle_id, origin, destination, departure, price, seats_offered } = req.body as CreateRideBody;

    // Check vehicle ownership, active status and capacity
    const getVehicleQuery = `SELECT seats FROM vehicles WHERE id = ? AND user_id = ? AND is_deleted = 0`;

    db.get(getVehicleQuery, [vehicle_id, driver_id], (err, vehicle: { seats: number }) => {
        if (err) {
            res.status(500).json({ error: 'Database error while verifying vehicle' });
            return;
        }

        if (!vehicle) {
            res.status(404).json({ error: 'Vehicle not found or you do not have permission to use it' });
            return;
        }

        const maxPassengerSeats = vehicle.seats - 1;

        if (seats_offered > maxPassengerSeats) {
            res.status(400).json({ 
                error: `Vehicle capacity exceeded. This vehicle can offer a maximum of ${maxPassengerSeats} passenger seat(s)` 
            });
            return;
        }

        // Insert the new ride safely
        const insertRideQuery = `
            INSERT INTO rides (driver_id, vehicle_id, origin, destination, departure, price, seats_offered, status) 
            VALUES (?, ?, ?, ?, ?, ?, ?, 'open')
        `;

        db.run(
            insertRideQuery, 
            [driver_id, vehicle_id, origin, destination, departure, price, seats_offered], 
            function (err) {
                if (err) {
                    res.status(500).json({ error: 'Failed to publish the ride' });
                    return;
                }

                const rideId = this.lastID;

                // log
                const auditQuery = `
                    INSERT INTO audit_logs (entity_type, entity_id, old_status, new_status, changed_by_id)
                    VALUES ('Ride', ?, NULL, 'open', ?)
                `;

                db.run(auditQuery, [rideId, driver_id], (auditErr) => {
                    if (auditErr) {
                        res.status(500).json({ error: 'Ride published, but failed to write audit log' });
                        return;
                    }

                    res.status(201).json({ 
                        message: 'Ride published successfully', 
                        ride_id: rideId 
                    });
                });
            }
        );
    });
};

export const searchRides = (_req: Request, res: Response): void => {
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

    db.get(countQuery, filterParams, (countErr, countRow: { total: number }) => {
        if (countErr) {
            res.status(500).json({ error: 'Database error while counting rides' });
            return;
        }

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

        db.all(dataQuery, [...filterParams, limit, offset], (err, rides: any[]) => {
            if (err) {
                res.status(500).json({ error: 'Database error while searching for rides' });
                return;
            }

            res.status(200).json({
                data: rides,
                pagination: {
                    total,
                    page,
                    limit,
                    totalPages
                }
            });
        });
    });
};

// Administrator views all rides regardless of status or departure time (with optional filtering & pagination)
export const readAllRides = (_req: AuthRequest, res: Response): void => {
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

    const countQuery = `SELECT COUNT(*) AS total FROM rides r ${whereClause}`;

    db.get(countQuery, filterParams, (countErr, countRow: { total: number }) => {
        if (countErr) {
            res.status(500).json({ error: 'Database error while counting rides' });
            return;
        }

        const total = countRow ? countRow.total : 0;
        const totalPages = Math.ceil(total / limit);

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

        db.all(dataQuery, [...filterParams, limit, offset], (err, rides: any[]) => {
            if (err) {
                res.status(500).json({ error: 'Database error while retrieving rides' });
                return;
            }

            res.status(200).json({
                data: rides,
                pagination: {
                    total,
                    page,
                    limit,
                    totalPages
                }
            });
        });
    });
};

export const readDriverRides = (req: AuthRequest, res: Response): void => {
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

    db.all(ridesQuery, params, (err, rides: any[]) => {
        if (err) {
            res.status(500).json({ error: 'Database error while retrieving driver rides' });
            return;
        }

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

        db.all(bookingsQuery, params, (bErr, bookings: any[]) => {
            if (bErr) {
                res.status(500).json({ error: 'Database error while retrieving bookings for driver rides' });
                return;
            }

            const bookingsByRideId: Record<number, any[]> = {};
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
        });
    });
};

export const readRideById = (_req: Request, res: Response): void => {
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

    db.get(query, [ride_id], (err, ride) => {
        if (err) {
            res.status(500).json({ error: 'Database error while fetching ride details' });
            return;
        }

        if (!ride) {
            res.status(404).json({ error: 'Ride not found' });
            return;
        }

        res.status(200).json(ride);
    });
};

export const updateRideStatus = (req: AuthRequest, res: Response): void => {
    const { id: ride_id } = res.locals.validated.params as { id: number };
    const user_id = req.user?.id;
    const isAdmin = req.user?.roles === 'Administrator';
    const { status } = req.body as UpdateRideStatusBody;

    // Admins can only cancel rides (not depart or finish on behalf of drivers)
    if (isAdmin && status !== 'cancelled') {
        res.status(400).json({ error: 'Administrators can only cancel rides' });
        return;
    }

    // Fetch current ride status and driver_id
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

        // Non-admins must own the ride
        if (!isAdmin && ride.driver_id !== user_id) {
            res.status(403).json({ error: 'Access denied. You can only update your own rides' });
            return;
        }

        const currentStatus = ride.status;

        // Prevent changing terminal states (dead ends)
        if (currentStatus === 'cancelled' || currentStatus === 'finished') {
            res.status(400).json({ error: `Ride is already ${currentStatus} and cannot be changed further` });
            return;
        }

        // Enforce chronological order for drivers
        if (status === 'finished' && currentStatus !== 'departed') {
            res.status(400).json({ error: 'Ride must be marked as departed before it can be finished' });
            return;
        }

        if (status === 'departed' && currentStatus === 'departed') {
            res.status(400).json({ error: 'Ride has already departed' });
            return;
        }

        if (status === 'cancelled' && currentStatus === 'departed') {
            res.status(400).json({ error: 'Cannot cancel a ride that has already departed' });
            return;
        }

        // update
        const updateQuery = `UPDATE rides SET status = ? WHERE id = ?`;

        db.run(updateQuery, [status, ride_id], function(updateErr) {
            if (updateErr) {
                res.status(500).json({ error: 'Failed to update ride status' });
                return;
            }

            // log
            const insertRideAuditQuery = `
                INSERT INTO audit_logs (entity_type, entity_id, old_status, new_status, changed_by_id)
                VALUES ('Ride', ?, ?, ?, ?)
            `;

            db.run(insertRideAuditQuery, [ride_id, currentStatus, status, user_id], (auditErr) => {
                if (auditErr) {
                    res.status(500).json({ error: 'Ride status updated, but failed to write audit log' });
                    return;
                }

                if (status !== 'cancelled') {
                    res.status(200).json({ message: `Ride successfully transitioned to ${status}` });
                    return;
                }

                // If ride is cancelled, we need to apply cancellation to all pending/accepted bookings and write audit logs
                const getActiveBookingsQuery = `
                    SELECT id, status FROM bookings 
                    WHERE ride_id = ? AND status IN ('pending', 'accepted')
                `;

                db.all(getActiveBookingsQuery, [ride_id], (bErr, activeBookings: { id: number; status: string }[]) => {
                    if (bErr) {
                        res.status(500).json({ error: 'Ride cancelled, but failed to retrieve bookings for cascade cancellation' });
                        return;
                    }

                    if (!activeBookings || activeBookings.length === 0) {
                        res.status(200).json({ message: `Ride successfully transitioned to ${status}` });
                        return;
                    }

                    const cancelBookingsQuery = `
                        UPDATE bookings SET status = 'cancelled' 
                        WHERE ride_id = ? AND status IN ('pending', 'accepted')
                    `;

                    db.run(cancelBookingsQuery, [ride_id], function(cErr) {
                        if (cErr) {
                            res.status(500).json({ error: 'Ride cancelled, but failed to cancel associated bookings' });
                            return;
                        }

                        // log
                        const insertBookingAuditQuery = `
                            INSERT INTO audit_logs (entity_type, entity_id, old_status, new_status, changed_by_id)
                            VALUES ('Booking', ?, ?, 'cancelled', ?)
                        `;

                        let pending = activeBookings.length;
                        let failed = false;

                        for (const b of activeBookings) {
                            db.run(insertBookingAuditQuery, [b.id, b.status, user_id], (bAuditErr) => {
                                if (bAuditErr) {
                                    failed = true;
                                }
                                if (--pending === 0) {
                                    if (failed) {
                                        res.status(500).json({ error: 'Bookings cancelled, but failed to write some audit logs' });
                                    } else {
                                        res.status(200).json({ message: `Ride successfully transitioned to ${status}` });
                                    }
                                }
                            });
                        }
                    });
                });
            });
        });
    });
};