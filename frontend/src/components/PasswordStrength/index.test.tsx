import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import PasswordStrength from "./index";

describe("PasswordStrength", () => {
  it("renders nothing for empty password", () => {
    const { container } = render(<PasswordStrength password="" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders 4 strength bars for a non-empty password", () => {
    const { container } = render(<PasswordStrength password="abc" />);
    expect(container.querySelectorAll(".pw-strength__bar")).toHaveLength(4);
  });

  it("shows a strength label", () => {
    render(<PasswordStrength password="abc" />);
    expect(screen.getByText(/Надёжность:/)).toBeInTheDocument();
  });

  it("a strong password lights more bars than a weak one", () => {
    const { container: weak } = render(<PasswordStrength password="aaa" />);
    const { container: strong } = render(
      <PasswordStrength password="Tr0ub4dour&3xplos!on" />,
    );
    const weakOn = weak.querySelectorAll(".pw-strength__bar.on").length;
    const strongOn = strong.querySelectorAll(".pw-strength__bar.on").length;
    expect(strongOn).toBeGreaterThan(weakOn);
  });
});
