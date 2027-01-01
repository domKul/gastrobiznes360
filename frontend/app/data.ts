export type Place = {
  id: number;
  name: string;
  nip: string;
  owners?: string[];
};

export function ownerLabel(place: Place | undefined) {
  const names = place?.owners ?? [];
  return names.length > 1
    ? "Właściciele · " + names.join(", ")
    : "Właściciel · " + (names[0] || "Brak danych");
}
export type Item = {
  name: string;
  value: number;
  category: string;
  unit: string;
  qty: string;
  rounding?: number;
};
export type StockPreview = {
  groups: { sheet: string; kind: string; value: number }[];
  skipped: string[];
  missing: { sheet: string; row: number; name: string; kind: string }[];
};
export const stockKinds = {
  opening: "Początkowa",
  intermediate: "Śródokresowa",
  closing: "Końcowa",
} as const;
export const invoiceKinds = {
  purchase: "Zakupowa",
  sale: "Sprzedażowa",
  unknown: "Do ustalenia",
} as const;
export type Invoice = {
  id: number;
  name: string;
  status: string;
  reason: string;
  batch: string;
  categoryValue?: number;
  info: {
    inventory?: StockPreview;
    dailySales?: { date: string; value: number }[];
    stockTotals?: {
      total: number;
      food: number;
      missing: number;
      food_missing: number;
    };
    stockAssignment?: Span & { kind: keyof typeof stockKinds };

    direction?: keyof typeof invoiceKinds;
    sharedNip?: boolean;
    date?: string;
    number?: string;
    seller?: string;
    vendor?: string;
    buyer?: string;
    photo?: boolean;
    photoDraft?: boolean;
    kind?: string;
    total?: number;
    lines?: Item[];
    mismatch?: boolean;
    mismatchAccepted?: boolean;
    blocked?: boolean;
    sheets?: string[];
    crossRestaurant?: number;
    buyerMismatch?: boolean;
    expected?: number;
  };
};
export type Report = {
  docs: Invoice[];
  periods: { start: string; end: string; values: Record<string, number> }[];
  foodCost?: Span & {
    period: Record<string, number>;
    purchaseCount: number;
    total: number;
    food: number;
    used: number | null;
    ratio: number | null;
    stockIds: Partial<Record<"opening" | "closing", number>>;
    stockIncomplete: boolean;
    salesSource: "pos" | "manual" | "invoices" | null;
    periodDays: number;
    partial: boolean;
  };
  analytics?: {
    purchaseCount: number;
    salesCount: number;
    salesTotal: number | null;
    unclassifiedSales: number;
    invoiceFoodSales: number | null;
    posSales: number;
    posDays: number;
    categories: Record<string, number>;
    monthly: boolean;
    daily: { date: string; value: number; food: number }[];
  };
  metadata?: {
    latest: string | null;
    lastPurchase: string | null;
    purchaseCount: number;
    months: string[];
    issues: number;
    allIssues: number;
    running: number;
    periodPending: number;
    batch: string | null;
    revision: string;
  };
};
export type RegistryPage = {
  docs: Invoice[];
  total: number;
  selectable: number;
  categoryTotal: number;
  pageSize: number;
};
export type Span = { start: string; end: string };
export const empty: Report = { docs: [], periods: [] };
export const colors = [
  "#14624b",
  "#e86943",
  "#d99b2a",
  "#7f77af",
  "#5a8eac",
  "#a8b449",
  "#b66685",
  "#91704d",
  "#878987",
];
export const FOOD_CATEGORY = "Żywność";
export function categoryLabel(name: string) {
  return name === FOOD_CATEGORY ? "Spożywcze" : name;
}
export const money = (n: number | undefined, groupThousands = false) =>
  n === undefined
    ? "—"
    : (n / 100).toLocaleString("pl-PL", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        useGrouping: groupThousands ? "always" : "auto",
      }) + " zł";
