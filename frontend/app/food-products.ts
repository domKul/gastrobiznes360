import { type Invoice } from "./data";

export const FOOD_CATEGORY = "Żywność";

type PurchaseLine = {
  invoice: Invoice;
  index: number;
  quantity?: number;
  value: number;
  correction: boolean;
};

type Product = {
  key: string;
  name: string;
  unit: string;
  quantity: number;
  pricedValue: number;
  total: number;
  missingQuantity: number;
  lines: PurchaseLine[];
};

function parseQuantity(raw: string | undefined) {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/\s/g, "")
    .replace(",", ".");
  if (!/^[-+]?\d+(?:\.\d+)?$/.test(cleaned)) return undefined;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : undefined;
}

export function foodProducts(invoices: Invoice[], query: string) {
  const products = new Map<string, Product>();
  const search = query.trim().toLocaleLowerCase("pl-PL");
  for (const invoice of invoices) {
    const { info } = invoice;
    if (
      invoice.status !== "ok" ||
      info.direction === "sale" ||
      info.direction === "unknown"
    )
      continue;
    const corrected =
      info.kind === "korygująca" ||
      (!info.kind && info.lines?.some(({ value }) => value < 0));
    for (const [index, line] of (info.lines ?? []).entries()) {
      if (line.category !== FOOD_CATEGORY) continue;
      const name = line.name.trim().replace(/\s+/g, " ");
      if (
        search &&
        ![name, invoice.name, info.number, info.seller].some((field) =>
          field?.toLocaleLowerCase("pl-PL").includes(search),
        )
      )
        continue;
      const unit = (line.unit ?? "")
        .trim()
        .toLocaleLowerCase("pl-PL")
        .replace(/\.$/, "");
      const key = JSON.stringify([name.toLocaleLowerCase("pl-PL"), unit]);
      const product = products.get(key) ?? {
        key,
        name,
        unit,
        quantity: 0,
        pricedValue: 0,
        total: 0,
        missingQuantity: 0,
        lines: [],
      };
      const quantity = parseQuantity(line.qty);
      const correction = !!corrected || line.value < 0 || (quantity ?? 0) < 0;
      product.total += line.value;
      if (!correction) {
        if (quantity !== undefined && quantity > 0) {
          product.quantity += quantity;
          product.pricedValue += line.value;
        } else {
          product.missingQuantity++;
        }
      }
      product.lines.push({
        invoice,
        index,
        quantity,
        value: line.value,
        correction,
      });
      products.set(key, product);
    }
  }
  return [...products.values()].sort(
    (a, b) => b.total - a.total || a.name.localeCompare(b.name, "pl-PL"),
  );
}
