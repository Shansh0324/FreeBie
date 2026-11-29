import mongoose from 'mongoose';
import config from './app';

const MAX_CONNECT_ATTEMPTS = 5;
const RETRY_DELAY_MS = 5000;

/**
 * Connects to MongoDB, retrying a few times on startup. Throws if it still can't connect,
 * so the server never starts accepting requests without a database.
 */
export const connectDatabase = async (): Promise<void> => {
  mongoose.set('strictQuery', true);

  for (let attempt = 1; attempt <= MAX_CONNECT_ATTEMPTS; attempt++) {
    try {
      await mongoose.connect(config.mongoUri, {
        // Index builds are expensive on large collections; build them in development only
        autoIndex: !config.isProduction,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
      });
      console.log('[Database] Connected successfully');
      return;
    } catch (error) {
      console.error(`[Database Error] Connection attempt ${attempt}/${MAX_CONNECT_ATTEMPTS} failed:`, (error as Error).message);
      if (attempt === MAX_CONNECT_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
};

export const disconnectDatabase = async (): Promise<void> => {
  await mongoose.connection.close(false);
};

// The driver reconnects on its own after the initial connection; these only log state changes
mongoose.connection.on('disconnected', () => {
  console.warn('[Database Warning] MongoDB disconnected.');
});

mongoose.connection.on('reconnected', () => {
  console.log('[Database] MongoDB reconnected.');
});

mongoose.connection.on('error', (err) => {
  console.error(`[Database Error] MongoDB connection error: ${err}`);
});

export default connectDatabase;
