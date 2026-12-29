import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { foodProducts } from "./food-products";
import { money, showDate, type Invoice } from "./data";

const formatQuantity = new Intl.NumberFormat("pl-PL", {
  maximumFractionDigits: 6,
});

export function FoodProductList({
  invoices,
  query,
  openInvoice,
}: {
  invoices: Invoice[];
  query: string;
  openInvoice: (id: number) => void;
}) {
  const products = useMemo(
    () => foodProducts(invoices, query),
    [invoices, query],
  );
  const [limit, setLimit] = useState(25);
  const total = products.reduce((sum, product) => sum + product.total, 0);
  return (
    <section className="food-product-list">
      <div className="row food-product-title">
        <h3>Produkty spożywcze</h3>
        <span>
          {products.length} pozycji · {money(total)} netto
        </span>
      </div>
      {!products.length ? (
        <p>Brak rozliczonych zakupów spożywczych dla tych filtrów.</p>
      ) : (
        <>
          <p className="caption">
            Rozwiń produkt, aby zobaczyć jego ceny i ilości na fakturach.
          </p>
          {products.slice(0, limit).map((product) => (
            <details className="food-product" key={product.key}>
              <summary>
                <span className="food-product-name">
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
              {product.missingQuantity > 0 && (
                <p className="caption">
                  Pozycje bez ilości ({product.missingQuantity}) wliczono do
                  kwoty netto.
                </p>
              )}
              {product.lines.some((line) => line.correction) && (
                <p className="caption">
                  Kwota netto uwzględnia korekty. Ilość i średnia cena wynikają
                  z pozycji zakupowych.
                </p>
              )}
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
                    {product.lines.map(
                      ({ invoice, index, quantity, value, correction }) => (
                        <tr key={invoice.id + "-" + index}>
                          <td>
                            <button
                              type="button"
                              onClick={() => openInvoice(invoice.id)}
                            >
                              {invoice.info.number || invoice.name}
                            </button>
                            <small>
                              {[
                                invoice.info.date &&
                                  showDate(invoice.info.date),
                                invoice.info.seller,
                                correction && "Korekta",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </td>
                          <td>
                            {quantity !== undefined
                              ? [formatQuantity.format(quantity), product.unit]
                                  .filter(Boolean)
                                  .join(" ")
                              : "—"}
                          </td>
                          <td>
                            {!correction &&
                            quantity !== undefined &&
                            quantity > 0
                              ? money(value / quantity)
                              : "—"}
                          </td>
                          <td>{money(value)}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
          {limit < products.length && (
            <button
              type="button"
              className="outline"
              onClick={() => setLimit((n) => n + 25)}
            >
              Pokaż więcej produktów
            </button>
          )}
        </>
      )}
    </section>
  );
}
