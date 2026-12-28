import * as React from "react";

import { type DigitRule, limitDigits, maxDigits } from "@/lib/digitFields";
import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input"> & {
  /** Solo números, y hasta los que tiene que tener (al escribir, pegar o dictar) */
  digits?: DigitRule;
}>(
  ({ className, type, digits, onChange, onBeforeInput, ...props }, ref) => {
    const limit = digits === undefined ? onChange : (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = limitDigits(e.target.value, digits);
      if (v !== e.target.value) e.target.value = v;
      onChange?.(e);
    };
    // Con el campo lleno, lo que se escribe al principio o en el medio no entra:
    // si no, se correrían los números y se perdería el último
    const keepFull: NonNullable<typeof onBeforeInput> = (e) => {
      const el = e.currentTarget;
      const caret = el.selectionStart; // null en type="number"
      if (digits !== undefined && caret !== null && caret === el.selectionEnd && caret < el.value.length
        && el.value.replace(/\D/g, "").length >= maxDigits(digits)) e.preventDefault();
      onBeforeInput?.(e);
    };
    return (
      <input
        type={type}
        className={cn(
          "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className,
        )}
        ref={ref}
        onChange={limit}
        onBeforeInput={keepFull}
        inputMode={digits === undefined ? undefined : digits === "phone" ? "tel" : "numeric"}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
