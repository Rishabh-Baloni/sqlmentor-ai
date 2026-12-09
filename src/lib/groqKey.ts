/**
 * The learner's own Groq key lives ONLY in this tab's sessionStorage: gone when the tab closes, never sent to
 * Convex, never put in prompts. It travels to our server in a request header over HTTPS and is used for that request only.
 */
const K = 'sqlmentor.groqKey';
export const getUserKey = (): string | null => { try { return sessionStorage.getItem(K); } catch { return null; } };
export const setUserKey = (k: string) => { try { sessionStorage.setItem(K, k); } catch { /* private mode */ } };
export const clearUserKey = () => { try { sessionStorage.removeItem(K); } catch { /* */ } };
export const maskKey = (k: string) => `gsk_••••${k.slice(-4)}`;
