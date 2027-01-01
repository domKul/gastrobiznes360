import { useState } from "react";
import { ChevronRight } from "lucide-react";
import {
  categoryLabel,
  money,
  showDate,
  stockKinds,
  type summary,
} from "./data";
import "./charts.css";

type Report = ReturnType<typeof summary>;
type Point = Report["points"][number];
const series = ["value", "food"] as const;
const labels = { value: "Wszystkie zakupy", food: "Spożywcze" };

function scale(points: Point[]) {
  const values = points.flatMap((p) => [p.food, p.value]);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = Math.max(1, (high - low) / 5);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = Math.ceil(
    magnitude * [1, 2, 2.5, 5, 10].find((n) => n * magnitude >= rough)!,
  );
  const min = Math.floor(low / step) * step;
  const max = Math.max(min + step, Math.ceil(high / step) * step);
  const ticks = Array.from(
    { length: 1 + (max - min) / step },
    (_, i) => min + i * step,
  );
  const y = (value: number) => ((max - value) * 100) / (max - min);
  const unit = step >= 100000000 ? 100000000 : step >= 100000 ? 100000 : 100;
  const caption = unit === 100 ? "zł" : unit === 100000 ? "tys. zł" : "mln zł";
  return { ticks, y, unit, caption };
}

function dates(p: Point) {
  return p.a === p.b ? showDate(p.a) : showDate(p.a) + " – " + showDate(p.b);
}

