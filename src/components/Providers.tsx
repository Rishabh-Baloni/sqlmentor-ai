'use client';

import { ConvexAuthNextjsProvider } from '@convex-dev/auth/nextjs';
import { ConvexReactClient } from 'convex/react';
import { useMemo, type ReactNode } from 'react';
import { ConvexMemoryProvider, NullMemoryProvider } from './memory';

const url = process.env.NEXT_PUBLIC_CONVEX_URL;

export default function Providers({ children }: { children: ReactNode }) {
  const client = useMemo(() => (url ? new ConvexReactClient(url) : null), []);
  if (!client) return <NullMemoryProvider>{children}</NullMemoryProvider>;
  return (
    <ConvexAuthNextjsProvider client={client}>
      <ConvexMemoryProvider>{children}</ConvexMemoryProvider>
    </ConvexAuthNextjsProvider>
  );
}
