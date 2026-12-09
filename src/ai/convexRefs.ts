import { anyApi } from 'convex/server';

/**
 * Untyped function references: `convex codegen` needs a logged-in deployment, so the app does not depend on
 * generated types. Argument/return shapes are enforced by the Convex validators in /convex.
 */
export const api = anyApi;
