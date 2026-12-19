import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware.js';
import { dbAll, dbGet, dbRun } from '../db/query.js';
import { ReadBookingsQuery, CreateBookingBody, RespondToBookingBody } from '../schemas/booking.schema.js';
import { AppError } from '../utils/app-error.js';
import { logAudit } from '../utils/audit-log.js';

/*
 * Passenger creates a booking request for an open ride.
 * Checks capacity, departure time and prevents drivers from booking own rides.
 */
export const createBooking = async (req: AuthRequest, res: Response): Promise<void> => {
    const passenger_id = req.user?.id;
    const { ride_id, seats } = req.body as CreateBookingBody;

    // 1. Fetch ride details to verify availability, ownership and departure time
    const getRideQuery = `
        SELECT id, driver_id, seats_offered, status, departure 
        FROM rides 
        WHERE id = ?
    `;
    const ride = await dbGet<{
        id: number;
        driver_id: number;
        seats_offered: number;
        status: string;
        departure: string;
    }>(getRideQuery, [ride_id]);

    if (!ride) {
        throw new AppError(404, 'Ride not found');
    }

    if (ride.driver_id === passenger_id) {
        throw new AppError(400, 'Drivers cannot book seats on their own rides');
    }

    if (ride.status !== 'open') {
        throw new AppError(400, `Cannot book seats on a ride that is ${ride.status}`);
    }

    const departureDate = new Date(ride.departure);
    if (isNaN(departureDate.getTime()) || departureDate <= new Date()) {
        throw new AppError(400, 'Cannot book seats for past or departing rides');
    }

    // 2. Prevent duplicate active/pending bookings from the same passenger
    const checkExistingQuery = `
        SELECT id FROM bookings 
        WHERE ride_id = ? AND passenger_id = ? AND status IN ('pending', 'accepted')
    `;
    const existingBooking = await dbGet<{ id: number }>(checkExistingQuery, [ride_id, passenger_id]);

    if (existingBooking) {
        throw new AppError(400, 'You already have an active or pending booking for this ride');
    }

    // 3. Check seat availability
    const getAcceptedSeatsQuery = `
        SELECT IFNULL(SUM(seats), 0) AS accepted_seats 
        FROM bookings 
        WHERE ride_id = ? AND status = 'accepted'
    `;
    const seatRow = await dbGet<{ accepted_seats: number }>(getAcceptedSeatsQuery, [ride_id]);
    const availableSeats = ride.seats_offered - (seatRow ? seatRow.accepted_seats : 0);

    if (seats > availableSeats) {
        throw new AppError(400, `Not enough free seats available. Only ${availableSeats} seat(s) remaining`);
    }

    // 4. Insert booking with status 'pending' and write audit log
    const insertBookingQuery = `
        INSERT INTO bookings (ride_id, passenger_id, seats, status) 
        VALUES (?, ?, ?, 'pending')
    `;
    const { lastID: bookingId } = await dbRun(insertBookingQuery, [ride_id, passenger_id, seats]);

    await logAudit({
        entity_type: 'Booking',
        entity_id: bookingId,
        old_status: null,
        new_status: 'pending',
        changed_by_id: passenger_id!
    });

    res.status(201).json({
        message: 'Booking request submitted successfully',
        booking_id: bookingId,
        status: 'pending',
        seats,
        ride_id
    });
};

/*
 * Driver responds to a pending booking (accept or reject).
 * When accepting:
 *  - Verifies driver owns the ride
 *  - Checks remaining capacity in real time
 *  - Updates booking status to 'accepted' or 'rejected'
 *  - If ride is now fully occupied, automatically transitions ride status to 'full'
 *  - Records event in audit log
 */
