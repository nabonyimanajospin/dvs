import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";

import { changePasswordSchema, loginSchema } from "../schemas/auth";
import { documentSchema } from "../schemas/document";
import { requestInstitutionSchema } from "../schemas/institution";
import { studentCreateSchema } from "../schemas/student";

/** What a person sees when the form is wrong: the first message, and where it points. */
function problem(schema: ZodType, input: unknown): { message: string; path: string } | null {
  const result = schema.safeParse(input);
  if (result.success) return null;
  const issue = result.error.issues[0];
  return { message: issue.message, path: issue.path.join(".") };
}

const institution = {
  name: "Kigali Learning Institute",
  code: "KLI",
  official_email: "office@kli.example.org",
  password: "A-long-enough-password",
  institution_type: "University",
  accreditation_body: "HEC",
  registration_number: "RN-1",
  phone_number: "+250788000111",
  physical_address: "Kigali",
  applicant_name: "A. Person",
};

describe("sign-in form", () => {
  it("asks for what is missing in plain words", () => {
    expect(problem(loginSchema, { email: "", password: "x" })).toEqual({ message: "Email is required.", path: "email" });
    expect(problem(loginSchema, { email: "not-an-email", password: "x" })).toEqual({ message: "Enter a valid email address.", path: "email" });
    expect(problem(loginSchema, { email: "a@b.co", password: "" })).toEqual({ message: "Password is required.", path: "password" });
  });

  it("trims the email before checking it", () => {
    const parsed = loginSchema.safeParse({ email: "  a@b.co  ", password: "x" });
    expect(parsed.success && parsed.data.email).toBe("a@b.co");
  });
});

describe("change password form", () => {
  const valid = { current_password: "old-password-1", new_password: "brand-new-password", confirm_password: "brand-new-password" };

  it("accepts a good change", () => {
    expect(problem(changePasswordSchema, valid)).toBeNull();
  });

  it("explains each way it can be wrong, pointing at the right field", () => {
    expect(problem(changePasswordSchema, { ...valid, new_password: "short", confirm_password: "short" })).toEqual({
      message: "New password must be at least 10 characters.", path: "new_password",
    });
    expect(problem(changePasswordSchema, { ...valid, confirm_password: "something-else-1" })).toEqual({
      message: "New password and confirmation do not match.", path: "confirm_password",
    });
    expect(problem(changePasswordSchema, { ...valid, new_password: "old-password-1", confirm_password: "old-password-1" })).toEqual({
      message: "New password must be different from your current password.", path: "new_password",
    });
    expect(problem(changePasswordSchema, { ...valid, current_password: "" })?.message).toBe("Current password is required.");
  });
});

describe("document form", () => {
  const valid = { student_id: "S1", document_type: "DEG", department: "Science", issue_date: "2026-10-01" };

  it("accepts a good record, with the optional parts left out or filled in", () => {
    expect(problem(documentSchema, valid)).toBeNull();
    expect(problem(documentSchema, { ...valid, grade_class: "First", evidence_metadata: { gpa: "3.9" }, allow_otp: true })).toBeNull();
  });

  it("says what is missing or malformed", () => {
    expect(problem(documentSchema, { ...valid, student_id: "" })).toEqual({ message: "Student ID is required", path: "student_id" });
    expect(problem(documentSchema, { ...valid, issue_date: "1/10/2026" })).toEqual({ message: "Issue Date must be YYYY-MM-DD", path: "issue_date" });
    expect(problem(documentSchema, { ...valid, evidence_metadata: { gpa: 3.9 } })).not.toBeNull(); // values must be text
  });
});

describe("institution application form", () => {
  it("accepts a complete application, with or without a website", () => {
    expect(problem(requestInstitutionSchema, institution)).toBeNull();
    expect(problem(requestInstitutionSchema, { ...institution, website: "https://kli.example.org" })).toBeNull();
    expect(problem(requestInstitutionSchema, { ...institution, website: "" })).toBeNull();
  });

  it("explains each problem in plain words", () => {
    expect(problem(requestInstitutionSchema, { ...institution, name: "ab" })?.message).toBe("Institution name must be at least 3 characters.");
    expect(problem(requestInstitutionSchema, { ...institution, code: "kli" })?.message).toBe("Institution code must contain only uppercase letters and numbers (e.g. AUCA, UR2).");
    expect(problem(requestInstitutionSchema, { ...institution, code: "K" })?.message).toBe("Institution code must be between 2 and 10 characters.");
    expect(problem(requestInstitutionSchema, { ...institution, official_email: "nope" })?.message).toBe("Please enter a valid email address.");
    expect(problem(requestInstitutionSchema, { ...institution, password: "short" })?.message).toBe("Password must be at least 10 characters.");
    expect(problem(requestInstitutionSchema, { ...institution, institution_type: "Spaceship" })?.message).toBe("Please choose the type of institution.");
    expect(problem(requestInstitutionSchema, { ...institution, website: "ftp://x" })?.message).toBe("The website must start with http:// or https://");
  });

  it("asks for a type when none was chosen at all", () => {
    const { institution_type: _removed, ...without } = institution;
    expect(problem(requestInstitutionSchema, without)?.path).toBe("institution_type");
  });
});

describe("new person form", () => {
  const valid = { student_number: "2026-001", full_name: "Aline Mukamana" };
  const year = new Date().getFullYear();

  it("accepts the minimum, and turns year text into numbers", () => {
    expect(problem(studentCreateSchema, valid)).toBeNull();
    const parsed = studentCreateSchema.safeParse({ ...valid, enrollment_year: "2022", graduation_year: "2026", email: "", phone: " 0788 " });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.enrollment_year).toBe(2022);
      expect(parsed.data.graduation_year).toBe(2026);
      expect(parsed.data.phone).toBe("0788");
    }
  });

  it("treats empty years as not given", () => {
    const parsed = studentCreateSchema.safeParse({ ...valid, enrollment_year: "  ", graduation_year: "" });
    expect(parsed.success && parsed.data.enrollment_year).toBeUndefined();
    expect(parsed.success && parsed.data.graduation_year).toBeUndefined();
  });

  it("explains each problem in plain words", () => {
    expect(problem(studentCreateSchema, { ...valid, student_number: "  " })?.message).toBe("Student number is required.");
    expect(problem(studentCreateSchema, { ...valid, full_name: "A" })?.message).toBe("Full name is required.");
    expect(problem(studentCreateSchema, { ...valid, email: "bad" })?.message).toBe("Enter a valid email address.");
    expect(problem(studentCreateSchema, { ...valid, enrollment_year: String(year + 5) })?.message).toBe(
      `Enrollment year cannot be later than ${year + 1} (at most one year ahead).`,
    );
    expect(problem(studentCreateSchema, { ...valid, graduation_year: String(year + 20) })?.message).toBe("Graduation year is out of range.");
    expect(problem(studentCreateSchema, { ...valid, enrollment_year: "2026", graduation_year: "2024" })).toEqual({
      message: "Graduation year cannot be before enrollment year.", path: "graduation_year",
    });
    expect(problem(studentCreateSchema, { ...valid, date_of_birth: `${year + 1}-01-01` })).toEqual({
      message: "Date of birth cannot be in the future.", path: "date_of_birth",
    });
  });
});
