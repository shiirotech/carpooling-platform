import db from './database.js';

export interface RunResult {
    lastID: number;
    changes: number;
}

export const dbGet = <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
): Promise<T | undefined> => {
    return new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(row as T | undefined);
        });
    });
};

export const dbAll = <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
): Promise<T[]> => {
    return new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => {
            if (err) {
                reject(err);
                return;
            }
            resolve((rows ?? []) as T[]);
        });
    });
};

export const dbRun = (
    sql: string,
    params: unknown[] = []
): Promise<RunResult> => {
    return new Promise((resolve, reject) => {
        db.run(sql, params, function (err) {
            if (err) {
                reject(err);
                return;
            }
            resolve({
                lastID: this.lastID,
                changes: this.changes
            });
        });
    });
};