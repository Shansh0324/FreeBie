import { Platform } from 'react-native';
import Constants from 'expo-constants';

const API_PATH = '/api/v1/freebie';
const API_PORT = 5000;

/**
 * Resolves the host machine IP when running Expo Go / dev client.
 * Physical devices cannot use localhost — they need the computer's LAN IP.
 */
function getDevMachineHost(): string {
  const debuggerHost =
    Constants.expoGoConfig?.debuggerHost ??
    Constants.expoConfig?.hostUri ??
    (Constants as { manifest2?: { extra?: { expoClient?: { hostUri?: string } } } })
      .manifest2?.extra?.expoClient?.hostUri;

  if (debuggerHost) {
    const host = debuggerHost.split(':')[0]?.trim();
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return host;
    }
  }

  // Android emulator maps 10.0.2.2 to the host machine's localhost
  if (Platform.OS === 'android') {
    return '10.0.2.2';
  }

  // iOS simulator shares the host network stack
  return 'localhost';
}

/**
 * Base URL for all API requests.
 * Priority: EXPO_PUBLIC_API_BASE_URL → auto-detected dev host → localhost fallback.
 */
export function getApiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  if (fromEnv) {
    return fromEnv.replace(/\/$/, '');
  }

  const host = getDevMachineHost();
  return `http://${host}:${API_PORT}${API_PATH}`;
}

export const API_BASE_URL = getApiBaseUrl();

/**
 * Base URL of the Python measurement/avatar service (aiMeasurementSystem).
 * Priority: EXPO_PUBLIC_MEASUREMENT_API_URL → auto-detected dev host on port 8001.
 */
export function getMeasurementApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_MEASUREMENT_API_URL?.trim();
  if (fromEnv) {
    return fromEnv.replace(/\/$/, '');
  }
  return `http://${getDevMachineHost()}:8001/api/v1`;
}

export const MEASUREMENT_API_URL = getMeasurementApiUrl();

/** Support contact shown on the Help screen; the contact option is hidden when unset */
export const SUPPORT_EMAIL = process.env.EXPO_PUBLIC_SUPPORT_EMAIL?.trim() || '';
