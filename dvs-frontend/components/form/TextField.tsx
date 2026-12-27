"use client";

import { useId, useState } from "react";
import { useLanguage } from "@/lib/i18n/LanguageProvider";

type TextFieldProps = {
  label: string;
  name?: string;
  id?: string;
  value?: string;
  type?: "text" | "email" | "password" | "number";
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  error?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  inputMode?: "none" | "text" | "decimal" | "numeric" | "tel" | "search" | "email" | "url";
  pattern?: string;
  maxLength?: number;
  onChange?: (value: string) => void;
};

export default function TextField({
  label,
  name,
  id,
  value,
  type = "text",
  placeholder,
  required,
  min,
  max,
  error,
  autoComplete,
  autoFocus,
  inputMode,
  pattern,
  maxLength,
  onChange,
}: TextFieldProps) {
  const { t } = useLanguage();
  const generatedId = useId();
  const inputId = id ?? name ?? generatedId;
  const errorId = error ? `${inputId}-error` : undefined;
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === "password";
  const inputType = isPassword && showPassword ? "text" : type;

  return (
    <div>
      <label htmlFor={inputId} className="mb-1 block text-sm font-medium">
        {label}
        {required ? <span className="sr-only"> {t("form.required")}</span> : null}
      </label>
      <div className={isPassword ? "relative" : undefined}>
        <input
          id={inputId}
          className={`input${isPassword ? " pr-10" : ""}${error ? " border-red-400 focus:border-red-500" : ""}`}
          name={name}
          value={value}
          type={inputType}
          placeholder={placeholder}
          required={required}
          min={min}
          max={max}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          inputMode={inputMode}
          pattern={pattern}
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          onChange={onChange ? (event) => onChange(event.target.value) : undefined}
        />
        {isPassword ? (
          <button
            type="button"
            className="absolute right-1 top-1/2 -translate-y-1/2 rounded px-3 py-2 text-xs font-medium text-slate-500 hover:text-brand-700"
            aria-label={showPassword ? t("form.hidePassword") : t("form.showPassword")}
            onClick={() => setShowPassword((prev) => !prev)}
          >
            {showPassword ? t("form.hide") : t("form.show")}
          </button>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} className="mt-1 text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
