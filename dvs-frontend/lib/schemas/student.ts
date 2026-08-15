import { z } from "zod";

const currentYear = () => new Date().getFullYear();

function optionalEnrollmentYearField() {
  const max = currentYear() + 1;
  return z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? Number(v) : undefined))
    .pipe(
      z
        .number()
        .int()
        .min(1900)
        .max(max, `Enrollment year cannot be later than ${max} (at most one year ahead).`)
        .optional(),
    );
}

function optionalGraduationYearField() {
  return z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? Number(v) : undefined))
    .pipe(
      z
        .number()
        .int()
        .min(1900)
        .max(currentYear() + 10, "Graduation year is out of range.")
        .optional(),
    );
}

export const studentCreateSchema = z
  .object({
    student_number: z.string().trim().min(1, "Student number is required."),
    full_name: z.string().trim().min(2, "Full name is required."),
    national_id: z.string().trim().optional(),
    date_of_birth: z.string().optional(),
    email: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter a valid email address."),
    phone: z.string().trim().optional(),
    program: z.string().trim().optional(),
    department: z.string().trim().optional(),
    level: z.string().optional(),
    enrollment_year: optionalEnrollmentYearField(),
    graduation_year: optionalGraduationYearField(),
  })
  .superRefine((data, ctx) => {
    if (data.date_of_birth) {
      const dob = new Date(data.date_of_birth);
      if (Number.isNaN(dob.getTime()) || dob > new Date()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Date of birth cannot be in the future.",
          path: ["date_of_birth"],
        });
      }
    }
    if (
      data.enrollment_year !== undefined &&
      data.graduation_year !== undefined &&
      data.graduation_year < data.enrollment_year
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Graduation year cannot be before enrollment year.",
        path: ["graduation_year"],
      });
    }
  });

export type StudentCreateInput = z.infer<typeof studentCreateSchema>;
