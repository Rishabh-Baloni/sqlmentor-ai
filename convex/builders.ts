import {
  mutationGeneric, queryGeneric,
  type DataModelFromSchemaDefinition, type MutationBuilder, type QueryBuilder,
} from 'convex/server';
import type schema from './schema';

// Typed builders without needing `convex codegen` (which needs a deployment).
export type DataModel = DataModelFromSchemaDefinition<typeof schema>;
export const query = queryGeneric as QueryBuilder<DataModel, 'public'>;
export const mutation = mutationGeneric as MutationBuilder<DataModel, 'public'>;
