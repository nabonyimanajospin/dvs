/** The study levels offered when registering a student, on the student form and in the document wizard alike. */
export const STUDENT_LEVELS = ["Undergraduate", "Postgraduate", "Doctoral", "Diploma", "Certificate", "Short Course"];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * What a new student needs before the server will accept them, in plain words, or null when complete.
 * The same rules as the server: name, program, level and email are required; the number is optional (automatic).
 */
export function missingForNewStudent(student: { full_name: string; program: string; level: string; email: string }): string | null {
  const missing = [
    student.full_name.trim().length < 2 && "the full name",
    student.program.trim().length < 2 && "the program or course",
    !student.level && "the level (certificate, diploma, degree...)",
    !student.email.trim() && "the email, which the student needs to see their documents",
  ].filter(Boolean);
  if (missing.length > 0) return `Please fill in ${missing.join(", ")}.`;
  if (!EMAIL.test(student.email.trim())) return "Please enter a valid email address.";
  return null;
}
