import { Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware.js';
import { dbAll, dbGet, dbRun } from '../db/query.js';
import { Vehicle } from '../models/vehicle.model.js';
import { CreateVehicleBody, UpdateVehicleBody } from '../schemas/vehicle.schema.js';
import { AppError } from '../utils/app-error.js';
import { logAudit } from '../utils/audit-log.js';

export const createVehicle = async (req: AuthRequest, res: Response): Promise<void> => {
    const { make, model, plate_number, seats } = req.body as CreateVehicleBody;
    const user_id = req.user?.id;

    const query = `INSERT INTO vehicles (make, model, plate_number, seats, user_id) VALUES (?, ?, ?, ?, ?)`;

    let lastID: number;
    try {
        const result = await dbRun(query, [make, model, plate_number, seats, user_id]);
        lastID = result.lastID;
    } catch (err) {
        if (err instanceof Error && err.message.includes('UNIQUE')) {
            throw new AppError(409, 'A vehicle with this plate number is already registered');
        }
        throw err;
    }

    res.status(201).json({ message: 'Vehicle created successfully', id: lastID });
};

export const readVehicles = async (req: AuthRequest, res: Response): Promise<void> => {
    const user_id = req.user?.id;

    const query = `SELECT id, make, model, plate_number, seats, user_id FROM vehicles WHERE user_id = ? AND is_deleted = 0`;
    const rows = await dbAll<Vehicle>(query, [user_id]);

    res.status(200).json(rows);
};

export const updateVehicle = async (req: AuthRequest, res: Response): Promise<void> => {
    const { id: vehicle_id } = res.locals.validated.params as { id: number };
    const user_id = req.user?.id;
    const { make, model, plate_number, seats } = req.body as UpdateVehicleBody;

    // 1. Fetch current vehicle data to check existing seat count
    const getVehicleSeatsQuery = `SELECT seats FROM vehicles WHERE id = ? AND user_id = ? AND is_deleted = 0`;
    const vehicle = await dbGet<{ seats: number }>(getVehicleSeatsQuery, [vehicle_id, user_id]);

    if (!vehicle) {
        throw new AppError(404, 'Vehicle not found or access denied');
    }

    const oldSeats = vehicle.seats;
    const newSeats = seats ?? oldSeats;

    // 2. If seat count changed, validate against active/upcoming rides
    let activeRides: { id: number; status: string; seats_offered: number; booked_seats: number }[] = [];

    if (newSeats !== oldSeats) {
        const futureRidesQuery = `
            SELECT r.id, r.status, r.seats_offered, 
                (SELECT IFNULL(SUM(b.seats), 0) FROM bookings b WHERE b.ride_id = r.id AND b.status = 'accepted') as booked_seats
            FROM rides r
            WHERE r.vehicle_id = ? AND r.status NOT IN ('finished', 'cancelled', 'departed')
        `;

        activeRides = await dbAll<{ id: number; status: string; seats_offered: number; booked_seats: number }>(
            futureRidesQuery,
            [vehicle_id]
        );

        if (newSeats < oldSeats) {
            for (const ride of activeRides) {
                if (newSeats - 1 < ride.booked_seats) {
                    throw new AppError(400, 'Cannot reduce vehicle seats: all current seats are booked');
                }
            }
        }
    }

    // 3. Apply vehicle updates
    const fields: string[] = [];
    const params: (string | number)[] = [];

    if (make !== undefined) {
        fields.push('make = ?');
        params.push(make);
    }

    if (model !== undefined) {
        fields.push('model = ?');
        params.push(model);
    }

    if (plate_number !== undefined) {
        fields.push('plate_number = ?');
        params.push(plate_number);
    }

    if (seats !== undefined) {
        fields.push('seats = ?');
        params.push(newSeats);
    }

    params.push(vehicle_id, user_id!);

    const updateQuery = `UPDATE vehicles SET ${fields.join(', ')} WHERE id = ? AND user_id = ? AND is_deleted = 0`;

    let changes: number;
    try {
        const result = await dbRun(updateQuery, params);
        changes = result.changes;
    } catch (err) {
        if (err instanceof Error && err.message.includes('UNIQUE')) {
            throw new AppError(409, 'A vehicle with this plate number is already registered');
        }
        throw err;
    }

    if (changes === 0) {
        throw new AppError(404, 'Vehicle not found or access denied');
    }

    // 4. Synchronize active rides if seat capacity changed
    if (newSeats !== oldSeats && activeRides.length > 0) {
        const delta = newSeats - oldSeats;
        const updateRideQuery = `UPDATE rides SET seats_offered = ?, status = ? WHERE id = ?`;

        for (const ride of activeRides) {
            let updatedSeatsOffered = ride.seats_offered;
            let updatedStatus = ride.status;

            if (newSeats > oldSeats) {
                updatedSeatsOffered += delta;
                if (ride.status === 'full') {
                    updatedStatus = 'open';
                }
            } else {
                updatedSeatsOffered = newSeats - 1;
                if (ride.booked_seats >= updatedSeatsOffered) {
                    updatedStatus = 'full';
                }
            }

            if (updatedSeatsOffered !== ride.seats_offered || updatedStatus !== ride.status) {
                await dbRun(updateRideQuery, [updatedSeatsOffered, updatedStatus, ride.id]);

                // log
                if (updatedStatus !== ride.status) {
                    await logAudit({
                        entity_type: 'Ride',
                        entity_id: ride.id,
                        old_status: ride.status,
                        new_status: updatedStatus,
                        changed_by_id: user_id!
                    });
                }
            }
        }
    }

    res.status(200).json({ message: 'Vehicle updated successfully' });
};

export const deleteVehicle = async (req: AuthRequest, res: Response): Promise<void> => {
    const { id: vehicle_id } = res.locals.validated.params as { id: number };
    const user_id = req.user?.id;

    // 1. Verify vehicle exists, belongs to driver and is not already deleted
    const getVehicleQuery = `SELECT id FROM vehicles WHERE id = ? AND user_id = ? AND is_deleted = 0`;
    const vehicle = await dbGet<{ id: number }>(getVehicleQuery, [vehicle_id, user_id]);

    if (!vehicle) {
        throw new AppError(404, 'Vehicle not found or access denied');
    }

    // 2. Check if the vehicle is used in any future non-cancelled rides
    const checkQuery = `
        SELECT COUNT(*) as count FROM rides
        WHERE vehicle_id = ? AND datetime(departure) > datetime('now') AND status != 'cancelled'
    `;
    const row = await dbGet<{ count: number }>(checkQuery, [vehicle_id]);

    if (row && row.count > 0) {
        throw new AppError(400, 'Cannot delete a vehicle used in a future ride');
    }

    // 3. Soft-delete the vehicle so historical rides retain vehicle info
    const deleteQuery = `UPDATE vehicles SET is_deleted = 1 WHERE id = ? AND user_id = ? AND is_deleted = 0`;
    const { changes } = await dbRun(deleteQuery, [vehicle_id, user_id]);

    if (changes === 0) {
        throw new AppError(404, 'Vehicle not found or access denied');
    }

    res.status(200).json({ message: 'Vehicle deleted successfully' });
};