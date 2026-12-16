export const SOCKET_EVENTS = {
  // Phase 1 events (presence, rooms, messages, typing) will be declared here
  PING: 'system:ping',
  PONG: 'system:pong',
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];
