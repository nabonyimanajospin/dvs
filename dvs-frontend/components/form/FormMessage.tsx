type FormMessageProps = {
  message: string;
  variant?: "info" | "success" | "error";
};

const styles = {
  info:    "alert alert-info",
  success: "alert alert-success",
  error:   "alert alert-error",
};

const icons = {
  info:    "ℹ️",
  success: "✅",
  error:   "❌",
};

export default function FormMessage({ message, variant = "info" }: FormMessageProps) {
  return (
    <div className={styles[variant]}>
      <span className="mr-2">{icons[variant]}</span>
      {message}
    </div>
  );
}
