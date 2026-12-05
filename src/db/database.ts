import sqlite3 from 'sqlite3';

const DB_PATH = process.env.DB_PATH || 'carpooling.db';

const db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) {
        console.error('Error connecting to the database: ', err.message);
    } else {
        if (process.env.NODE_ENV !== 'test') {
            console.log('Express server connected to the database');
        }
        
        db.run('PRAGMA foreign_keys = ON', (pragmaErr) => {
            if (pragmaErr) {
                console.error('Failed to enable foreign keys: ', pragmaErr.message);
            }
        });
    }
});

export default db;