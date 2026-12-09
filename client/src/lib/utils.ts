// base-ui may pass className as a function of component state. This app never passes one,
// so function values are dropped. Falsy values are skipped. No tailwind-merge: later classes
// do not override earlier ones, so use the "!" modifier when a variant color must change.
type ClassValue = string | number | false | null | undefined | ((state: never) => unknown);

export function cn(...inputs: ClassValue[]): string {
  return inputs
    .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
    .join(" ");
}
