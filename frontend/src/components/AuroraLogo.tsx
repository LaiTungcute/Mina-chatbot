interface AuroraLogoProps {
  size?: number;
  className?: string;
}

export function AuroraLogo({ size = 28, className = '' }: AuroraLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="aurora-grad-a" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="50%" stopColor="#818CF8" />
          <stop offset="100%" stopColor="#C084FC" />
        </linearGradient>
        <linearGradient id="aurora-grad-b" x1="8" y1="32" x2="32" y2="8" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2DD4BF" />
          <stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill="url(#aurora-grad-a)" fillOpacity="0.14" />
      <path
        d="M20 6C21.6 13.4 26.6 18.4 34 20C26.6 21.6 21.6 26.6 20 34C18.4 26.6 13.4 21.6 6 20C13.4 18.4 18.4 13.4 20 6Z"
        fill="url(#aurora-grad-a)"
      />
      <circle cx="29.5" cy="10.5" r="2.2" fill="url(#aurora-grad-b)" />
    </svg>
  );
}
