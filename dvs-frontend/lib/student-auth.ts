const STUDENT_AUTH_EVENT = "student-auth-changed";

export function notifyStudentAuthChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(STUDENT_AUTH_EVENT));
}

export function subscribeToStudentAuth(listener: () => void | Promise<void>): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener(STUDENT_AUTH_EVENT, listener);
  return () => {
    window.removeEventListener(STUDENT_AUTH_EVENT, listener);
  };
}
