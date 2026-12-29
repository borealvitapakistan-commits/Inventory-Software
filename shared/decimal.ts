// Exact quantities: a whole number of millionths, so 0.1 + 0.2 is 0.3.
export type Dec = bigint;
const SCALE = 1_000_000n;

export function parseDec(value: unknown): Dec | null {
  const match = /^([+-]?)(\d{0,12})(?:\.(\d{0,6}))?$/.exec(String(value).trim());
  if (!match || !(match[2] || match[3])) return null;
  const size = BigInt(match[2] || 0) * SCALE + BigInt((match[3] ?? "").padEnd(6, "0"));
  return match[1] === "-" ? -size : size;
}

export function dec(value: unknown): Dec {
  const parsed = parseDec(value);
  if (parsed === null) throw new Error(`Not a number: ${value}`);
  return parsed;
}

/** 1234500000n -> "1234.5" */
export function show(value: Dec): string {
  const size = value < 0n ? -value : value;
  const rest = String(size % SCALE).padStart(6, "0").replace(/0+$/, "");
  return `${value < 0n ? "-" : ""}${size / SCALE}${rest && `.${rest}`}`;
}

/** quantity × price, rounded to cents. Neither is negative. */
export const cost = (quantity: Dec, price: Dec): Dec => ((quantity * price + 5_000_000_000n) / 10_000_000_000n) * 10_000n;
export const sum = (values: Dec[]): Dec => values.reduce((a, b) => a + b, 0n);
