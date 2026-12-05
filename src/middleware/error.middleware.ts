import { Request, Response, NextFunction } from 'express';

export interface HttpError extends Error {
    status?: number;
    statusCode?: number;
}

// Centralized error handler (malformed JSON, custom HTTP errors, unexpected errors)
export const errorHandler = (
    err: HttpError,
    _req: Request,
    res: Response,
    _next: NextFunction
): void => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        res.status(400).json({ error: 'Invalid JSON payload' });
        return;
    }

    const statusCode = err.statusCode || err.status || 500;
    if (statusCode >= 500 && process.env.NODE_ENV !== 'test') {
        console.error('Unhandled error:', err);
    }

    res.status(statusCode).json({
        error: statusCode >= 500 ? 'Internal server error' : err.message
    });
};