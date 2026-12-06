import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

export interface FormFieldProps {
  htmlFor: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string | string[] | null;
  className?: string;
  children: ReactNode;
}

export function FormField({
  htmlFor,
  label,
  required = false,
  hint,
  error,
  className,
  children,
}: FormFieldProps) {
  const errorText = Array.isArray(error) ? error[0] : error;
  const hasError = Boolean(errorText && errorText.trim().length > 0);
  const hintId = hint ? `${htmlFor}-hint` : undefined;
  const errorId = hasError ? `${htmlFor}-error` : undefined;

  return (
    <div className={["flex flex-col gap-1.5", className].filter(Boolean).join(" ")}>
      <label
        htmlFor={htmlFor}
        className="text-sm font-medium leading-5 text-ink"
      >
        <span>{label}</span>
        {required ? (
          <span className="ml-0.5 text-red-700" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? (
        <p id={hintId} className="text-xs leading-4 text-muted">
          {hint}
        </p>
      ) : null}
      {hasError ? (
        <p id={errorId} role="alert" className="text-xs font-medium leading-4 text-red-700">
          {errorText}
        </p>
      ) : null}
    </div>
  );
}

const CONTROL_BASE_CLASSES =
  "block w-full rounded-md border bg-surface text-sm text-ink placeholder:text-muted/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted";

function controlBorderClasses(hasError?: boolean): string {
  return hasError
    ? "border-red-600 focus-visible:outline-red-700"
    : "border-border-strong hover:border-muted/70 focus-visible:border-crimson focus-visible:outline-crimson";
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export function Input({ hasError = false, className, ...props }: InputProps) {
  const classes = [
    CONTROL_BASE_CLASSES,
    "h-9 px-3 py-1.5",
    controlBorderClasses(hasError),
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <input
      className={classes}
      aria-invalid={hasError ? true : undefined}
      {...props}
    />
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export function Textarea({
  hasError = false,
  rows = 3,
  className,
  ...props
}: TextareaProps) {
  const classes = [
    CONTROL_BASE_CLASSES,
    "min-h-[5.25rem] px-3 py-2 leading-relaxed",
    controlBorderClasses(hasError),
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <textarea
      rows={rows}
      className={classes}
      aria-invalid={hasError ? true : undefined}
      {...props}
    />
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export function Select({ hasError = false, className, children, ...props }: SelectProps) {
  const classes = [
    CONTROL_BASE_CLASSES,
    "h-9 px-3 py-1.5",
    controlBorderClasses(hasError),
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <select
      className={classes}
      aria-invalid={hasError ? true : undefined}
      {...props}
    >
      {children}
    </select>
  );
}
