/**
 * What the console says about itself at sign-in and every token refresh, so
 * the account's list of signed-in devices can say "FinMatrix Admin on the
 * web". The browser itself ("Chrome on Windows") is read from the User-Agent
 * by the server. A server from before the list drops the field.
 */
export const ADMIN_WEB_DEVICE = { client: 'admin-web', platform: 'web' } as const;