export const respondToBooking = async (req: AuthRequest, res: Response): Promise<void> => {
    const driver_id = req.user?.id;
    const { id: booking_id } = res.locals.validated.params as { id: number };
    const { status } = req.body as RespondToBookingBody;

    // 1. Fetch booking and associated ride information to verify ownership and state
    const getBookingAndRideQuery = `
        SELECT 
            b.id AS booking_id, 
            b.seats AS requested_seats, 
            b.status AS booking_status, 
            b.ride_id,
            b.passenger_id,
            r.driver_id, 
            r.seats_offered, 
            r.status AS ride_status,
            r.departure
        FROM bookings b
        JOIN rides r ON b.ride_id = r.id
        WHERE b.id = ?
    `;

    const row = await dbGet<{
        booking_id: number;
        requested_seats: number;
        booking_status: string;
        ride_id: number;
        passenger_id: number;
        driver_id: number;
        seats_offered: number;
        ride_status: string;
        departure: string;
    }>(getBookingAndRideQuery, [booking_id]);

    if (!row) {
        throw new AppError(404, 'Booking not found');
    }

    if (row.driver_id !== driver_id) {
        throw new AppError(403, 'Access denied. Only the ride driver can respond to bookings');
    }

    if (row.booking_status !== 'pending') {
        throw new AppError(400, `Booking has already been ${row.booking_status} and cannot be modified`);
    }

    if (['departed', 'finished', 'cancelled'].includes(row.ride_status)) {
        throw new AppError(400, `Cannot process bookings for a ${row.ride_status} ride`);
    }

    // 2. Decision logic: rejecting
    if (status === 'rejected') {
        const rejectQuery = `UPDATE bookings SET status = 'rejected' WHERE id = ? AND status = 'pending'`;
        const { changes } = await dbRun(rejectQuery, [booking_id]);

        if (changes === 0) {
            throw new AppError(400, 'Booking has already been processed and cannot be rejected');
        }

        await logAudit({
            entity_type: 'Booking',
            entity_id: booking_id,
            old_status: 'pending',
            new_status: 'rejected',
            changed_by_id: driver_id!
        });

        res.status(200).json({ message: 'Booking rejected successfully' });
        return;
    }

    // 3. Decision logic: accepting (atomic capacity check inside UPDATE to prevent overbooking race conditions)
    const acceptQuery = `
        UPDATE bookings
        SET status = 'accepted'
        WHERE id = ?
          AND status = 'pending'
          AND (
              SELECT r.seats_offered - IFNULL(
                  (SELECT SUM(b2.seats) FROM bookings b2 WHERE b2.ride_id = r.id AND b2.status = 'accepted'),
                  0
              )
              FROM rides r
              WHERE r.id = bookings.ride_id
                AND r.status = 'open'
          ) >= bookings.seats
    `;

    const { changes: acceptChanges } = await dbRun(acceptQuery, [booking_id]);

    if (acceptChanges === 0) {
        throw new AppError(
            400,
            'Cannot accept booking: insufficient seats available or booking was already processed'
        );
    }

    await logAudit({
        entity_type: 'Booking',
        entity_id: booking_id,
        old_status: 'pending',
        new_status: 'accepted',
        changed_by_id: driver_id!
    });

    // 4. Automated state transition (atomic check against live accepted seats in SQLite)
    const updateRideQuery = `
        UPDATE rides
        SET status = 'full'
        WHERE id = ?
          AND status = 'open'
          AND (
              SELECT IFNULL(SUM(seats), 0)
              FROM bookings
              WHERE ride_id = rides.id AND status = 'accepted'
          ) >= seats_offered
    `;

    const { changes: rideChanges } = await dbRun(updateRideQuery, [row.ride_id]);

    if (rideChanges > 0) {
        await logAudit({
            entity_type: 'Ride',
            entity_id: row.ride_id,
            old_status: 'open',
            new_status: 'full',
            changed_by_id: driver_id!
        });

        res.status(200).json({
            message: 'Booking accepted successfully. Ride is now full',
            ride_status: 'full'
        });
        return;
    }

    res.status(200).json({
        message: 'Booking accepted successfully',
        ride_status: row.ride_status
    });
};

/*
 * Passenger cancels their own booking before ride departure.
 * If an accepted booking is cancelled and the ride was full, frees up capacity
 * and transitions the ride back from 'full' to 'open'.
 */
