import { z } from "zod";

export const requestInstitutionSchema = z.object({
  name: z.string().min(3, "Institution name must be at least 3 characters."),
  code: z
    .string()
    .min(2, "Institution code must be between 2 and 10 characters.")
    .max(10, "Institution code must be between 2 and 10 characters.")
    .regex(/^[A-Z0-9]+$/, "Institution code must contain only uppercase letters and numbers (e.g. AUCA, UR2)."),
  official_email: z.string().email("Please enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
  registration_number: z.string().min(1, "Official Registration Number is required."),
  phone_number: z.string().min(1, "Official Institution Phone Number is required."),
  physical_address: z.string().optional(),
  applicant_name: z.string().min(1, "Applicant Full Name is required."),
  applicant_role: z.string().optional(),
});
