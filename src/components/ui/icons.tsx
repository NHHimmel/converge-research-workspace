import type { SVGProps } from "react";

export interface IconProps {
  className?: string;
}

function IconSvg({
  className = "h-4 w-4 shrink-0",
  children,
  ...props
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function PlusIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="M12 5v14M5 12h14" />
    </IconSvg>
  );
}

export function ChevronRightIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="m9 18 6-6-6-6" />
    </IconSvg>
  );
}

export function ChevronLeftIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="m15 18-6-6 6-6" />
    </IconSvg>
  );
}

export function ExternalLinkIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </IconSvg>
  );
}

export function SearchIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </IconSvg>
  );
}

export function BookOpenIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </IconSvg>
  );
}

export function MessageSquareIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </IconSvg>
  );
}

export function UsersIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </IconSvg>
  );
}

export function FolderIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    </IconSvg>
  );
}

export function BookmarkIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
    </IconSvg>
  );
}

export function RotateCcwIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </IconSvg>
  );
}

export function PencilIcon({ className }: IconProps) {
  return (
    <IconSvg className={className}>
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      <path d="m15 5 4 4" />
    </IconSvg>
  );
}

export function SpinnerIcon({ className = "h-4 w-4 shrink-0" }: IconProps) {
  return (
    <svg
      className={`${className} animate-spin`}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4Z"
      />
    </svg>
  );
}