export const cancelBooking = async (req: AuthRequest, res: Response): Promise<void> => {
    const passenger_id = req.user?.id;
    const { id: booking_id } = res.locals.validated.params as { id: number };

    // 1. Fetch booking and ride details to verify ownership and cancellation rules
    const getBookingQuery = `
        SELECT 
            b.id AS booking_id, 
            b.seats, 
            b.status AS booking_status, 
            b.ride_id, 
            b.passenger_id,
            r.departure, 
            r.status AS ride_status
        FROM bookings b
        JOIN rides r ON b.ride_id = r.id
        WHERE b.id = ? AND b.passenger_id = ?
    `;

    const row = await dbGet<{
        booking_id: number;
        seats: number;
        booking_status: string;
        ride_id: number;
        passenger_id: number;
        departure: string;
        ride_status: string;
    }>(getBookingQuery, [booking_id, passenger_id]);

    if (!row) {
        throw new AppError(404, 'Booking not found or you do not have permission to cancel it');
    }

    if (row.booking_status === 'cancelled' || row.booking_status === 'rejected') {
        throw new AppError(400, `Booking is already ${row.booking_status}`);
    }

    // Must cancel before ride departure
    const departureDate = new Date(row.departure);
    if (isNaN(departureDate.getTime()) || departureDate <= new Date()) {
        throw new AppError(400, 'Cannot cancel a booking after departure time has passed');
    }

    if (['departed', 'finished', 'cancelled'].includes(row.ride_status)) {
        throw new AppError(400, `Cannot cancel booking because ride is ${row.ride_status}`);
    }

    // 2. Cancel booking and write audit log
    const oldBookingStatus = row.booking_status;
    const cancelQuery = `UPDATE bookings SET status = 'cancelled' WHERE id = ?`;
    await dbRun(cancelQuery, [booking_id]);

    await logAudit({
        entity_type: 'Booking',
        entity_id: booking_id,
        old_status: oldBookingStatus,
        new_status: 'cancelled',
        changed_by_id: passenger_id!
    });

    // 3. If the booking was accepted and the ride was full, transition ride back to 'open'
    if (oldBookingStatus === 'accepted' && row.ride_status === 'full') {
        const reopenRideQuery = `UPDATE rides SET status = 'open' WHERE id = ?`;
        await dbRun(reopenRideQuery, [row.ride_id]);

        await logAudit({
            entity_type: 'Ride',
            entity_id: row.ride_id,
            old_status: 'full',
            new_status: 'open',
            changed_by_id: passenger_id!
        });

        res.status(200).json({
            message: 'Booking cancelled successfully. Ride status changed to open',
            ride_status: 'open'
        });
        return;
    }

    res.status(200).json({ message: 'Booking cancelled successfully' });
};

// Passenger views all their own bookings with ride and driver details (optional ?status= filter)
export const readAllBookings = async (req: AuthRequest, res: Response): Promise<void> => {
    const passenger_id = req.user?.id;
    const { status: statusFilter } = res.locals.validated.query as ReadBookingsQuery;

    let query = `
        SELECT 
            b.id, 
            b.seats, 
            b.status, 
            b.created_at, 
            b.ride_id,
            r.origin, 
            r.destination, 
            r.departure, 
            r.price, 
            r.status AS ride_status,
            u.name AS driver_name, 
            u.email AS driver_email,
            v.make AS vehicle_make, 
            v.model AS vehicle_model, 
            v.plate_number AS vehicle_plate
        FROM bookings b
        JOIN rides r ON b.ride_id = r.id
        JOIN users u ON r.driver_id = u.id
        JOIN vehicles v ON r.vehicle_id = v.id
        WHERE b.passenger_id = ?
    `;

    const params: (string | number)[] = [passenger_id!];

    if (statusFilter) {
        query += ` AND b.status = ?`;
        params.push(statusFilter);
    }

    query += ` ORDER BY b.created_at DESC`;

    const bookings = await dbAll(query, params);

    res.status(200).json(bookings);
};

// Driver views bookings for a specific ride they own
export const getRideBookings = async (req: AuthRequest, res: Response): Promise<void> => {
    const driver_id = req.user?.id;
    const { id: ride_id } = res.locals.validated.params as { id: number };

    // 1. Verify driver owns the ride
    const verifyRideQuery = `SELECT id FROM rides WHERE id = ? AND driver_id = ?`;
    const ride = await dbGet<{ id: number }>(verifyRideQuery, [ride_id, driver_id]);

    if (!ride) {
        throw new AppError(404, 'Ride not found or access denied');
    }

    // 2. Fetch bookings for this ride
    const query = `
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
        JOIN users u ON b.passenger_id = u.id
        WHERE b.ride_id = ?
        ORDER BY b.created_at DESC
    `;

    const bookings = await dbAll(query, [ride_id]);

    res.status(200).json(bookings);
};