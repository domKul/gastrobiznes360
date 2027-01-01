import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { api, categoryLabel, money, showDate, type Invoice } from "./data";

type PurchaseLine = {
  invoice: Pick<Invoice, "id" | "name" | "info">;
  index: number;
  quantity: number | null;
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
  correction: boolean;
};

const formatQuantity = new Intl.NumberFormat("pl-PL", {
  maximumFractionDigits: 6,
});

export function PurchaseProductList({
  category,
  params,
  revision,
  openInvoice,
}: {
  category: string;
  params: string;
  revision?: string;
  openInvoice: (id: number) => void;
}) {
  const criteria = new URLSearchParams(params);
  criteria.delete("offset");
  criteria.set("products", "1");
  const key = criteria.toString();
  const [results, setResults] = useState<{
    key: string;
    products: Product[];
  }>();
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(25);
  useEffect(() => {
    let active = true;
    setError("");
    const timer = setTimeout(
      () => {
        api("documents?" + key)
          .then(({ products }: { products: Product[] }) => {
            if (active)
              setResults({
                key,
                products: products.sort(
                  (a, b) =>
                    b.total - a.total || a.name.localeCompare(b.name, "pl-PL"),
                ),
              });
          })
          .catch((e) => {
            if (active) setError(e.message);
          });
      },
      criteria.get("query") ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [key, revision]);
  const products = results?.key === key ? results.products : undefined;
  const total = products?.reduce((sum, product) => sum + product.total, 0);
  return (
    <section className="purchase-product-list">
      <div className="row purchase-product-title">
        <h3>Pozycje zakupowe · {categoryLabel(category)}</h3>
        {products && (
          <span>
            {products.length} pozycji · {money(total)} netto
          </span>
        )}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !products ? (
        <p>Ładowanie pozycji…</p>
      ) : !products.length ? (
        <p>Brak rozliczonych pozycji zakupowych dla tych filtrów.</p>
      ) : (
        <>
          <p className="caption">
            Rozwiń pozycję, aby zobaczyć jej ceny i ilości na fakturach.
          </p>
          {products.slice(0, limit).map((product) => (
            <ProductDetails
              key={key + product.key}
              product={product}
              params={key}
              revision={revision}
              openInvoice={openInvoice}
            >
              <summary>
                <span className="purchase-product-name">
                  <ChevronRight aria-hidden="true" size={16} />
                  <strong>{product.name}</strong>
                </span>
                <span>
                  <small>Ilość z zakupów</small>
                  <b>
                    {product.quantity > 0
                      ? formatQuantity.format(product.quantity) +
                        (product.unit ? " " + product.unit : "")
                      : "—"}
                  </b>
                </span>
                <span>
                  <small>Śr. cena zakupu netto</small>
                  <b>
                    {product.quantity > 0
                      ? money(product.pricedValue / product.quantity) +
                        (product.unit ? " / " + product.unit : "")
                      : "—"}
                  </b>
                </span>
                <span>
                  <small>Razem netto</small>
                  <b>{money(product.total)}</b>
                </span>
              </summary>
            </ProductDetails>
          ))}
          {limit < products.length && (
            <button
              type="button"
              className="outline"
              onClick={() => setLimit((n) => n + 25)}
            >
              Pokaż więcej pozycji
            </button>
          )}
        </>
      )}
    </section>
  );
}

function ProductDetails({
  product,
  params,
  revision,
  children,
  openInvoice,
}: {
  product: Product;
  params: string;
  revision?: string;
  children: ReactNode;
  openInvoice: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="purchase-product"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      {children}
      {open && (
        <ProductLines
          product={product}
          params={params}
          revision={revision}
          openInvoice={openInvoice}
        />
      )}
    </details>
  );
}

function ProductLines({
  product,
  params,
  revision,
  openInvoice,
}: {
  product: Product;
  params: string;
  revision?: string;
  openInvoice: (id: number) => void;
}) {
  const [lines, setLines] = useState<PurchaseLine[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(40);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    let active = true;
    const search = new URLSearchParams(params);
    search.set("product", product.key);
    search.set("offset", String(offset));
    setLoading(true);
    setError("");
    api("documents?" + search)
      .then((result) => {
        if (!active) return;
        setLines(result.lines);
        setTotal(result.total);
        setPageSize(result.pageSize);
        setOffset((current) => (current >= result.total ? 0 : current));
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [params, product.key, revision, offset]);
  return (
    <>
      {product.missingQuantity > 0 && (
        <p className="caption">
          Pozycje bez ilości ({product.missingQuantity}) wliczono do kwoty
          netto.
        </p>
      )}
      {product.correction && (
        <p className="caption">
          Kwota netto uwzględnia korekty. Ilość i średnia cena wynikają z
          pozycji zakupowych.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {loading && <p>Ładowanie faktur…</p>}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Faktura / Dostawca</th>
              <th>Ilość</th>
              <th>Cena jednostkowa netto</th>
              <th>Netto</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(({ invoice, index, quantity, value, correction }) => (
              <tr key={invoice.id + "-" + index}>
                <td>
                  <button type="button" onClick={() => openInvoice(invoice.id)}>
                    {invoice.info.number || invoice.name}
                  </button>
                  <small>
                    {[
                      invoice.info.date && showDate(invoice.info.date),
                      invoice.info.seller,
                      correction && "Korekta",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </td>
                <td>
                  {quantity !== null
                    ? [formatQuantity.format(quantity), product.unit]
                        .filter(Boolean)
                        .join(" ")
                    : "—"}
                </td>
                <td>
                  {!correction && quantity !== null && quantity > 0
                    ? money(value / quantity)
                    : "—"}
                </td>
                <td>{money(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(offset > 0 || total > lines.length) && (
        <div className="actions document-actions">
          <button
            type="button"
            className="outline"
            disabled={!offset || loading}
            onClick={() => setOffset(Math.max(0, offset - pageSize))}
          >
            Poprzednia
          </button>
          <span>
            {offset + 1}–{offset + lines.length} z {total}
          </span>
          <button
            type="button"
            className="outline"
            disabled={offset + lines.length >= total || loading}
            onClick={() => setOffset(offset + lines.length)}
          >
            Następna
          </button>
        </div>
      )}
    </>
  );
}
