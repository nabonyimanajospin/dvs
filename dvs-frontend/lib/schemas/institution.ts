import { z } from "zod";

import { INSTITUTION_TYPES } from "@/lib/institution-types";

export const requestInstitutionSchema = z.object({
  name: z.string().min(3, "Institution name must be at least 3 characters."),
  code: z
    .string()
    .min(2, "Institution code must be between 2 and 10 characters.")
    .max(10, "Institution code must be between 2 and 10 characters.")
    .regex(/^[A-Z0-9]+$/, "Institution code must contain only uppercase letters and numbers (e.g. AUCA, UR2)."),
  official_email: z.string().email("Please enter a valid email address."),
  password: z.string().min(10, "Password must be at least 10 characters."),
  institution_type: z.enum(INSTITUTION_TYPES, { errorMap: () => ({ message: "Please choose the type of institution." }) }),
  accreditation_body: z.string().trim().min(2, "Please enter the accreditation or regulatory body."),
  website: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^https?:\/\/\S+$/i.test(v), "The website must start with http:// or https://"),
  registration_number: z.string().min(1, "Official Registration Number is required."),
  phone_number: z.string().min(1, "Official Institution Phone Number is required."),
  physical_address: z.string().min(1, "Physical Campus Address is required."),
  applicant_name: z.string().min(1, "Applicant Full Name is required."),
  applicant_role: z.string().optional(),
});
