"use client";

import type { Check } from "@/lib/checks";
import type { DomainInputState } from "@/lib/types";

/** A double-check on an entry: what looks off, a one-tap fix when there is one, and a box to confirm the value. */
export function CheckNote({
  check,
  confirmed,
  onConfirm,
  onFix,
}: {
  check: Check;
  confirmed: boolean;
  onConfirm: (key: string, confirmed: boolean) => void;
  onFix: (patch: DomainInputState) => void;
}) {
  return (
    <div className={`check-note${confirmed ? " confirmed" : ""}`} role="status">
      <p className="check-message">{check.message}</p>
      <div className="check-actions">
        {check.fix && !confirmed ? (
          <button type="button" className="check-fix" onClick={() => onFix(check.fix!.patch)}>
            {check.fix.label}
          </button>
        ) : null}
        <label className="check-confirm">
          <input type="checkbox" checked={confirmed} onChange={(e) => onConfirm(check.key, e.target.checked)} />
          <span>{"It’s correct as entered"}</span>
        </label>
      </div>
    </div>
  );
}
