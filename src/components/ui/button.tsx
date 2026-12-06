import type { ComponentPropsWithRef } from "react";
import { SpinnerIcon } from "@/components/ui/icons";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "border border-crimson bg-crimson text-white shadow-2xs hover:border-crimson-hover hover:bg-crimson-hover active:bg-crimson-active",
  secondary:
    "border border-border-strong bg-surface text-ink shadow-2xs hover:border-muted/60 hover:bg-canvas active:bg-surface-subtle",
  ghost:
    "border border-transparent bg-transparent text-ink-secondary hover:bg-surface-subtle hover:text-ink active:bg-border/70",
  danger:
    "border border-red-700 bg-red-700 text-white shadow-2xs hover:border-red-800 hover:bg-red-800 active:bg-red-900",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs font-medium gap-1.5",
  md: "h-9 px-4 text-sm font-medium gap-2",
};

const BASE_CLASSES =
  "inline-flex items-center justify-center rounded-md whitespace-nowrap transition-all duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crimson disabled:pointer-events-none disabled:opacity-50 cursor-pointer";

export function buttonClasses({
  variant = "primary",
  size = "md",
  className,
}: ButtonStyleOptions = {}): string {
  const parts = [BASE_CLASSES, VARIANT_CLASSES[variant], SIZE_CLASSES[size]];
  if (className) {
    parts.push(className);
  }
  return parts.join(" ");
}

export interface ButtonProps extends ComponentPropsWithRef<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  loadingLabel?: string;
}

export function Button({
  ref,
  variant = "primary",
  size = "md",
  type = "button",
  isLoading = false,
  loadingLabel,
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading ? true : undefined}
      className={buttonClasses({ variant, size, className })}
      {...props}
    >
      {isLoading ? (
        <>
          <SpinnerIcon className="h-3.5 w-3.5 shrink-0" />
          <span>{loadingLabel ?? children}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
