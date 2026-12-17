import sqlite3 from 'sqlite3';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';

dotenv.config();

let cachedPassword: string | undefined;
let cachedHash: string | undefined;

const getDemoPasswordHash = (): string => {
    const DEFAULT_USER_PASSWORD = process.env.DEFAULT_USER_PASSWORD;
    if (!DEFAULT_USER_PASSWORD) {
        throw new Error('FATAL ERROR: DEFAULT_USER_PASSWORD is not defined in the .env file');
    }

    if (cachedPassword !== DEFAULT_USER_PASSWORD || !cachedHash) {
        cachedPassword = DEFAULT_USER_PASSWORD;
        cachedHash = bcrypt.hashSync(DEFAULT_USER_PASSWORD, 10);
    }

    return cachedHash;
};

export const initializeDatabase = (
    targetDb: sqlite3.Database,
    options: { silent?: boolean } = {}
): Promise<void> => {
    const log = (message: string) => {
        if (!options.silent) {
            console.log(message);
        }
    };

    const hash = getDemoPasswordHash();

    return new Promise((resolve, reject) => {
        targetDb.serialize(() => {
            // Enforce foreign key constraints and protect from deleting dependent entries
            targetDb.run('PRAGMA foreign_keys = ON');

            // This is initialization script, delete the tables if exist to ensure db is clean
            targetDb.run(`DROP TABLE IF EXISTS revoked_tokens`);
            targetDb.run(`DROP TABLE IF EXISTS audit_logs`);
            targetDb.run(`DROP TABLE IF EXISTS ratings`);
            targetDb.run(`DROP TABLE IF EXISTS bookings`);
            targetDb.run(`DROP TABLE IF EXISTS rides`);
            targetDb.run(`DROP TABLE IF EXISTS vehicles`);
            targetDb.run(`DROP TABLE IF EXISTS users`);

            // 1. Create user table
            targetDb.run(`CREATE TABLE users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    email TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    roles TEXT NOT NULL,
                    token_version INTEGER NOT NULL DEFAULT 0
                )`
            );

            // 2. Create vehicles table
            targetDb.run(`CREATE TABLE vehicles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    make TEXT NOT NULL,
                    model TEXT NOT NULL,
                    plate_number TEXT NOT NULL,
                    seats INTEGER NOT NULL,
                    user_id INTEGER NOT NULL,
                    is_deleted INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY (user_id) REFERENCES users (id)
                )`
            );

            // Enforce unique plate numbers only among active vehicles
            targetDb.run(`CREATE UNIQUE INDEX idx_vehicles_active_plate ON vehicles (plate_number) WHERE is_deleted = 0`);

            // 3. Create rides table
            targetDb.run(`CREATE TABLE rides (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    origin TEXT NOT NULL,
                    destination TEXT NOT NULL,
                    departure DATETIME NOT NULL,
                    seats_offered INTEGER NOT NULL,
                    price REAL NOT NULL,
                    status TEXT NOT NULL,
                    driver_id INTEGER NOT NULL,
                    vehicle_id INTEGER NOT NULL,
                    FOREIGN KEY (driver_id) REFERENCES users (id),
                    FOREIGN KEY (vehicle_id) REFERENCES vehicles (id)
                )`
            );

            // 4. Create bookings table
            targetDb.run(`CREATE TABLE bookings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    seats INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    ride_id INTEGER NOT NULL,
                    passenger_id INTEGER NOT NULL,
                    FOREIGN KEY (ride_id) REFERENCES rides (id),
                    FOREIGN KEY (passenger_id) REFERENCES users (id)
                )`
            );

            // 5. Create ratings table
            targetDb.run(`CREATE TABLE ratings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    value INTEGER NOT NULL,
                    comment TEXT,
                    ride_id INTEGER NOT NULL,
                    passenger_id INTEGER NOT NULL,
                    driver_id INTEGER NOT NULL,
                    UNIQUE (ride_id, passenger_id),
                    FOREIGN KEY (ride_id) REFERENCES rides (id),
                    FOREIGN KEY (passenger_id) REFERENCES users (id),
                    FOREIGN KEY (driver_id) REFERENCES users (id)
                )`
            );

            // 6. Create audit log table
            targetDb.run(`CREATE TABLE audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    entity_type TEXT NOT NULL,
                    entity_id INTEGER NOT NULL,
                    old_status TEXT,
                    new_status TEXT NOT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    changed_by_id INTEGER NOT NULL,
                    FOREIGN KEY (changed_by_id) REFERENCES users (id)
                )`
            );

            // 7. Create revoked tokens blocklist table (for server-side JWT logout)
            targetDb.run(`CREATE TABLE revoked_tokens (
                    token TEXT PRIMARY KEY,
                    expires_at INTEGER NOT NULL
                )`
            );

            log('Inserting demo users...');

            // 1. Insert users (1 Admin, 3 Drivers, 5 Passengers - user 4 has both roles)
            const users = [
                ['System Admin', 'admin@test.com', hash, 'Administrator'],
                ['Driver One', 'd1@test.com', hash, 'Driver'],
                ['Driver Two', 'd2@test.com', hash, 'Driver'],
                ['Driver/Pass', 'dp@test.com', hash, 'Driver,Passenger'],
                ['Pass One', 'p1@test.com', hash, 'Passenger'],
                ['Pass Two', 'p2@test.com', hash, 'Passenger'],
                ['Pass Three', 'p3@test.com', hash, 'Passenger'],
                ['Pass Four', 'p4@test.com', hash, 'Passenger']
            ];
            const insertUser = targetDb.prepare(`INSERT INTO users (name, email, password_hash, roles) VALUES (?, ?, ?, ?)`);
            users.forEach(u => insertUser.run(u));
            insertUser.finalize();

            log('Inserting demo vehicles...');

            // 2. Insert vehicles (4 vehicles assigned to drivers)
            const vehicles = [
                ['Toyota', 'Corolla', 'WAW1234', 4, 2], // belongs to driver one (id = 2)
                ['Honda', 'Civic', 'LODZ567', 4, 2], // belongs to driver one (id = 2)
                ['Ford', 'Focus', 'POZ890', 3, 3], // belongs to driver two (id = 3)
                ['Skoda', 'Octavia', 'KRK112', 4, 4] // belongs to driver/passenger (id = 4)
            ];
            const insertVehicle = targetDb.prepare(`INSERT INTO vehicles (make, model, plate_number, seats, user_id) VALUES (?, ?, ?, ?, ?)`);
            vehicles.forEach(v => insertVehicle.run(v));
            insertVehicle.finalize();

            log('Inserting demo rides...');

            // Helper to generate ISO 8601 departure timestamps relative to the current date
            const getRelativeDate = (daysOffset: number, hours: number): string => {
                const date = new Date();
                date.setUTCDate(date.getUTCDate() + daysOffset);
                date.setUTCHours(hours, 0, 0, 0);
                return date.toISOString();
            };

            // 3. Insert rides (10 rides of every status)
            const rides = [
                ['Warsaw', 'Lodz', getRelativeDate(2, 8), 3, 50.0, 'open', 2, 1], // driver one, vehicle 1
                ['Lodz', 'Warsaw', getRelativeDate(3, 16), 3, 55.0, 'open', 2, 2], // driver one, vehicle 2
                ['Krakow', 'Warsaw', getRelativeDate(4, 9), 2, 120.0, 'full', 3, 3], // driver two, vehicle 3
                ['Warsaw', 'Gdansk', getRelativeDate(-5, 7), 3, 100.0, 'finished', 4, 4], // driver/pass, vehicle 4
                ['Poznan', 'Lodz', getRelativeDate(7, 10), 3, 60.0, 'cancelled', 2, 2], // driver one, vehicle 2
                ['Wroclaw', 'Warsaw', getRelativeDate(-1, 12), 2, 80.0, 'departed', 3, 3], // driver two, vehicle 3
                ['Lodz', 'Krakow', getRelativeDate(8, 8), 3, 90.0, 'open', 4, 4], // driver/pass, vehicle 4
                ['Warsaw', 'Poznan', getRelativeDate(9, 9), 3, 75.0, 'open', 2, 1], // driver one, vehicle 1
                ['Gdansk', 'Warsaw', getRelativeDate(-30, 14), 2, 110.0, 'finished', 3, 3], // driver two, vehicle 3
                ['Lodz', 'Wroclaw', getRelativeDate(-15, 8), 3, 65.0, 'finished', 4, 4] // driver/pass, vehicle 4
            ];
            const insertRide = targetDb.prepare(`INSERT INTO rides (origin, destination, departure, seats_offered, price, status, driver_id, vehicle_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
            rides.forEach(r => insertRide.run(r));
            insertRide.finalize();

            log('Inserting demo bookings...');

            // 4. Insert bookings
            const bookings = [
                [1, 'pending', 1, 5], // ride 1, pass 1
                [1, 'accepted', 3, 6], // ride 3, pass 2
                [1, 'accepted', 3, 7], // ride 3, pass 3
                [1, 'accepted', 4, 8], // ride 4, pass 4
                [1, 'rejected', 5, 5], // ride 5, pass 1
                [1, 'accepted', 9, 6], // ride 9, pass 2
                [1, 'accepted', 10, 7], // ride 10, pass 3
            ];
            const insertBooking = targetDb.prepare(`INSERT INTO bookings (seats, status, ride_id, passenger_id) VALUES (?, ?, ?, ?)`);
            bookings.forEach(b => insertBooking.run(b));
            insertBooking.finalize();

            log('Inserting demo ratings...');

            // 5. Insert ratings
            const ratings = [
                [5, 'Great driver!', 4, 8, 4], // ride 4, pass 4, driver 3
                [4, 'Good ride', 9, 6, 3], // ride 9, pass 2, driver 2
                [3, 'The ride was okay..', 10, 7, 4] // ride 10, pass 3, driver 3
            ];
            const insertRating = targetDb.prepare(`INSERT INTO ratings (value, comment, ride_id, passenger_id, driver_id) VALUES (?, ?, ?, ?, ?)`);
            ratings.forEach(r => insertRating.run(r));
            insertRating.finalize();

            log('Inserting demo audit logs...');

            // 6. Insert audit logs
            const audits = [
                ['Ride', 1, null, 'open', 2],            // driver 1 published ride 1
                ['Booking', 1, null, 'pending', 5],      // passenger 1 requested booking 1
                ['Ride', 5, 'open', 'cancelled', 2],     // driver 1 cancelled ride 5
                ['Booking', 2, 'pending', 'accepted', 3] // driver 2 accepted booking 2
            ];
            const insertAudit = targetDb.prepare(`INSERT INTO audit_logs (entity_type, entity_id, old_status, new_status, changed_by_id) VALUES (?, ?, ?, ?, ?)`);
            audits.forEach(a => insertAudit.run(a));
            insertAudit.finalize((err) => {
                if (err) {
                    reject(err);
                    return;
                }
                log('Database schema initialized successfully!');
                resolve();
            });
        });
    });
};

// Run directly when invoked via CLI (for example, npm run init-db)
const isDirectRun =
    process.argv[1]?.endsWith('init.ts') || process.argv[1]?.endsWith('init.js');

if (isDirectRun) {
    const dbPath = process.env.DB_PATH || 'carpooling.db';
    const cliDb = new sqlite3.Database(dbPath, (err) => {
        if (err) {
            console.error('Error opening database: ', err.message);
            process.exit(1);
        }
        console.log('Connected to the SQLite database');
    });

    initializeDatabase(cliDb)
        .then(() => {
            cliDb.close();
        })
        .catch((err) => {
            console.error('Failed to initialize database:', err);
            cliDb.close();
            process.exit(1);
        });
}