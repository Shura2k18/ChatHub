export const CHAT_ROLES = ['OWNER', 'ADMIN', 'MEMBER'] as const;

export type ChatRole = (typeof CHAT_ROLES)[number];
