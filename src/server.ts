import express, { Express, Request, Response } from 'express';
import path from 'path';
import morgan from 'morgan';
import dotenv from 'dotenv';
import authRoutes from './routes/auth.routes.js';
import vehicleRoutes from './routes/vehicle.routes.js';
import userRoutes from './routes/user.routes.js';
import rideRoutes from './routes/ride.routes.js';
import bookingRoutes from './routes/booking.routes.js';
import ratingRoutes from './routes/rating.routes.js';
import auditLogRoutes from './routes/audit-log.routes.js';
import { errorHandler } from './middleware/error.middleware.js';

dotenv.config();

const app: Express = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json()); // parses incoming JSON payloads
if (process.env.NODE_ENV !== 'test') {
    app.use(morgan('dev')); // logs reqs to the terminal
}

// Serve AngularJS frontend static files
app.use(express.static(path.resolve(__dirname, '..', 'frontend')));

app.get('/api/ping', (_req: Request, res: Response) => {
    res.json({ message: 'Carpooling API is running' });
});

app.use('/api/auth', authRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/users', userRoutes);
app.use('/api/rides', rideRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/ratings', ratingRoutes);
app.use('/api/audit-logs', auditLogRoutes);

// 404 handler for unknown API routes
app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found' });
});

// Centralized error handler
app.use(errorHandler);

if (process.env.NODE_ENV !== 'test') {
    app.listen(PORT, () => {
        console.log(`Server is listening on port ${PORT}`);
    });
}

export default app;