"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import {
  Button,
  type ButtonSize,
  type ButtonVariant,
} from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";

export type ConfirmActionResult = void | { ok: boolean; error?: string };

export interface ConfirmActionFormProps {
  triggerLabel: string;
  triggerVariant?: ButtonVariant;
  triggerSize?: ButtonSize;
  triggerClassName?: string;
  triggerDisabled?: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmPendingLabel?: string;
  confirmVariant?: ButtonVariant;
  cancelLabel?: string;
  action: (formData: FormData) => ConfirmActionResult | Promise<ConfirmActionResult>;
  onSuccess?: (result: ConfirmActionResult) => void;
  refreshOnSuccess?: boolean;
  hiddenFields?: Record<string, string>;
  children?: ReactNode;
}

function isNextRedirectError(err: unknown): boolean {
  if (typeof err !== "object" || err === null || !("digest" in err)) {
    return false;
  }
  const digest = (err as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

export function ConfirmActionForm({
  triggerLabel,
  triggerVariant = "danger",
  triggerSize = "sm",
  triggerClassName,
  triggerDisabled = false,
  title,
  description,
  confirmLabel = "Confirm",
  confirmPendingLabel,
  confirmVariant = "danger",
  cancelLabel = "Cancel",
  action,
  onSuccess,
  refreshOnSuccess = true,
  hiddenFields,
  children,
}: ConfirmActionFormProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function openDialog() {
    setErrorMessage(null);
    dialogRef.current?.showModal();
  }

  function closeDialog() {
    if (isSubmitting) {
      return;
    }
    setErrorMessage(null);
    dialogRef.current?.close();
  }

  function handleDialogClose() {
    setErrorMessage(null);
    triggerRef.current?.focus();
  }

  function handleBackdropClick(event: React.MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current && !isSubmitting) {
      closeDialog();
    }
  }

  async function handleFormAction(formData: FormData) {
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const result = await action(formData);
      if (result && typeof result === "object" && "ok" in result && !result.ok) {
        setErrorMessage(
          result.error?.trim() || "Unable to complete this action. Please try again.",
        );
        return;
      }
      dialogRef.current?.close();
      onSuccess?.(result);
      if (refreshOnSuccess) {
        router.refresh();
      }
    } catch (err) {
      if (isNextRedirectError(err)) {
        throw err;
      }
      setErrorMessage("Unable to complete this action right now. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant={triggerVariant}
        size={triggerSize}
        className={triggerClassName}
        disabled={triggerDisabled || isSubmitting}
        onClick={openDialog}
      >
        {triggerLabel}
      </Button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClose={handleDialogClose}
        onClick={handleBackdropClick}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-border bg-surface p-0 text-ink shadow-lg backdrop:bg-ink/40"
      >
        <form action={handleFormAction} className="p-6">
          {hiddenFields
            ? Object.entries(hiddenFields).map(([name, value]) => (
                <input key={name} type="hidden" name={name} value={value} />
              ))
            : null}

          <h2
            id={titleId}
            className="font-serif text-lg font-semibold leading-snug text-ink"
          >
            {title}
          </h2>
          <p
            id={descriptionId}
            className="mt-2 text-sm leading-relaxed text-muted"
          >
            {description}
          </p>

          {children ? <div className="mt-4">{children}</div> : null}

          {errorMessage ? (
            <div className="mt-4">
              <Alert variant="error">{errorMessage}</Alert>
            </div>
          ) : null}

          <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSubmitting}
              onClick={closeDialog}
            >
              {cancelLabel}
            </Button>
            <SubmitButton
              variant={confirmVariant}
              size="sm"
              pendingLabel={confirmPendingLabel}
            >
              {confirmLabel}
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </>
  );
}
