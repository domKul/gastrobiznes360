import { money, showDate, type Span, type summary } from "./data";

type Report = ReturnType<typeof summary>;

export function FoodCosts({ report, span }: { report: Report; span: Span }) {
  const { opening, closing } = report.period;
  const hasBothStocks = Number.isFinite(report.used);
  return (
    <section className="box food-costs">
      <div className="row">
        <h2>Koszty spożywcze</h2>
        <strong>{money(hasBothStocks ? report.used : report.food)}</strong>
      </div>
      <dl>
        <div>
          <dt>Stan magazynu na początek · {showDate(span.start)}</dt>
          <dd>{opening === undefined ? "Brak spisu" : money(opening)}</dd>
        </div>
        <div>
          <dt>Zakupy spożywcze z faktur</dt>
          <dd>{money(report.food)}</dd>
        </div>
        <div>
          <dt>Stan magazynu na koniec · {showDate(span.end)}</dt>
          <dd>{closing === undefined ? "Brak spisu" : money(closing)}</dd>
        </div>
      </dl>
      <p className="caption">
        {hasBothStocks
          ? "W rozliczeniu kosztów uwzględniamy wartość produktów spożywczych ze spisów. Stan początkowy + zakupy − stan końcowy."
          : "Widoczna kwota pochodzi z faktur. Do rozliczenia rzeczywistych kosztów spożywczych potrzebny jest stan magazynu na początku i na końcu wybranego okresu."}
      </p>
    </section>
  );
}
