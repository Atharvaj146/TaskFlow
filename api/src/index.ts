import http from 'http';
import app from './app';
import { closeSocketServer, initSocketServer } from './socket/io';

const PORT = process.env['PORT'] ?? 4000;

async function bootstrap() {
  const server = http.createServer(app);

  await initSocketServer(server);
  console.log('🔌 Socket.IO initialized with Redis adapter');

  server.listen(PORT, () => {
    console.log(`🚀 API server running on http://localhost:${PORT}`);
    console.log(`📋 Health check: http://localhost:${PORT}/health`);
  });

  const shutdown = async () => {
    await closeSocketServer();
    server.close(() => process.exit(0));
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

bootstrap().catch((err) => {
  console.error('Failed to start API server:', err);
  process.exit(1);
});
