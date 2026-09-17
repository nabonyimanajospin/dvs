import { useId } from "react";

type FileFieldProps = {
  label: string;
  name: string;
  accept?: string;
  helperText?: string;
  errorText?: string;
  required?: boolean;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
};

export default function FileField({
  label,
  name,
  accept,
  helperText,
  errorText,
  required,
  onChange,
  disabled,
}: FileFieldProps) {
  const inputId = useId();
  const helperId = `${inputId}-help`;
  const errorId = `${inputId}-error`;

  const ariaDescribedBy = [
    helperText ? helperId : null,
    errorText ? errorId : null,
  ]
    .filter(Boolean)
    .join(" ") || undefined;

  return (
    <div className="w-full">
      <label htmlFor={inputId} className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
        {label}
        {required && <span className="text-red-500 ml-1" aria-hidden="true">*</span>}
      </label>
      <input
        id={inputId}
        className={`input block w-full text-sm file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 ${
          errorText ? "border-red-500 focus:ring-red-500" : ""
        }`}
        type="file"
        name={name}
        accept={accept}
        required={required}
        disabled={disabled}
        onChange={onChange}
        aria-describedby={ariaDescribedBy}
        aria-invalid={Boolean(errorText)}
        aria-errormessage={errorText ? errorId : undefined}
      />
      {helperText && !errorText && (
        <p id={helperId} className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {helperText}
        </p>
      )}
      {errorText && (
        <p id={errorId} className="mt-1 text-xs text-red-600 dark:text-red-400" role="alert">
          {errorText}
        </p>
      )}
    </div>
  );
}

