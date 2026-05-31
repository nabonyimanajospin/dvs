type TextFieldProps = {
  label: string;
  name?: string;
  value?: string;
  type?: "text" | "email" | "password" | "number";
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  onChange?: (value: string) => void;
};

export default function TextField({
  label,
  name,
  value,
  type = "text",
  placeholder,
  required,
  min,
  max,
  onChange,
}: TextFieldProps) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium">{label}</label>
      <input
        className="input"
        name={name}
        value={value}
        type={type}
        placeholder={placeholder}
        required={required}
        min={min}
        max={max}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
      />
    </div>
  );
}
