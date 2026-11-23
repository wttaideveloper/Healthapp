// Storage key under which AuthProvider persists the signed-in session (token + user).
// Kept in its own tiny module so report history (utils/historyStorage.ts) can read the same key
// without importing the React auth context, and so the two can never drift apart.
export const AUTH_STORAGE_KEY = "auth_state";
