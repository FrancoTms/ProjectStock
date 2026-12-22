export const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
