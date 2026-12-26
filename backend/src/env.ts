import { isIP } from 'node:net';

/** A required setting. Missing or empty throws at startup; there are no defaults. */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

export const requirePort = (name: string): number => {
  const port = Number(requireEnv(name));
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`${name} must be a port number`);
  }
  return port;
};

/** The address to listen on: 127.0.0.1 on a developer's machine, 0.0.0.0 inside a container. */
export const requireHost = (name: string): string => {
  const host = requireEnv(name);
  if (host !== 'localhost' && isIP(host) === 0) {
    throw new Error(`${name} must be an IP address or localhost`);
  }
  return host;
};
