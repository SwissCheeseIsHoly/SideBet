import {
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
} from "react";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "min" | "max" | "onChange" | "step" | "value" | "defaultValue"
> & {
  value?: string;
  defaultValue?: number | string;
  min?: number;
  max?: number;
  onValueChange?: (draft: string) => void;
};

export function CreditInput({
  value,
  defaultValue,
  min = 0.01,
  max = 1_000_000,
  onValueChange,
  ...props
}: Props) {
  const [local, setLocal] = useState(String(defaultValue ?? ""));
  const ref = useRef<HTMLInputElement>(null);
  const draft = value ?? local;
  useLayoutEffect(() => {
    const valid =
      !draft ||
      (/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(draft) &&
        Number(draft) >= min &&
        Number(draft) <= max);
    ref.current?.setCustomValidity(
      valid
        ? ""
        : `Enter ${min.toLocaleString()} to ${max.toLocaleString()} credits with up to two decimal places.`,
    );
  }, [draft, min, max]);
  return (
    <input
      {...props}
      ref={ref}
      type="text"
      autoComplete="off"
      inputMode="decimal"
      value={draft}
      onChange={(e) => {
        const next = e.target.value.trim().replace(/^0+(?=\d)/, "");
        setLocal(next);
        onValueChange?.(next);
      }}
    />
  );
}
