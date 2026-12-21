import { useMemo } from "react";
import { zxcvbn, zxcvbnOptions } from "@zxcvbn-ts/core";
import * as zxcvbnCommonPackage from "@zxcvbn-ts/language-common";

let inited = false;
function ensureInit() {
  if (inited) return;
  zxcvbnOptions.setOptions({
    graphs: zxcvbnCommonPackage.adjacencyGraphs,
    dictionary: { ...zxcvbnCommonPackage.dictionary },
  });
  inited = true;
}

const LABELS = ["слабый", "слабоватый", "средний", "хороший", "отличный"];

export default function PasswordStrength({ password }: { password: string }) {
  ensureInit();
  const score = useMemo(() => (password ? zxcvbn(password).score : 0), [password]);
  if (!password) return null;


  return (
    <>
      <div className="pw-strength" data-score={score} aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`pw-strength__bar${i < score ? " on" : ""}`}
          />
        ))}
      </div>
      <span className="pw-strength__label" data-score={score}>
        Надёжность: {LABELS[score]}
      </span>
    </>
  );
}
