import { describe, expect, it } from "vitest";

import { cn } from "./utils";

describe("cn", () => {
  it("keeps a text colour next to each of our type roles", () => {
    for (const role of ["poster", "display", "title", "heading", "body", "label"]) {
      expect(cn("text-primary-foreground", `text-${role}`)).toBe(
        `text-primary-foreground text-${role}`,
      );
    }
  });

  it("lets a later type role replace an earlier one", () => {
    expect(cn("text-body", "text-heading")).toBe("text-heading");
  });
});
