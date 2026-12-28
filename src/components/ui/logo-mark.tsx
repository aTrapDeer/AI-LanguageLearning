/**
 * The Flucent mark: two speech bubbles, one replying to the other, that together make an F.
 * `surface` picks the colours that read on that background.
 */
export function LogoMark({ surface = "light", className }: { surface?: "light" | "dark"; className?: string }) {
  return (
    <svg viewBox="41 43 173 176" aria-hidden className={className}>
      <path
        className={surface === "light" ? "fill-ink-500" : "fill-paper"}
        d="M91 44H182A31 31 0 0 1 182 106H94C82 106 73 111 65 117Q55 124 44 126Q41 126.5 43 123.5C54 110 60 99 60 86V75A31 31 0 0 1 91 44Z"
      />
      <path
        className={surface === "light" ? "fill-ember-500" : "fill-ember-400"}
        d="M91 126H150A31 31 0 0 1 150 188H117C105 188 102 190 94 198C84 208 62 217 45 218Q42 218 44 215C54 203 60 192 60 175V157A31 31 0 0 1 91 126Z"
      />
    </svg>
  );
}
