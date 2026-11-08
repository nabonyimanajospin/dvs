import { describe, expect, it } from "vitest";
import { STATUS_CONFIG } from "../../components/verify/VerificationResultCard";
import { LANGUAGES, MESSAGES, isMessageKey, translate } from "../i18n/messages";

describe("translations", () => {
  it("say the same thing in English as the status wording the result card is built from", () => {
    for (const [status, config] of Object.entries(STATUS_CONFIG)) {
      for (const field of ["label", "title", "description"] as const) {
        const key = `status.${status}.${field}`;
        expect(isMessageKey(key), `${key} is missing`).toBe(true);
        if (isMessageKey(key)) expect(MESSAGES.en[key]).toBe(config[field]);
      }
    }
  });

  it("have every key, with real text, in every language", () => {
    const english = Object.keys(MESSAGES.en);
    for (const { code } of LANGUAGES) {
      const texts = MESSAGES[code];
      expect(Object.keys(texts).sort()).toEqual([...english].sort());
      for (const [key, text] of Object.entries(texts)) expect(text.trim(), `${code} ${key}`).not.toBe("");
    }
  });

  it("keep the same {placeholders} in every language", () => {
    for (const key of Object.keys(MESSAGES.en)) {
      const names = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(",");
      for (const { code } of LANGUAGES) {
        expect(names(MESSAGES[code][key as keyof typeof MESSAGES.en]), `${code} ${key}`).toBe(names(MESSAGES.en[key as keyof typeof MESSAGES.en]));
      }
    }
  });

  it("fill placeholders and leave unknown ones visible", () => {
    expect(translate("fr", "result.contact", { institution: "RTB" })).toBe("Contactez RTB");
    expect(translate("en", "result.contact")).toBe("Contact {institution}");
  });
});
