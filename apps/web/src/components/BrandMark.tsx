export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="#08132A" />
      <path
        d="M32 20c-4.2-2.6-9.2-3.4-15-3v28c5.8-.4 10.8.4 15 3 4.2-2.6 9.2-3.4 15-3V17c-5.8-.4-10.8.4-15 3z"
        fill="none"
        stroke="#D9B25F"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path d="M32 20v28" stroke="#D9B25F" strokeWidth="2.4" />
      <path
        d="M22 26.5c2.6-.2 4.8.2 6.6 1.1M22 32c2.6-.2 4.8.2 6.6 1.1M41.5 26.5c-2.6-.2-4.8.2-6.6 1.1M41.5 32c-2.6-.2-4.8.2-6.6 1.1"
        stroke="#D9B25F"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.7"
      />
    </svg>
  )
}
