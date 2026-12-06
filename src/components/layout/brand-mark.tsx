import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";

export type BrandSize = "sm" | "md";

export interface BrandLogoSlotProps {
  size?: BrandSize;
  logo?: ReactNode;
  decorative?: boolean;
  label?: string;
  className?: string;
}

const SLOT_SIZE_CLASSES: Record<BrandSize, string> = {
  sm: "h-7 w-7",
  md: "h-9 w-9",
};

const PIXEL_SIZES: Record<BrandSize, number> = {
  sm: 28,
  md: 36,
};

function ConvergeMarkSvg({
  size,
  decorative,
  label,
}: {
  size: BrandSize;
  decorative: boolean;
  label: string;
}) {
  const px = PIXEL_SIZES[size];

  return (
    <svg
      className="h-full w-full"
      width={px}
      height={px}
      viewBox="0 0 64 64"
      fill="none"
      focusable="false"
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label })}
    >
      <g opacity="0.5">
        <line
          x1="24"
          y1="4"
          x2="59"
          y2="32"
          stroke="#77736F"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1="24"
          y1="60"
          x2="59"
          y2="32"
          stroke="#77736F"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1="3"
          y1="9.6"
          x2="59"
          y2="32"
          stroke="#77736F"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1="3"
          y1="54.4"
          x2="59"
          y2="32"
          stroke="#77736F"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1="3"
          y1="20.8"
          x2="59"
          y2="32"
          stroke="#77736F"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <line
          x1="3"
          y1="43.2"
          x2="59"
          y2="32"
          stroke="#77736F"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </g>
      <g>
        <polygon
          points="13,22.8 19,24 19,40 13,41.2"
          fill="#A52A35"
          fillOpacity="0.35"
        />
        <polygon
          points="23,17.6 31,20.8 31,43.2 23,46.4"
          fill="#A52A35"
          fillOpacity="0.65"
        />
        <polygon points="35,12.8 45,20.8 45,43.2 35,51.2" fill="#A52A35" />
      </g>
    </svg>
  );
}

export function BrandLogoSlot({
  size = "sm",
  logo,
  decorative = false,
  label = BRAND.name,
  className,
}: BrandLogoSlotProps) {
  return (
    <span
      className={[
        "inline-flex shrink-0 items-center justify-center",
        SLOT_SIZE_CLASSES[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      aria-hidden={decorative ? true : undefined}
    >
      {logo ?? (
        <ConvergeMarkSvg size={size} decorative={decorative} label={label} />
      )}
    </span>
  );
}

export interface BrandMarkProps {
  size?: BrandSize;
  showTagline?: boolean;
  logo?: ReactNode;
  className?: string;
}

export function BrandMark({
  size = "sm",
  showTagline = false,
  logo,
  className,
}: BrandMarkProps) {
  const titleSizeClass =
    size === "md" ? "text-xl leading-none" : "text-[17px] leading-none";

  return (
    <span
      className={["inline-flex items-center gap-2", className]
        .filter(Boolean)
        .join(" ")}
    >
      <BrandLogoSlot size={size} logo={logo} decorative />
      <span className="flex min-w-0 flex-col">
        <span
          className={`font-serif font-semibold tracking-tight text-ink ${titleSizeClass}`}
        >
          {BRAND.name}
        </span>
        {showTagline ? (
          <span className="mt-0.5 truncate text-[11px] font-normal text-muted">
            {BRAND.shortTagline}
          </span>
        ) : null}
      </span>
    </span>
  );
}
