import { z } from "zod";

export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, "Current password is required."),
    new_password: z.string().min(10, "New password must be at least 10 characters."),
    confirm_password: z.string().min(1, "Please confirm your new password."),
  })
  .superRefine((data, ctx) => {
    if (data.new_password !== data.confirm_password) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "New password and confirmation do not match.",
        path: ["confirm_password"],
      });
    }
    if (data.current_password === data.new_password) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "New password must be different from your current password.",
        path: ["new_password"],
      });
    }
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const loginSchema = z.object({
  email: z.string().trim().min(1, "Email is required.").email("Enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

export type LoginInput = z.infer<typeof loginSchema>;
