function toComparable(text: string): string {
  return text.normalize('NFKC').toLowerCase();
}

export function includesAnyKeyword(text: string, keywords: readonly string[]): boolean {
  const comparable = toComparable(text);
  return keywords.some((keyword) => comparable.includes(toComparable(keyword)));
}
