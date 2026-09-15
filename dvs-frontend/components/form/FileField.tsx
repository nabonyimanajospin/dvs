import { useId } from "react";

type FileFieldProps = {
  label: string;
  name: string;
  accept?: string;
  helperText?: string;
};

export default function FileField({ label, name, accept, helperText }: FileFieldProps) {
  const inputId = useId();
  const helperId = `${inputId}-help`;
  return (
    <div>
      <label htmlFor={inputId} className="mb-1 block text-sm font-medium">{label}</label>
      <input id={inputId} className="input" type="file" name={name} accept={accept} aria-describedby={helperText ? helperId : undefined} />
      {helperText && <p id={helperId} className="mt-1 text-xs text-slate-500">{helperText}</p>}
    </div>
  );
}
