import { Anonymous } from '@convex-dev/auth/providers/Anonymous';
import { convexAuth } from '@convex-dev/auth/server';

// Anonymous sessions are real, server-verified identities: data is isolated per user id.
// Clearing browser storage loses the session (documented limitation).
export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({ providers: [Anonymous] });
