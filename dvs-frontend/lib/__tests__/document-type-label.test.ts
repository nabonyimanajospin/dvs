import { describe, expect, it } from "vitest";
import { documentTypeLabel } from "../../components/verify/EvidenceSections";

describe("documentTypeLabel", () => {
  it("names every type whatever the casing the API uses", () => {
    expect(documentTypeLabel("Dip")).toBe("Diploma");
    expect(documentTypeLabel("DEG")).toBe("Bachelor Degree");
    expect(documentTypeLabel("trn")).toBe("Training Certificate");
    expect(documentTypeLabel(" Crt ")).toBe("Certificate");
  });

  it("keeps an unknown type as given and returns nothing for empty values", () => {
    expect(documentTypeLabel("Badge")).toBe("Badge");
    expect(documentTypeLabel(undefined)).toBeUndefined();
    expect(documentTypeLabel("")).toBeUndefined();
  });
});
