/**
 * Test environment. Tests run against a dedicated database (never the dev DB):
 * set TEST_DATABASE_URL, or the default local `ptm_test` database is used.
 */
process.env['NODE_ENV'] = 'test';
process.env['DATABASE_URL'] =
  process.env['TEST_DATABASE_URL'] ?? 'postgresql://postgres:postgres@localhost:5432/ptm_test?schema=public';
process.env['REDIS_URL'] = process.env['TEST_REDIS_URL'] ?? process.env['REDIS_URL'] ?? 'redis://localhost:6379';
process.env['JWT_ACCESS_SECRET'] ??= 'test-access-secret-0123456789-0123456789';
process.env['ENCRYPTION_KEY'] ??= 'test-encryption-key-0123456789-0123456789';
process.env['WEB_URL'] ??= 'http://localhost:3000';
process.env['PUBLIC_API_URL'] ??= 'http://localhost:4000';
