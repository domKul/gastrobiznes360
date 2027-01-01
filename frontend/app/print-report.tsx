import {
  categoryLabel,
  money,
  showDate,
  states,
  type Invoice,
  type Place,
  type Span,
  type summary,
} from "./data";
import { SpendingRing, spendingShare } from "./charts";
import { Mark } from "./workspace";
import "./print-report.css";

export type PrintMode = "summary" | "details" | "register";
type Report = ReturnType<typeof summary>;

export function PrintReport({
  mode,
  place,
  authorName,
  span,
  allPeriods,
  report,
  documents,
  category,
  filter,
  incomplete,
}: {
  mode: PrintMode;
  place: Place;
  authorName: string;
  span: Span;
  allPeriods: boolean;
  report: Report;
  documents: Invoice[];
  category: string;
  filter?: string;
  incomplete: boolean;
}) {
  const title =
    mode === "summary"
      ? "Podsumowanie wydatków"
      : mode === "details"
        ? "Raport wydatków"
        : "Rejestr dokumentów";
  const hasStocks = Number.isFinite(report.used);
  const allowShare =
    report.total > 0 && report.categories.every(({ value }) => value >= 0);
  const detailed = mode === "details";
  const newPageForDocuments =
    detailed &&
    (documents.length > 6 ||
      documents.reduce((rows, doc) => rows + (doc.info.lines?.length ?? 0), 0) >
        12);
  const percent = (value: number) =>
    value.toLocaleString("pl-PL", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }) + "%";
  return (
    <article className="print-report">
      <header className="report-header">
        <div className="report-masthead">
          {authorName && <p className="report-author">{authorName}</p>}
          <div className="report-brand">
            <Mark />
            <span>Wydruk {new Date().toLocaleDateString("pl-PL")}</span>
          </div>
        </div>
        <h1>{title}</h1>
        <div className="report-meta">
          <div>
            <strong>{place.name}</strong>
            {place.nip && <span>NIP {place.nip}</span>}
          </div>
          <div>
            <strong>
              {allPeriods
                ? "Wszystkie okresy"
                : showDate(span.start) + " – " + showDate(span.end)}
            </strong>
            {incomplete && (
              <span className="report-partial">Wynik częściowy</span>
            )}
          </div>
        </div>
      </header>
      {mode !== "register" && (
        <>
          <dl className="report-kpis">
            <div>
              <dt>Zakupy netto</dt>
              <dd>{money(report.total)}</dd>
              <small>Liczba rozliczonych faktur · {report.purchaseCount}</small>
            </div>
            <div>
              <dt>Koszty spożywcze</dt>
              <dd>{money(hasStocks ? report.used : report.food)}</dd>
              {!hasStocks && <small>Z faktur</small>}
            </div>
            <div>
              <dt>Rzeczywisty food cost</dt>
              <dd>{report.ratio === null ? "—" : percent(report.ratio)}</dd>
              {report.ratio === null && (
                <small>Brak danych do obliczenia</small>
              )}
            </div>
          </dl>
          <section className="report-breakdown">
            <h2>Struktura wydatków</h2>
            {report.categories.length ? (
              <div className={allowShare ? "report-distribution" : undefined}>
                {allowShare && (
                  <SpendingRing
                    categories={report.categories}
                    total={report.total}
                    current={report.categories[0]}
                  />
                )}
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Kategoria</th>
                      {allowShare && (
                        <th scope="col" className="report-numeric">
                          Udział
                        </th>
                      )}
                      <th scope="col">Kwota netto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.categories.map(({ name, value, color }) => (
                      <tr key={name}>
                        <td>
                          <span className="report-category">
                            {allowShare && (
                              <svg viewBox="0 0 10 10" aria-hidden="true">
                                <circle cx="5" cy="5" r="5" fill={color} />
                              </svg>
                            )}
                            <span>{categoryLabel(name)}</span>
                          </span>
                        </td>
                        {allowShare && (
                          <td className="report-numeric">
                            {spendingShare(value, report.total)}
                          </td>
                        )}
                        <td>{money(value)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th>Razem</th>
                      {allowShare && <td className="report-numeric">100%</td>}
                      <td>{money(report.total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <p>Brak rozliczonych zakupów w tym okresie.</p>
            )}
          </section>
          <section className="report-reconciliation">
            <h2>Jak rozliczono okres</h2>
            <dl className="report-ledger">
              <div>
                <dt>Stan magazynu na początek</dt>
                <dd>
                  {report.period.opening === undefined
                    ? "Brak stanu"
                    : money(report.period.opening)}
                </dd>
              </div>
              <div>
                <dt>Zakupy spożywcze z faktur</dt>
                <dd>{money(report.food)}</dd>
              </div>
              <div>
                <dt>Stan magazynu na koniec</dt>
                <dd>
                  {report.period.closing === undefined
                    ? "Brak stanu"
                    : money(report.period.closing)}
                </dd>
              </div>
              <div>
                <dt>Sprzedaż produktów spożywczych</dt>
                <dd>{money(report.period.sales)}</dd>
              </div>
              <div>
                <dt>Różnica kosztów i zakupów spożywczych</dt>
                <dd>{money(report.costDifference, true)}</dd>
              </div>
            </dl>
            <p>
              {hasStocks
                ? "Koszt spożywczy to stan początkowy plus zakupy spożywcze minus stan końcowy."
                : "Kwota kosztów spożywczych pochodzi z faktur. Do rozliczenia magazynu potrzebne są oba stany."}
            </p>
          </section>
        </>
      )}
      {mode !== "summary" && (
        <section
          className={
            newPageForDocuments
              ? "report-register report-attachment"
              : "report-register"
          }
        >
          <h2>{detailed ? "Faktury i pozycje" : "Dokumenty"}</h2>
          <p>
            Liczba dokumentów: {documents.length}
            {filter ? " · " + filter : ""}
          </p>
          {documents.length ? (
            <table>
              <colgroup>
                <col style={{ width: "40%" }} />
                <col style={{ width: "21%" }} />
                <col style={{ width: "20%" }} />
                <col style={{ width: "19%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Dokument / Dostawca</th>
                  <th scope="col">Data{detailed && " / Nr faktury"}</th>
                  <th scope="col">Status{detailed && " / Kategoria"}</th>
                  <th scope="col">Kwota netto</th>
                </tr>
              </thead>
              {documents.map((doc) => {
                const lines =
                  doc.info.lines?.filter(
                    (line) => !category || line.category === category,
                  ) ?? [];
                const amount = category
                  ? lines.reduce((sum, line) => sum + line.value, 0)
                  : (doc.info.stockTotals?.total ?? doc.info.total);
                return (
                  <tbody key={doc.id}>
                    <tr
                      className={
                        detailed && lines.length
                          ? "report-document report-with-items"
                          : "report-document"
                      }
                    >
                      <td>
                        <strong>{doc.info.number || doc.name}</strong>
                        {doc.info.seller && <small>{doc.info.seller}</small>}
                      </td>
                      <td>{doc.info.date ? showDate(doc.info.date) : "—"}</td>
                      <td>{states[doc.status] || "—"}</td>
                      <td>{money(amount)}</td>
                    </tr>
                    {detailed &&
                      lines.map((line, index) => (
                        <tr className="report-item" key={index}>
                          <td>
                            {line.name}
                            {line.qty && (
                              <small className="report-quantity">
                                {line.qty} {line.unit}
                              </small>
                            )}
                          </td>
                          <td>
                            <small>{doc.info.number || doc.name}</small>
                          </td>
                          <td>
                            {categoryLabel(line.category) || "Brak kategorii"}
                          </td>
                          <td>{money(line.value)}</td>
                        </tr>
                      ))}
                  </tbody>
                );
              })}
            </table>
          ) : (
            <p>Brak dokumentów dla wybranych filtrów.</p>
          )}
        </section>
      )}
    </article>
  );
}
