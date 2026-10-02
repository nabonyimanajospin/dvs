import { z } from "zod";

export const documentSchema = z.object({
  student_id: z.string().min(1, "Student ID is required"),
  document_type: z.string().min(1, "Document Type is required"),
  department: z.string().min(1, "Department / Field of Study is required"),
  issue_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Issue Date must be YYYY-MM-DD"),
  grade_class: z.string().optional(),
  evidence_type: z.string().optional(),
  evidence_metadata: z.record(z.string(), z.string()).optional(),
  pdf_base64: z.string().optional(),
  allow_otp: z.boolean().optional(),
});
