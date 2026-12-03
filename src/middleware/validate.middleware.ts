import { Request, Response, NextFunction } from 'express';
import { ZodType } from 'zod';

export interface ValidationSchemas {
    body?: ZodType;
    params?: ZodType;
    query?: ZodType;
}

export interface ValidatedData {
    body?: unknown;
    params?: unknown;
    query?: unknown;
}

export const validate = (schemas: ValidationSchemas) => {
    return (req: Request, res: Response, next: NextFunction): void => {
        const validated: ValidatedData = {};

        if (schemas.params) {
            const result = schemas.params.safeParse(req.params);
            if (!result.success) {
                const details = result.error.issues.map((issue) => ({
                    field: issue.path.join('.'),
                    message: issue.message
                }));
                res.status(400).json({
                    error: details[0]?.message || 'Invalid route parameters',
                    details
                });
                return;
            }
            validated.params = result.data;
        }

        if (schemas.query) {
            const result = schemas.query.safeParse(req.query);
            if (!result.success) {
                const details = result.error.issues.map((issue) => ({
                    field: issue.path.join('.'),
                    message: issue.message
                }));
                res.status(400).json({
                    error: details[0]?.message || 'Invalid query parameters',
                    details
                });
                return;
            }
            validated.query = result.data;
        }

        if (schemas.body) {
            const result = schemas.body.safeParse(req.body ?? {});
            if (!result.success) {
                const details = result.error.issues.map((issue) => ({
                    field: issue.path.join('.'),
                    message: issue.message
                }));
                res.status(400).json({
                    error: details[0]?.message || 'Invalid request body',
                    details
                });
                return;
            }
            req.body = result.data;
            validated.body = result.data;
        }

        res.locals.validated = validated;
        next();
    };
};