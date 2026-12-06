import type { HTMLAttributes, ReactNode } from "react";

export type AlertVariant = "info" | "success" | "warning" | "error";

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  info: "border-crimson-border bg-crimson-tint text-crimson-ink",
  success: "border-emerald-200 bg-emerald-50 text-emerald-950",
  warning: "border-amber-300 bg-amber-50 text-amber-950",
  error: "border-red-200 bg-red-50 text-red-950",
};

const ICON_COLOR_CLASSES: Record<AlertVariant, string> = {
  info: "text-crimson",
  success: "text-emerald-700",
  warning: "text-amber-800",
  error: "text-red-700",
};

function AlertIcon({ variant }: { variant: AlertVariant }) {
  const colorClass = `h-4 w-4 shrink-0 mt-0.5 ${ICON_COLOR_CLASSES[variant]}`;

  if (variant === "success") {
    return (
      <svg
        className={colorClass}
        viewBox="0 0 20 20"
        fill="currentColor"
        aria-hidden="true"
      >
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z"
          clipRule="evenodd"
        />
      </svg>
    );
  }

  if (variant === "warning" || variant === "error") {
    return (
      <svg
        className={colorClass}
        viewBox="0 0 20 20"
        fill="currentColor"
        aria-hidden="true"
      >
        <path
          fillRule="evenodd"
          d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 6a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 6Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
          clipRule="evenodd"
        />
      </svg>
    );
  }

  return (
    <svg
      className={colorClass}
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a.75.75 0 0 0 0 1.5h.253a.25.25 0 0 1 .244.304l-.459 2.066A1.75 1.75 0 0 0 10.747 15H11a.75.75 0 0 0 0-1.5h-.253a.25.25 0 0 1-.244-.304l.459-2.066A1.75 1.75 0 0 0 9.253 9H9Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

export function Alert({
  variant = "info",
  title,
  role,
  className,
  children,
  ...props
}: AlertProps) {
  const resolvedRole =
    role ?? (variant === "error" || variant === "warning" ? "alert" : "status");

  const classes = [
    "flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-sm leading-5",
    VARIANT_CLASSES[variant],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div role={resolvedRole} className={classes} {...props}>
      <AlertIcon variant={variant} />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold leading-5">{title}</p> : null}
        <div className={title ? "mt-0.5 text-sm leading-5" : undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}
