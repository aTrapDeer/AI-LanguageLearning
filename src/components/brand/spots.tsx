/** Small drawings for rows: a stack of review cards, and a dumbbell for word practice. */
export function CardsSpot({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 68 60" aria-hidden>
      <rect x="14" y="3" width="40" height="29" rx="6" fill="#beb0ff" />
      <rect x="8" y="11" width="52" height="30" rx="7" fill="#8f7ede" />
      <rect x="3" y="20" width="62" height="36" rx="8" fill="#5f50ad" />
      <path stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" d="m25 38 6 6 12-13" />
    </svg>
  );
}

export function DumbbellSpot({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 68 60" strokeLinecap="round" strokeWidth="3" aria-hidden>
      <g transform="rotate(-24 34 30)">
        <rect x="3" y="25" width="62" height="10" rx="3" fill="#5f50ad" />
        <rect x="7" y="17" width="10" height="26" rx="4" fill="#d7541e" />
        <rect x="51" y="17" width="10" height="26" rx="4" fill="#d7541e" />
        <rect x="14" y="11" width="11" height="38" rx="4" fill="#ff8b24" />
        <rect x="43" y="11" width="11" height="38" rx="4" fill="#ff8b24" />
        <path d="M19 17v5m29-5v5" stroke="#fff4d8" />
      </g>
    </svg>
  );
}
