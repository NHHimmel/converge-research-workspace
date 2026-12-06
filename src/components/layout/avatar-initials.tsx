export type AvatarSize = "sm" | "md";

export interface AvatarInitialsProps {
  displayName: string;
  avatarUrl?: string | null;
  size?: AvatarSize;
  alt?: string;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
};

const SIZE_PX: Record<AvatarSize, number> = {
  sm: 32,
  md: 40,
};

const TINT_CLASSES = [
  "bg-surface-subtle text-ink border-border-strong",
  "bg-crimson-tint text-crimson-ink border-crimson-border",
  "bg-emerald-100 text-emerald-900 border-emerald-200",
  "bg-amber-100 text-amber-900 border-amber-200",
  "bg-orange-100 text-orange-900 border-orange-200",
] as const;

export function getInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);

  const first = parts[0];
  if (!first) {
    return "?";
  }

  if (parts.length === 1) {
    return first.slice(0, 2).toUpperCase();
  }

  const last = parts[parts.length - 1];
  const firstChar = first.charAt(0);
  const lastChar = last ? last.charAt(0) : "";
  return `${firstChar}${lastChar}`.toUpperCase();
}

export function getValidatedHttpsAvatarUrl(
  rawUrl: string | null | undefined,
): string | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || parsed.hostname.length === 0) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function pickTintClass(displayName: string): string {
  const normalized = displayName.trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return TINT_CLASSES[hash % TINT_CLASSES.length] ?? TINT_CLASSES[0];
}

export function AvatarInitials({
  displayName,
  avatarUrl,
  size = "sm",
  alt,
  className,
}: AvatarInitialsProps) {
  const safeUrl = getValidatedHttpsAvatarUrl(avatarUrl);
  const px = SIZE_PX[size];
  const boxClass = SIZE_CLASSES[size];

  if (safeUrl) {
    return (
      <span
        className={[
          "relative inline-flex shrink-0 overflow-hidden rounded-full border border-border bg-surface-subtle",
          boxClass,
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={safeUrl}
          alt={alt ?? displayName}
          width={px}
          height={px}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  const initials = getInitials(displayName);
  const tintClass = pickTintClass(displayName);

  return (
    <span
      role="img"
      aria-label={alt ?? displayName}
      className={[
        "inline-flex shrink-0 items-center justify-center rounded-full border font-semibold select-none",
        boxClass,
        tintClass,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span aria-hidden="true">{initials}</span>
    </span>
  );
}
