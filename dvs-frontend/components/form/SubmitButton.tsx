type SubmitButtonProps = {
  label: string;
  loadingLabel?: string;
  isLoading?: boolean;
  disabled?: boolean;
  className?: string;
};

export default function SubmitButton({
  label,
  loadingLabel = "Submitting...",
  isLoading = false,
  disabled = false,
  className = "",
}: SubmitButtonProps) {
  return (
    <button className={`btn btn-primary ${className}`.trim()} type="submit" disabled={isLoading || disabled}>
      {isLoading ? loadingLabel : label}
    </button>
  );
}

