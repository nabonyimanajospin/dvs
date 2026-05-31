type FileFieldProps = {
  label: string;
  name: string;
  accept?: string;
  helperText?: string;
};

export default function FileField({ label, name, accept, helperText }: FileFieldProps) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium">{label}</label>
      <input className="input" type="file" name={name} accept={accept} />
      {helperText && <p className="mt-1 text-xs text-slate-500">{helperText}</p>}
    </div>
  );
}
