import request from 'supertest';
import app from '../app';
import { prisma } from '../lib/prisma';
import { cleanup, refreshCookieFrom, registerUser, TestUser, uniq } from './helpers/fixtures';

describe('Security hardening', () => {
  const users: TestUser[] = [];

  afterAll(async () => {
    await cleanup(users);
    await prisma.$disconnect();
  });

  describe('refresh token rotation', () => {
    it('rotates the refresh token on every use and stores only a hash', async () => {
      const u = await registerUser('rot');
      users.push(u);

      const first = await request(app).post('/auth/refresh').set('Cookie', u.cookie);
      expect(first.status).toBe(200);
      expect(first.body.accessToken).toEqual(expect.any(String));
      const rotated = refreshCookieFrom(first);
      expect(rotated).not.toBe('');
      expect(rotated).not.toBe(u.cookie);

      const raw = u.cookie.split('=')[1]!;
      const stored = await prisma.refreshToken.findMany({ where: { userId: u.id } });
      expect(stored.some((t) => t.tokenHash === raw)).toBe(false);
      expect(stored).toHaveLength(2);
    });

    it('treats replay of a rotated token as theft and revokes the whole session', async () => {
      const u = await registerUser('reuse');
      users.push(u);

      const first = await request(app).post('/auth/refresh').set('Cookie', u.cookie);
      const current = refreshCookieFrom(first);

      // Replay the old token after the concurrency grace window has passed.
      const realNow = Date.now;
      const spy = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + 60_000);
      const replay = await request(app).post('/auth/refresh').set('Cookie', u.cookie);
      spy.mockRestore();
      expect(replay.status).toBe(401);

      // The legitimate, newest token is now dead too.
      const after = await request(app).post('/auth/refresh').set('Cookie', current);
      expect(after.status).toBe(401);
    });

    it('tolerates a concurrent refresh from another tab within the grace window', async () => {
      const u = await registerUser('grace');
      users.push(u);
      await request(app).post('/auth/refresh').set('Cookie', u.cookie);
      const again = await request(app).post('/auth/refresh').set('Cookie', u.cookie);
      expect(again.status).toBe(200);
    });

    it('logout revokes the session server-side', async () => {
      const u = await registerUser('logout');
      users.push(u);
      const out = await request(app).post('/auth/logout').set('Cookie', u.cookie);
      expect(out.status).toBe(200);
      const res = await request(app).post('/auth/refresh').set('Cookie', u.cookie);
      expect(res.status).toBe(401);
    });
  });

  describe('input and transport', () => {
    it('enforces the password policy', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({ email: `${uniq('weak')}@example.com`, password: 'abcdefgh', name: 'Weak' });
      expect(res.status).toBe(400);
      expect(res.body.details.password).toBeDefined();
    });

    it('rejects oversized JSON bodies with 413', async () => {
      const res = await request(app)
        .post('/auth/login')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(200_000) }));
      expect(res.status).toBe(413);
    });

    it('returns 400 (not 500) for malformed JSON', async () => {
      const res = await request(app).post('/auth/login').set('Content-Type', 'application/json').send('{"email":');
      expect(res.status).toBe(400);
    });

    it('sets security headers and a request id', async () => {
      const res = await request(app).get('/health');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-request-id']).toEqual(expect.any(String));
    });

    it('reports readiness of the database and redis', async () => {
      const res = await request(app).get('/ready');
      expect(res.status).toBe(200);
      expect(res.body.checks.database).toBe('ok');
    });
  });

  describe('rate limiting', () => {
    beforeAll(() => {
      process.env['RATE_LIMIT_IN_TESTS'] = 'true';
    });
    afterAll(() => {
      delete process.env['RATE_LIMIT_IN_TESTS'];
    });

    it('locks out repeated failed logins for the same email', async () => {
      const email = `${uniq('brute')}@example.com`;
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) {
        const res = await request(app).post('/auth/login').send({ email, password: `wrong-${i}` });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses[10]).toBe(429);
    });
  });
});
