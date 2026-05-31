"use client";

export type ToastVariant = "success" | "error" | "info";

export type ToastPayload = {
  message: string;
  variant: ToastVariant;
};

export const TOAST_EVENT = "dvs-toast";

export function showToast(message: string, variant: ToastVariant = "info"): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ToastPayload>(TOAST_EVENT, {
      detail: { message, variant },
    })
  );
}
