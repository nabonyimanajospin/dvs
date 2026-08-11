type FormMessageProps = {
  message: string;
  variant?: "info" | "success" | "error";
};

const styles = {
  info:    "alert alert-info",
  success: "alert alert-success",
  error:   "alert alert-error",
};

export default function FormMessage({ message, variant = "info" }: FormMessageProps) {
  return <div className={styles[variant]}>{message}</div>;
}
