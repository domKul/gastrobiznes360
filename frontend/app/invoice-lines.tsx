import { useState } from "react";
import { categoryLabel, money, type Item } from "./data";

export function InvoiceLines({
  lines,
  categories,
  disabled,
}: {
  lines: Item[];
  categories: string[];
  disabled: boolean;
}) {
  const [values, setValues] = useState(() =>
    lines.map(({ category }) =>
      categories.includes(category) ? category : "",
    ),
  );
  const [onlyUncategorized, setOnlyUncategorized] = useState(false);
  const missing = values.filter((value) => !value).length;
  return (
    <>
      {(missing > 0 || onlyUncategorized) && (
        <label className="check invoice-line-filter">
          <input
            type="checkbox"
            checked={onlyUncategorized}
            onChange={(event) => setOnlyUncategorized(event.target.checked)}
          />
          Tylko pozycje bez kategorii ({missing})
        </label>
      )}
      {onlyUncategorized && missing === 0 && (
        <p role="status">Wszystkie pozycje mają kategorię.</p>
      )}
      {lines.map((line, index) => {
        const value = values[index];
        return (
          <div
            className={value ? "line" : "line line-uncategorized"}
            key={index}
            hidden={onlyUncategorized && !!value}
          >
            <div>
              <strong>{line.name}</strong>
              <small>
                {line.qty} {line.unit} · {money(line.value)} netto
                {line.rounding
                  ? " · Uwzględniono " + line.rounding + " gr zaokrąglenia"
                  : ""}
              </small>
              {!value && (
                <small className="line-category-warning">Brak kategorii</small>
              )}
            </div>
            <select
              aria-label={"Kategoria " + line.name}
              name="category"
              value={value}
              disabled={disabled}
              onChange={(event) => {
                const category = event.target.value;
                setValues((current) =>
                  current.map((entry, idx) =>
                    idx === index ? category : entry,
                  ),
                );
              }}
            >
              <option value="">Wybierz kategorię</option>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {categoryLabel(category)}
                </option>
              ))}
            </select>
          </div>
        );
      })}
    </>
  );
}
