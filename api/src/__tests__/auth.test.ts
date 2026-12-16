import request from 'supertest';
import app from '../app';
import { prisma } from '../lib/prisma';
import { REFRESH_COOKIE_NAME } from '../services/token.service';

describe('Auth Endpoints Integration Tests', () => {
  const testEmail = `auth_test_${Date.now()}@example.com`;
  const testPassword = 'Password123!';
  const testName = 'Test User';
  let accessToken = '';
  let refreshCookie = '';

  afterAll(async () => {
    // Cleanup created user
    await prisma.user.deleteMany({
      where: { email: { contains: 'auth_test_' } },
    });
    await prisma.$disconnect();
  });

  describe('POST /auth/register', () => {
    it('should register a new user and set HTTP-only refresh cookie', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({
          email: testEmail,
          password: testPassword,
          name: testName,
        });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('accessToken');
      expect(res.body.user).toMatchObject({
        email: testEmail,
        name: testName,
      });
      expect(res.body.user).not.toHaveProperty('password');

      // Check for HTTP-only cookie
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      const firstCookie = cookies ? cookies[0] : '';
      expect(firstCookie).toContain(REFRESH_COOKIE_NAME);
      expect(firstCookie).toContain('HttpOnly');
    });

    it('should return 409 when registering with duplicate email', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({
          email: testEmail,
          password: testPassword,
          name: testName,
        });

      expect(res.status).toBe(409);
      expect(res.body.error).toContain('already exists');
    });

    it('should return 400 when validation fails', async () => {
      const res = await request(app)
        .post('/auth/register')
        .send({
          email: 'invalid-email',
          password: '123', // too short
          name: '',
        });

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('details');
    });
  });

  describe('POST /auth/login', () => {
    it('should login successfully with correct credentials', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({
          email: testEmail,
          password: testPassword,
        });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('accessToken');
      expect(res.body.user.email).toBe(testEmail);

      accessToken = res.body.accessToken;
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      refreshCookie = (cookies && cookies[0]) || '';
    });

    it('should return 401 with wrong password', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({
          email: testEmail,
          password: 'WrongPassword',
        });

      expect(res.status).toBe(401);
      expect(res.body.error).toContain('Invalid email or password');
    });

    it('should return 401 with non-existent email', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: testPassword,
        });

      expect(res.status).toBe(401);
    });
  });

  describe('GET /auth/me', () => {
    it('should return user profile when authenticated with Bearer token', async () => {
      const res = await request(app)
        .get('/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe(testEmail);
      expect(res.body.user.name).toBe(testName);
      expect(res.body.user).not.toHaveProperty('password');
    });

    it('should return 401 without Bearer token', async () => {
      const res = await request(app).get('/auth/me');
      expect(res.status).toBe(401);
    });

    it('should return 401 with invalid Bearer token', async () => {
      const res = await request(app)
        .get('/auth/me')
        .set('Authorization', 'Bearer invalid-token');

      expect(res.status).toBe(401);
    });
  });

  describe('POST /auth/refresh', () => {
    it('should return a new access token when given valid refresh cookie', async () => {
      const res = await request(app)
        .post('/auth/refresh')
        .set('Cookie', [refreshCookie]);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('accessToken');
    });

    it('should answer 204 (signed out, not an error) when no refresh cookie is present', async () => {
      const res = await request(app).post('/auth/refresh');
      expect(res.status).toBe(204);
    });

    it('should return 401 for an unknown refresh cookie', async () => {
      const res = await request(app).post('/auth/refresh').set('Cookie', 'refreshToken=not-a-real-token');
      expect(res.status).toBe(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('should clear the refresh token cookie', async () => {
      const res = await request(app).post('/auth/logout');
      expect(res.status).toBe(200);

      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      // Cleared cookies typically have expires in past or empty value
      const firstCookie = cookies ? cookies[0] : '';
      expect(firstCookie).toContain(`${REFRESH_COOKIE_NAME}=;`);
    });
  });
});
