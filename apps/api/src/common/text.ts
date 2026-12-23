import { Transform } from 'class-transformer';

/** Trims surrounding whitespace before validation, so `@MinLength(1)` also rejects blank text. */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Lowercases, trims and de-duplicates a list of addresses before validation. */
export const normEmails = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.map((v: unknown) =>
            typeof v === 'string' ? v.trim().toLowerCase() : v,
          ),
        ),
      ]
    : value;
