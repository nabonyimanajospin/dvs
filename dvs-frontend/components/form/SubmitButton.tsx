type SubmitButtonProps = {
  label: string;
  loadingLabel?: string;
  isLoading?: boolean;
  className?: string;
};

export default function SubmitButton({
  label,
  loadingLabel = "Submitting...",
  isLoading = false,
  className = "",
}: SubmitButtonProps) {
  return (
    <button className={`btn btn-primary ${className}`.trim()} type="submit" disabled={isLoading}>
      {isLoading ? loadingLabel : label}
    </button>
  );
}
