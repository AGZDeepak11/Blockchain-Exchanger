interface ExchangerLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
  src?: string;
}

const SIZE_CLASSES: Record<NonNullable<ExchangerLogoProps['size']>, string> = {
  sm: 'h-7 w-7 rounded-md',
  md: 'h-8 w-8 rounded-md',
  lg: 'h-10 w-10 rounded-lg',
};

export function ExchangerLogo({
  size = 'md',
  showWordmark = true,
  className = '',
  src,
}: ExchangerLogoProps) {
  const logoSrc = src ?? `${import.meta.env.BASE_URL}exchanger-logo.jpg?v=2`;
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <img
        src={logoSrc}
        alt="EXCHANGER logo"
        className={`${SIZE_CLASSES[size]} shrink-0 border border-[#1F2937] bg-[#050814] object-cover object-center`}
      />
      {showWordmark && (
        <span className="text-sm font-bold tracking-wider text-[#F9FAFB]">EXCHANGER</span>
      )}
    </span>
  );
}
