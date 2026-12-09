/** The companion's mark: a geometric aperture. Pulses while the companion is thinking. */
export default function Mark({ size = 28, busy = false, ring = true }: { size?: number; busy?: boolean; ring?: boolean }) {
  const svg = (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden>
      <path d="M14 3.5C8.201 3.5 3.5 8.201 3.5 14c0 2.415.816 4.639 2.188 6.412" stroke="var(--accent)" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M14 24.5c5.799 0 10.5-4.701 10.5-10.5 0-2.415-.816-4.639-2.188-6.412" stroke="var(--warm)" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="14" cy="14" r="3.2" fill="var(--accent)" />
    </svg>
  );
  return ring ? <div className="orb" data-busy={busy} style={{ width: size * 2, height: size * 2 }} aria-hidden>{svg}</div> : <span className="orb !border-0 !bg-transparent" data-busy={busy} style={{ width: size, height: size }} aria-hidden>{svg}</span>;
}
