"use client";

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import {
  buttonClasses,
  type ButtonSize,
  type ButtonVariant,
} from "@/components/ui/button";
import { SpinnerIcon } from "@/components/ui/icons";

export interface SubmitButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  pendingLabel?: string;
  isPending?: boolean;
}

export function SubmitButton({
  variant = "primary",
  size = "md",
  pendingLabel,
  isPending = false,
  disabled,
  className,
  children,
  ...props
}: SubmitButtonProps) {
  const { pending: formPending } = useFormStatus();
  const activePending = isPending || formPending;

  return (
    <button
      type="submit"
      disabled={disabled || activePending}
      aria-busy={activePending ? true : undefined}
      className={buttonClasses({ variant, size, className })}
      {...props}
    >
      <span className="inline-grid place-items-center [&>*]:col-start-1 [&>*]:row-start-1">
        <span
          className={
            activePending ? "invisible" : "inline-flex items-center gap-1.5"
          }
        >
          {children}
        </span>
        <span
          className={
            activePending
              ? "inline-flex items-center gap-2"
              : "invisible inline-flex items-center gap-2"
          }
          aria-hidden={!activePending}
        >
          <SpinnerIcon className="h-3.5 w-3.5 shrink-0" />
          <span>{pendingLabel ?? children}</span>
        </span>
      </span>
    </button>
  );
}
