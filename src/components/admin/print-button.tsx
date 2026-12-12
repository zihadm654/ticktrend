"use client";
import { Printer } from "lucide-react";

/** Printing is the one interaction a statement needs, so this stays a tiny client leaf. */
export function PrintButton() {
  return (
    <button type="button" className="admin-btn" data-print-hide onClick={() => window.print()}>
      <Printer size={15} /> Print statement
    </button>
  );
}
