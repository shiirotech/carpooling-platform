import { z } from 'zod';

export const createBookingBodySchema = z.object({
    ride_id: z
        .number({ error: 'Ride ID must be a positive integer' })
        .int('Ride ID must be a positive integer')
        .positive('Ride ID must be a positive integer'),
    seats: z
        .number({ error: 'Seats must be a positive integer' })
        .int('Seats must be a positive integer')
        .positive('Seats must be a positive integer')
});

export const respondToBookingBodySchema = z.object({
    status: z.enum(['accepted', 'rejected'], {
        error: "Decision status must be either 'accepted' or 'rejected'"
    })
});

export type CreateBookingBody = z.infer<typeof createBookingBodySchema>;
export type RespondToBookingBody = z.infer<typeof respondToBookingBodySchema>;