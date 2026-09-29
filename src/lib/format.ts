export function formatMoney(amount: number, currencyCode: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currencyCode,
  }).format(amount / 100);
}

export function encodeCursor(value: string) {
  return Buffer.from(value, "utf8").toString("base64url");
}

export function decodeCursor(cursor?: string | null) {
  if (!cursor) {
    return undefined;
  }

  return Buffer.from(cursor, "base64url").toString("utf8");
}
