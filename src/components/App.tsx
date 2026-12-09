'use client';

import { useState } from 'react';
import Home from './Home';
import Session from './Session';

/** Two states only: home, and a continuous session. There is no navigation to get lost in. */
export default function App() {
  const [session, setSession] = useState<{ id: number; prompt: string } | null>(null);
  if (!session) return <Home onStart={(prompt) => setSession({ id: Date.now(), prompt })} />;
  return <Session key={session.id} initialPrompt={session.prompt} onHome={() => setSession(null)} />;
}