export const showDate = (v: string) => v.split("-").reverse().join(".");
export const iso = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
export function month(d: Date, offset = 0): Span {
  const y = d.getFullYear(),
    m = d.getMonth() + offset;
  return { start: iso(new Date(y, m, 1)), end: iso(new Date(y, m + 1, 0)) };
}
export const pending = (d: Invoice) => ["queue", "reading"].includes(d.status);
export const issue = (d: Invoice) => ["review", "error"].includes(d.status);
export const states: Record<string, string> = {
  inventory: "Inwentura",
  sales_report: "Raport sprzedaży POS",
  queue: "W kolejce",
  reading: "Odczyt",
  ok: "Rozliczona",
  review: "Do sprawdzenia",
  ignored: "Wykluczona",
  error: "Błąd odczytu",
  duplicate: "Duplikat",
};
export async function api(path: string, body?: FormData) {
  const csrf =
    document.cookie
      .split("; ")
      .find((s) => s.startsWith("csrftoken="))
      ?.split("=")[1] || "";
  const res = await fetch(
    "/api/" + path,
    body
      ? { method: "POST", headers: { "X-CSRFToken": csrf }, body }
      : { cache: "no-store" },
  );
  if (res.status === 401) location.reload();
  const data = await res.json().catch(() => ({
    error: "Nie udało się wykonać operacji. Odśwież stronę i spróbuj ponownie.",
  }));
  if (!res.ok) throw Error(data.error || "Błąd serwera");
  return data;
}
export function summary(data: Report, range: Span, cats: string[]) {
  const { start, end } = range;
  const server =
    data.foodCost?.start === start && data.foodCost.end === end
      ? data.foodCost
      : undefined;
  const manualPeriod =
    data.periods.find((p) => p.start === start && p.end === end)?.values || {};
  const period = { ...(server?.period ?? manualPeriod) };
  const assignedStocks = data.docs.filter(
    ({ status, info }) =>
      status === "inventory" && info.stockAssignment && info.stockTotals,
  );
  const exactStocks = assignedStocks.filter(
    ({ info }) =>
      info.stockAssignment?.start === start && info.stockAssignment.end === end,
  );
  const dayBefore = (date: string) =>
    new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
  const previousDay = dayBefore(start);
  const stockFor = (kind: "opening" | "closing") => {
    if (server) {
      return assignedStocks.find(({ id }) => id === server.stockIds[kind]);
    }
    const exact = exactStocks.find(
      ({ info }) => info.stockAssignment?.kind === kind,
    );
    if (exact || manualPeriod[kind] !== undefined) return exact;
    // The closing balance of one day is the opening balance of the following day.
    return (
      assignedStocks.find(({ info }) =>
        kind === "opening"
          ? info.stockAssignment?.kind === "opening" &&
            info.stockAssignment.start === start
          : info.stockAssignment?.kind === "closing" &&
            info.stockAssignment.end === end,
      ) ??
      assignedStocks.find(({ info }) =>
        kind === "opening"
          ? info.stockAssignment?.kind === "closing" &&
            info.stockAssignment.end === previousDay
          : info.stockAssignment?.kind === "opening" &&
            dayBefore(info.stockAssignment.start) === end,
      )
    );
  };
  const stockByBoundary = {
    opening: stockFor("opening"),
    closing: stockFor("closing"),
  };
  for (const kind of ["opening", "closing"] as const) {
    const totals = stockByBoundary[kind]?.info.stockTotals;
    if (totals) period[kind] = totals.food;
  }
  const boundaryStocks = Object.values(stockByBoundary).filter(
    (stock) => stock !== undefined,
  );
  const stocks = [
    ...new Set([
      ...boundaryStocks,
      ...exactStocks.filter(
        ({ info }) => info.stockAssignment?.kind === "intermediate",
      ),
    ]),
  ];
  const stockIncomplete =
    server?.stockIncomplete ??
    boundaryStocks.some(({ info }) => !!info.stockTotals?.food_missing);

  const visible = data.docs.filter(
    (d) => !d.info.date || (d.info.date >= start && d.info.date <= end),
  );
  const salesInvoices = visible.filter(
    (d) => d.status === "ok" && d.info.direction === "sale",
  );
  const salesLines = salesInvoices.flatMap((d) => d.info.lines ?? []);
  const salesTotal = data.analytics
    ? (data.analytics.salesTotal ?? undefined)
    : salesInvoices.length
      ? salesInvoices.reduce((sum, d) => sum + (d.info.total ?? 0), 0)
      : undefined;
  const unclassifiedSales =
    data.analytics?.unclassifiedSales ??
    salesLines.filter((line) => !cats.includes(line.category)).length;
  const foodSales = salesLines.filter((line) => line.category === "Żywność");
  const autoSales = data.analytics
    ? (data.analytics.invoiceFoodSales ?? undefined)
    : unclassifiedSales === 0 && foodSales.length
      ? foodSales.reduce((sum, line) => sum + line.value, 0)
      : undefined;
  const salesByDay = new Map<string, { id: number; value: number }>();
  for (const doc of data.docs) {
    if (doc.status !== "sales_report") continue;
    for (const { date, value } of doc.info.dailySales ?? []) {
      const current = salesByDay.get(date);
      if (date >= start && date <= end && (!current || doc.id > current.id)) {
        salesByDay.set(date, { id: doc.id, value });
      }
    }
  }
  const posDays = data.analytics?.posDays ?? salesByDay.size;
  if (!server) {
    if (posDays > 0)
      period.sales =
        data.analytics?.posSales ??
        [...salesByDay.values()].reduce((sum, day) => sum + day.value, 0);
    else if (period.sales === undefined && autoSales !== undefined)
      period.sales = autoSales;
  }
  const salesSource = server
    ? (server.salesSource ?? undefined)
    : posDays > 0
      ? "pos"
      : manualPeriod.sales !== undefined
        ? "manual"
        : autoSales !== undefined
          ? "invoices"
          : undefined;
  const ok = visible.filter(
    (d) =>
      d.status === "ok" &&
      d.info.direction !== "sale" &&
      d.info.direction !== "unknown",
  );
  const lines = ok.flatMap((d) => d.info.lines || []);
  const categories = cats.map((name, i) => ({
    name,
    color: colors[i],
    value: data.analytics
      ? (data.analytics.categories[name] ?? 0)
      : lines
          .filter((l) => l.category === name)
          .reduce((s, l) => s + l.value, 0),
  }));
  const total = server?.total ?? categories.reduce((s, c) => s + c.value, 0);
  const food =
    server?.food ??
    categories.find(({ name }) => name === FOOD_CATEGORY)?.value ??
    0;
  const { sales, opening, closing } = period;
  const used = server ? (server.used ?? NaN) : opening + food - closing;
  const costDifference = Number.isFinite(used) ? used - food : undefined;
  const ratio = server
    ? server.ratio
    : Number.isFinite(used) && sales > 0 && used >= 0
      ? (100 * used) / sales
      : null;
  const days =
    server?.periodDays ??
    Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  const step = Math.max(1, Math.ceil(days / 31));
  const day = (offset: number) =>
    new Date(Date.parse(start) + offset * 86400000).toISOString().slice(0, 10);
  const monthly = !!data.analytics?.monthly;
  const monthIndex = (date: string) =>
    Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
  const points = monthly
    ? Array.from(
        { length: monthIndex(end) - monthIndex(start) + 1 },
        (_, i) => {
          const firstMonth = monthIndex(start) + i;
          const first = new Date(
            Date.UTC(Math.floor(firstMonth / 12), firstMonth % 12, 1),
          )
            .toISOString()
            .slice(0, 10);
          const last = new Date(
            Date.UTC(Math.floor(firstMonth / 12), (firstMonth % 12) + 1, 0),
          )
            .toISOString()
            .slice(0, 10);
          return {
            a: i === 0 ? start : first,
            b: last < end ? last : end,
            value: 0,
            food: 0,
          };
        },
      )
    : Array.from({ length: Math.ceil(days / step) }, (_, i) => ({
        a: day(i * step),
        b: day(Math.min(days - 1, (i + 1) * step - 1)),
        value: 0,
        food: 0,
      }));
  const daily =
    data.analytics?.daily ??
    ok.map(({ info }) => ({
      date: info.date,
      value: info.total ?? 0,
      food: (info.lines ?? []).reduce(
        (sum, line) => sum + (line.category === FOOD_CATEGORY ? line.value : 0),
        0,
      ),
    }));
  for (const { date, value, food } of daily) {
    const index = monthly
      ? monthIndex(date!) - monthIndex(start)
      : Math.floor((Date.parse(date!) - Date.parse(start)) / 86400000 / step);
    const point = points[index];
    if (!point) continue;
    point.value += value;
    point.food += food;
  }
  return {
    categories: categories
      .filter((c) => c.value !== 0)
      .sort((a, b) => b.value - a.value),
    visible,
    ok,
    points,
    monthly,
    total,
    food,
    period,
    manualPeriod,
    purchaseCount:
      server?.purchaseCount ?? data.analytics?.purchaseCount ?? ok.length,
    salesCount: data.analytics?.salesCount ?? salesInvoices.length,
    salesTotal,
    unclassifiedSales,
    salesSource,
    posDays,
    periodDays: days,
    stocks,
    stockByBoundary,
    stockIncomplete,
    ratio,
    used,
    costDifference,
  };
}
