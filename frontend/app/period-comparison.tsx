import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { api, money, showDate, summary, type Report, type Span } from "./data";
import "./period-comparison.css";

type Choice = Span & { id: number };
type Comparison = Choice & {
  figures: ReturnType<typeof summary>;
  partial: boolean;
};

function priorYear(span: Span): Span {
  function shift(value: string, wholeMonthEnd = false) {
    const [year, month, day] = value.split("-").map(Number);
    const last = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
    return new Date(
      Date.UTC(year - 1, month - 1, wholeMonthEnd ? last : Math.min(day, last)),
    )
      .toISOString()
      .slice(0, 10);
  }
  const [year, month, endDay] = span.end.split("-").map(Number);
  const fullMonth =
    span.start === span.end.slice(0, 7) + "-01" &&
    endDay === new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start: shift(span.start), end: shift(span.end, fullMonth) };
}

const minDate = "1900-01-01";
const maxDate = "2100-12-31";
const percent = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 });

export function PeriodComparison({
  place,
  span,
  categories,
}: {
  place: number;
  span: Span;
  categories: string[];
}) {
  const [choices, setChoices] = useState<Choice[]>(() => [
    { ...span, id: 1 },
    { ...(span.start >= "1901-01-01" ? priorYear(span) : span), id: 2 },
  ]);
  const [submitted, submit] = useState(choices);
  const [results, setResults] = useState<Comparison[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const id = useRef(2);
  const dirty = choices !== submitted;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    async function fetchPeriods() {
      const rows: Comparison[] = [];
      for (const choice of submitted) {
        if (!active) return;
        const params = new URLSearchParams({
          place: String(place),
          start: choice.start,
          end: choice.end,
        });
        const response: Report = await api("report?" + params);
        const figures = summary(response, choice, categories);
        rows.push({
          ...choice,
          figures,
          partial:
            response.foodCost?.partial ??
            Boolean(
              response.metadata?.issues ||
              response.metadata?.periodPending ||
              figures.stockIncomplete ||
              (figures.unclassifiedSales && !figures.salesSource) ||
              (figures.salesSource === "pos" &&
                figures.posDays < figures.periodDays),
            ),
        });
      }
      if (active) setResults(rows);
    }
    fetchPeriods()
      .catch((error: Error) => {
        if (active) setError(error.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [categories, place, submitted]);

  function change(choice: Choice, field: keyof Span, value: string) {
    setError("");
    setChoices((current) =>
      current.map((row) =>
        row.id === choice.id ? { ...row, [field]: value } : row,
      ),
    );
  }

  function compare(next: Choice[]) {
    setLoading(true);
    setChoices(next);
    submit(next);
    setError("");
  }

  const reportMonth = span.start.slice(0, 7);
  const canSplitMonth =
    choices.length === 2 && span.end.startsWith(reportMonth);
  function compareHalves() {
    const [year, month] = reportMonth.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    compare([
      {
        id: choices[0].id,
        start: reportMonth + "-01",
        end: reportMonth + "-15",
      },
      {
        id: choices[1].id,
        start: reportMonth + "-16",
        end: reportMonth + "-" + lastDay,
      },
    ]);
  }

  const maximum = Math.max(
    1,
    ...results.map(({ figures }) => Math.abs(figures.total)),
  );
  return (
    <div className="period-comparison">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (choices.some(({ start, end }) => start > end)) {
            setError(
              "Data końcowa musi przypadać w dniu rozpoczęcia okresu lub później.",
            );
            return;
          }
          compare([...choices]);
        }}
      >
        <div className="comparison-periods">
          {choices.map((choice, index) => (
            <fieldset key={choice.id} className="comparison-range">
              <legend>Okres {index + 1}</legend>
              <label>
                Od
                <input
                  type="date"
                  min={minDate}
                  max={maxDate}
                  value={choice.start}
                  required
                  onChange={(event) =>
                    change(choice, "start", event.target.value)
                  }
                />
              </label>
              <label>
                Do
                <input
                  type="date"
                  min={minDate}
                  max={maxDate}
                  value={choice.end}
                  required
                  onChange={(event) =>
                    change(choice, "end", event.target.value)
                  }
                />
              </label>
              {choices.length > 2 && (
                <button
                  type="button"
                  className="outline"
                  aria-label={"Usuń okres " + (index + 1)}
                  onClick={() =>
                    setChoices((rows) =>
                      rows.filter((row) => row.id !== choice.id),
                    )
                  }
                >
                  <X size={15} />
                </button>
              )}
            </fieldset>
          ))}
        </div>
        <div className="actions">
          {canSplitMonth && (
            <button type="button" className="outline" onClick={compareHalves}>
              Porównaj połowy miesiąca
            </button>
          )}
          <button
            type="button"
            className="outline"
            onClick={() => {
              const last = choices.at(-1)!;
              const next = last.start >= "1901-01-01" ? priorYear(last) : span;
              id.current++;
              setChoices([...choices, { ...next, id: id.current }]);
            }}
          >
            <Plus size={16} /> Dodaj okres
          </button>
          <button className="primary" disabled={loading && !dirty}>
            Porównaj
          </button>
        </div>
      </form>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      {loading && <p role="status">Pobieranie podsumowań…</p>}
      {!loading && dirty && !error && (
        <p>Wybierz „Porównaj”, aby przeliczyć podsumowanie.</p>
      )}
      {!loading && !dirty && !error && results.length > 0 && (
        <div className="comparison-results" aria-label="Wyniki porównania">
          {results.map(({ id, start, end, figures, partial }, index) => {
            const difference = figures.total - results[0].figures.total;
            const missingStock = [
              figures.period.opening === undefined && "początek",
              figures.period.closing === undefined && "koniec",
            ].filter(Boolean);
            return (
              <article key={id} className="comparison-card">
                <header>
                  <h3>
                    {showDate(start)} – {showDate(end)}
                  </h3>
                  <p>
                    {figures.purchaseCount
                      ? "Rozliczone faktury zakupu · " + figures.purchaseCount
                      : "Brak rozliczonych faktur zakupu w tym okresie"}
                    {partial && " · Wynik częściowy"}
                  </p>
                </header>
                <dl>
                  <div className="comparison-total">
                    <dt>Zakupy netto</dt>
                    <dd>{money(figures.total)}</dd>
                    <div className="comparison-bar" aria-hidden="true">
                      <i
                        style={{
                          width:
                            (100 * Math.abs(figures.total)) / maximum + "%",
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <dt>Zakupy spożywcze</dt>
                    <dd>{money(figures.food)}</dd>
                  </div>
                  <div>
                    <dt>Koszty spożywcze</dt>
                    <dd>
                      {missingStock.length ? (
                        <span className="comparison-missing">
                          Brak stanu magazynu na {missingStock.join(" i ")}{" "}
                          okresu
                        </span>
                      ) : (
                        money(figures.used)
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Sprzedaż spożywcza</dt>
                    <dd>
                      {figures.period.sales === undefined ? (
                        <span className="comparison-missing">
                          Brak danych o sprzedaży
                        </span>
                      ) : (
                        money(figures.period.sales)
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Rzeczywisty food cost</dt>
                    <dd>
                      {figures.ratio === null
                        ? "—"
                        : percent.format(figures.ratio) + "%"}
                    </dd>
                  </div>
                </dl>
                {index > 0 && (
                  <p className="comparison-difference">
                    Zakupy względem okresu 1
                    <strong>
                      {difference > 0 && "+"}
                      {money(difference, true)}
                    </strong>
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
