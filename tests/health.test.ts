import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import { resetDb } from './helpers.js';

describe('API Health & Error Handling', () => {
    beforeEach(async () => {
        await resetDb();
    });

    it('GET /api/ping returns running status', async () => {
        const res = await request(app).get('/api/ping');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ message: 'Carpooling API is running' });
    });

    it('returns JSON 404 for unknown /api routes', async () => {
        const res = await request(app).get('/api/does-not-exist');

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: 'API route not found' });
    });

    it('returns JSON 400 for malformed JSON payloads', async () => {
        const res = await request(app)
            .post('/api/auth/login')
            .set('Content-Type', 'application/json')
            .send('{"email": "bad-json"');

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: 'Invalid JSON payload' });
    });
});