function Trend({ points, monthly }: Pick<Report, "points" | "monthly">) {
  const [running, setRunning] = useState(true);
  const [cursor, setCursor] = useState<number | null>(null);
  const [pinned, pin] = useState<number | null>(null);
  let value = 0,
    food = 0;
  const rows = running
    ? points.map((p) => {
        value += p.value;
        food += p.food;
        return { ...p, value, food };
      })
    : points;
  const last = rows.length - 1;
  const index = Math.min(cursor ?? pinned ?? last, last);
  const current = rows[index];
  const lines = running && last > 0;
  const x = (i: number) =>
    lines ? (100 * i) / last : (100 * (i + 0.5)) / rows.length;
  const { ticks, y, unit, caption } = scale(rows);
  const differentYears = points[0].a.slice(0, 4) !== points[last].b.slice(0, 4);
  const dateLabels = (count: number) => {
    const n = Math.min(count, rows.length);
    return Array.from({ length: n }, (_, i) => {
      const idx = n === 1 ? 0 : Math.round((i * last) / (n - 1));
      const d = running ? rows[idx].b : rows[idx].a;
      return (
        <span key={idx} style={{ left: x(idx) + "%" }}>
          {differentYears ? showDate(d).slice(3) : showDate(d).slice(0, 5)}
        </span>
      );
    });
  };
  return (
    <section className="box trend">
      <div className="plot-heading">
        <h2>Zakupy w czasie</h2>
        <div
          className="switch"
          role="group"
          aria-label="Sposób prezentacji zakupów"
        >
          {[true, false].map((mode) => (
            <button
              key={String(mode)}
              aria-pressed={mode === running}
              onClick={() => {
                setRunning(mode);
                pin(null);
                setCursor(null);
              }}
            >
              {mode
                ? "Narastająco"
                : monthly
                  ? "Miesięcznie"
                  : points[0].a === points[0].b
                    ? "Dziennie"
                    : "Przedziały"}
            </button>
          ))}
        </div>
      </div>
      <div className="readout">
        {series.map((s) => (
          <div key={s} className={s}>
            <span>
              <i aria-hidden />
              {labels[s]}
            </span>
            <strong>{money(current[s])}</strong>
          </div>
        ))}
      </div>
      <div className="plot-period">
        <span>
          {running ? "Suma do " + showDate(current.b) : dates(current)}
        </span>
        <span>Netto · {caption}</span>
      </div>
      <div className="plot-field" onPointerLeave={() => setCursor(null)}>
        {ticks.map((t) => (
          <div
            key={t}
            className={t === 0 ? "axis zero" : "axis"}
            style={{ top: y(t) + "%" }}
          >
            <span>{(t / unit).toLocaleString("pl-PL")}</span>
          </div>
        ))}
        {lines ? (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="tint" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="var(--all)" stopOpacity=".17" />
                <stop offset="1" stopColor="var(--all)" stopOpacity=".015" />
              </linearGradient>
            </defs>
            {series.map((s) => {
              const coords = rows.map((p, i) => x(i) + "," + y(p[s])).join(" ");
              return (
                <g key={s}>
                  {s === "value" && (
                    <polygon
                      points={"0," + y(0) + " " + coords + " 100," + y(0)}
                      fill="url(#tint)"
                    />
                  )}
                  <polyline
                    points={coords}
                    fill="none"
                    className={s}
                    strokeWidth="3"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </svg>
        ) : (
          rows.map((p, i) => (
            <div
              key={p.a}
              className="plot-pair"
              style={{
                left: x(i) + "%",
                width: Math.min(14, 86 / rows.length) + "%",
              }}
            >
              {series.map((s) => (
                <i
                  key={s}
                  className={s}
                  style={{
                    top: Math.min(y(0), y(p[s])) + "%",
                    height: Math.abs(y(0) - y(p[s])) + "%",
                  }}
                />
              ))}
            </div>
          ))
        )}
        <div className="marker" style={{ left: x(index) + "%" }}>
          {lines &&
            series.map((s) => (
              <i key={s} className={s} style={{ top: y(current[s]) + "%" }} />
            ))}
        </div>
        {rows.map((p, i) => {
          const start = i === 0 ? 0 : (x(i - 1) + x(i)) / 2;
          const end = i === last ? 100 : (x(i) + x(i + 1)) / 2;
          return (
            <button
              key={p.a}
              className="point-hit"
              style={{ left: start + "%", width: end - start + "%" }}
              aria-label={
                (running ? "Do " + showDate(p.b) : dates(p)) +
                ", wszystkie zakupy " +
                money(p.value) +
                ", spożywcze " +
                money(p.food)
              }
              aria-pressed={i === pinned}
              onPointerEnter={() => setCursor(i)}
              onFocus={() => setCursor(i)}
              onBlur={() => setCursor(null)}
              onClick={() => {
                pin(i === pinned ? null : i);
                setCursor(null);
              }}
            />
          );
        })}
        <div className="days wide">{dateLabels(6)}</div>
        <div className="days narrow">{dateLabels(4)}</div>
      </div>
    </section>
  );
}

type SpendingCategory = Report["categories"][number];

export function spendingShare(value: number, total: number) {
  return value > 0 && value / total < 0.0005
    ? "<0,1%"
    : ((100 * value) / total).toLocaleString("pl-PL", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }) + "%";
}

export function SpendingRing({
  categories,
  total,
  current,
  highlight,
  onHighlight,
  onChoose,
}: Pick<Report, "categories" | "total"> & {
  current: SpendingCategory;
  highlight?: string;
  onHighlight?: (name: string) => void;
  onChoose?: (name: string) => void;
}) {
  let offset = 0;
  return (
    <div className="ring" aria-hidden="true">
      <svg viewBox="0 0 120 120">
        {categories.map((category) => {
          const start = offset;
          const size = (100 * category.value) / total;
          offset += size;
          const fill =
            categories.length === 1 ? 100 : size - Math.min(0.45, size * 0.12);
          return (
            <circle
              key={category.name}
              cx="60"
              cy="60"
              r="49"
              fill="none"
              stroke={category.color}
              pathLength="100"
              strokeDasharray={fill + " " + (100 - fill)}
              strokeDashoffset={-start}
              strokeWidth={highlight === category.name ? 19 : 16}
              onMouseEnter={() => onHighlight?.(category.name)}
              onMouseLeave={() => onHighlight?.("")}
              onClick={() => onChoose?.(category.name)}
            />
          );
        })}
      </svg>
      <div>
        <strong>{spendingShare(current.value, total)}</strong>
        <span>{categoryLabel(current.name)}</span>
      </div>
    </div>
  );
}

function Breakdown({
  categories,
  total,
  choose,
}: Pick<Report, "categories" | "total"> & { choose: (name: string) => void }) {
  const [highlight, setHighlight] = useState("");
  const showRing = total > 0 && categories.every((c) => c.value >= 0);
  const current =
    categories.find((c) => c.name === highlight) ??
    categories.find((c) => c.name === "Żywność") ??
    categories[0];
  return (
    <section className="box breakdown">
      <div className="plot-heading">
        <h2>Struktura wydatków</h2>
        <span className="chip">Netto</span>
      </div>
      <div className="distribution">
        {showRing && (
          <SpendingRing
            categories={categories}
            total={total}
            current={current}
            highlight={highlight}
            onHighlight={setHighlight}
            onChoose={choose}
          />
        )}
        <div className="categories">
          {categories.map((c) => (
            <button
              key={c.name}
              onPointerEnter={() => setHighlight(c.name)}
              onPointerLeave={() => setHighlight("")}
              onFocus={() => setHighlight(c.name)}
              onBlur={() => setHighlight("")}
              onClick={() => choose(c.name)}
              className={highlight === c.name ? "selected" : ""}
            >
              <i style={{ background: c.color }} />
              <span>{categoryLabel(c.name)}</span>
              {showRing && <small>{spendingShare(c.value, total)}</small>}
              <strong>{money(c.value)}</strong>
              <ChevronRight />
            </button>
          ))}
          {!categories.length && <p>Brak wydatków netto w tym okresie.</p>}
          {!showRing && categories.length > 0 && (
            <p>
              Kwoty po korektach. Przy ujemnych wartościach pomijamy udziały
              procentowe.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export function Charts({
  report,
  choose,
}: {
  report: Report;
  choose: (name: string) => void;
}) {
  const { points, monthly, categories, total } = report;
  return (
    <div className="charts">
      <Trend
        key={points[0].a + points[points.length - 1].b}
        points={points}
        monthly={monthly}
      />
      <Breakdown categories={categories} total={total} choose={choose} />
    </div>
  );
}

export function StockChart({ report }: { report: Report }) {
  const { opening, closing } = report.stockByBoundary;
  const values = [
    {
      label: "Początkowa",
      value: opening?.info.stockTotals?.total ?? report.period.opening,
      food: report.period.opening,
      fromInventory: !!opening?.info.stockTotals,
    },
    ...report.stocks
      .filter(({ info }) => info.stockAssignment?.kind === "intermediate")
      .map(({ name, info }) => ({
        label: stockKinds.intermediate + " · " + name,
        value: info.stockTotals?.total,
        food: info.stockTotals?.food,
        fromInventory: !!info.stockTotals,
      })),
    {
      label: "Końcowa",
      value: closing?.info.stockTotals?.total ?? report.period.closing,
      food: report.period.closing,
      fromInventory: !!closing?.info.stockTotals,
    },
  ];
  const max = Math.max(1, ...values.map(({ value }) => Math.abs(value ?? 0)));
  return (
    <section className="stock-chart">
      <h2>Wartość spisów w tym okresie</h2>
      <p className="caption">Łączna wartość netto spisów w wybranym okresie</p>
      {values.map(({ label, value, food, fromInventory }, i) => (
        <div key={i}>
          <div className="row">
            <span>{label}</span>
            <strong>{value === undefined ? "Brak spisu" : money(value)}</strong>
          </div>
          {value !== undefined && (
            <small>
              {fromInventory
                ? "W tym spożywcze " + money(food)
                : "Ręcznie wpisana wartość produktów spożywczych"}
            </small>
          )}
          {value !== undefined && (
            <div className="stock-value" aria-hidden="true">
              <span style={{ width: `${(100 * Math.abs(value)) / max}%` }} />
            </div>
          )}
        </div>
      ))}
      {report.stocks.some(({ info }) => !!info.stockTotals?.missing) && (
        <p className="warning">
          Wartość częściowa. W spisie są pozycje bez wyceny.
        </p>
      )}
    </section>
  );
}
