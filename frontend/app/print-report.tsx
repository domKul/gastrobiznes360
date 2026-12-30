import {
  categoryLabel,
  money,
  ownerLabel,
  showDate,
  states,
  type Invoice,
  type Place,
  type Span,
  type summary,
} from "./data";
import "./print-report.css";

export type PrintMode = "summary" | "details" | "register";
type Report = ReturnType<typeof summary>;

export function PrintReport({
  mode,
  place,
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
  const percent = (value: number) =>
    value.toLocaleString("pl-PL", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }) + "%";
  return (
    <article className="print-report">
      <header className="report-header">
        <p className="report-brand">
          GastroBiznes<span>360</span>
        </p>
        <h1>{title}</h1>
        <div className="report-meta">
          <div>
            <strong>{place.name}</strong>
            <span>{ownerLabel(place)}</span>
            {place.nip && <span>NIP {place.nip}</span>}
          </div>
          <div>
            <strong>
              {allPeriods
                ? "Wszystkie okresy"
                : showDate(span.start) + " – " + showDate(span.end)}
            </strong>
            <span>Data wydruku · {new Date().toLocaleDateString("pl-PL")}</span>
            {incomplete && (
              <span className="report-partial">Wynik częściowy</span>
            )}
          </div>
        </div>
      </header>
      {mode !== "register" && (
        <>
          <dl className="report-kpis">
            <div className="report-total">
              <dt>Zakupy netto</dt>
              <dd>{money(report.total)}</dd>
              <small>Liczba rozliczonych faktur · {report.ok.length}</small>
            </div>
            <div className="report-kpi-side">
              <div>
                <dt>Koszty spożywcze{hasStocks ? "" : " z faktur"}</dt>
                <dd>{money(hasStocks ? report.used : report.food)}</dd>
              </div>
              <div>
                <dt>Różnica kosztów i zakupów spożywczych</dt>
                <dd>{money(report.costDifference, true)}</dd>
              </div>
              <div>
                <dt>Rzeczywisty food cost</dt>
                <dd>{report.ratio === null ? "—" : percent(report.ratio)}</dd>
              </div>
            </div>
          </dl>
          <section className="report-reconciliation">
            <h2>Jak rozliczono okres</h2>
            <dl className="report-ledger">
              <div>
                <dt>Stan magazynu na początek</dt>
                <dd>{money(report.period.opening)}</dd>
              </div>
              <div>
                <dt>Zakupy spożywcze z faktur</dt>
                <dd>{money(report.food)}</dd>
              </div>
              <div>
                <dt>Stan magazynu na koniec</dt>
                <dd>{money(report.period.closing)}</dd>
              </div>
              <div>
                <dt>Sprzedaż produktów spożywczych</dt>
                <dd>{money(report.period.sales)}</dd>
              </div>
            </dl>
            <p>
              {hasStocks
                ? "Koszt spożywczy to stan początkowy plus zakupy spożywcze minus stan końcowy."
                : "Kwota kosztów spożywczych pochodzi z faktur. Do rozliczenia magazynu potrzebne są oba stany."}
            </p>
          </section>
          <section className="report-breakdown">
            <h2>Na co poszły zakupy</h2>
            {report.categories.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Kategoria</th>
                    {allowShare && <th>Udział</th>}
                    <th>Kwota netto</th>
                  </tr>
                </thead>
                <tbody>
                  {report.categories.map(({ name, value }) => (
                    <tr key={name}>
                      <td>{categoryLabel(name)}</td>
                      {allowShare && (
                        <td>{percent((100 * value) / report.total)}</td>
                      )}
                      <td>{money(value)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th>Razem</th>
                    {allowShare && <td>100%</td>}
                    <td>{money(report.total)}</td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <p>Brak rozliczonych zakupów w tym okresie.</p>
            )}
          </section>
        </>
      )}
      {mode !== "summary" && (
        <section
          className={
            mode === "details" && documents.length > 6
              ? "report-register report-attachment"
              : "report-register"
          }
        >
          <h2>{mode === "details" ? "Faktury i pozycje" : "Dokumenty"}</h2>
          <p>
            {documents.length} dokumentów{filter ? " · " + filter : ""}
          </p>
          <table>
            <thead>
              <tr>
                <th>Dokument / Dostawca</th>
                <th>Data</th>
                <th>Status</th>
                <th>Netto</th>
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
                  <tr className="report-document">
                    <td>
                      <strong>{doc.info.number || doc.name}</strong>
                      {doc.info.seller && <small>{doc.info.seller}</small>}
                    </td>
                    <td>{doc.info.date ? showDate(doc.info.date) : "—"}</td>
                    <td>{states[doc.status] || "—"}</td>
                    <td>{money(amount)}</td>
                  </tr>
                  {mode === "details" &&
                    lines.map((line, index) => (
                      <tr className="report-item" key={index}>
                        <td colSpan={2}>{line.name}</td>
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
        </section>
      )}
      <footer className="report-footer">
        GastroBiznes360 · {place.name} · Kwoty w PLN
      </footer>
    </article>
  );
}
