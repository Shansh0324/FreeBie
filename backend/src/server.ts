import app from './app';
import config from './config/app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { Server } from 'http';
import { startAnalysisWorker } from './workers/analysis.worker';

const SHUTDOWN_TIMEOUT_MS = 10000;

let server: Server | undefined;
let isShuttingDown = false;

/**
 * Stops accepting connections, lets in-flight requests finish, closes the database,
 * then exits. Forces exit if that takes too long.
 */
const shutdown = (reason: string, exitCode: number) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[System] ${reason}. Shutting down gracefully...`);

  const forceExit = setTimeout(() => {
    console.error('[System] Shutdown timed out, forcing exit.');
    process.exit(exitCode || 1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  const closeDatabase = () =>
    disconnectDatabase()
      .catch((err) => console.error('[System] Error closing database:', err))
      .finally(() => process.exit(exitCode));

  if (server) {
    server.close(() => void closeDatabase());
  } else {
    void closeDatabase();
  }
};

// Handle synchronous Uncaught Exceptions
process.on('uncaughtException', (err: Error) => {
  console.error('[FATAL] UNCAUGHT EXCEPTION!', err.name, err.message, err.stack);
  shutdown('Uncaught exception', 1);
});

// Handle asynchronous Unhandled Rejections
process.on('unhandledRejection', (err: any) => {
  console.error('[FATAL] UNHANDLED REJECTION!', err?.name, err?.message, err?.stack);
  shutdown('Unhandled rejection', 1);
});

// Handle termination signals for Graceful Shutdown
process.on('SIGTERM', () => shutdown('SIGTERM received', 0));
process.on('SIGINT', () => shutdown('SIGINT received', 0));

const startServer = async (): Promise<void> => {
  // 1. Establish Mongoose Database Connection
  await connectDatabase();

  // Start background workers
  startAnalysisWorker();

  // 2. Start HTTP Server Listener
  const PORT = config.port;
  server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server successfully booted in ${config.env} mode on port ${PORT}`);
    console.log(`API available at http://localhost:${PORT}/api/v1/freebie`);
  });
};

startServer().catch((error) => {
  console.error('[FATAL] Server failed to start:', error);
  process.exit(1);
});
