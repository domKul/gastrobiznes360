import { useState, type FormEventHandler } from "react";
import { Plus, Trash2 } from "lucide-react";
import { type Invoice } from "./data";
import "./photo-invoice.css";

const emptyRow = () => ({ name: "", qty: "", unit: "", value: "" });
const amount = (value: number | undefined) =>
  value == null ? "" : (value / 100).toFixed(2).replace(".", ",");

export function PhotoInvoiceForm({
  invoice,
  place,
  busy,
  error,
  onSubmit,
}: {
  invoice: Invoice;
  place: number;
  busy: boolean;
  error: React.ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
}) {
  const { info } = invoice;
  const [lines, setLines] = useState(() =>
    info.lines?.length
      ? info.lines.map(({ name, qty, unit, value }) => ({
          name,
          qty,
          unit,
          value: amount(value),
        }))
      : [emptyRow()],
  );

  function update(index: number, patch: Partial<ReturnType<typeof emptyRow>>) {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );
  }

  return (
    <form className="photo-invoice-form" onSubmit={onSubmit}>
      <input type="hidden" name="id" value={invoice.id} />
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <details className="photo-invoice-preview">
        <summary>Pokaż zdjęcie faktury</summary>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/photo-preview?place=${place}&id=${invoice.id}`}
          alt="Zdjęcie faktury do porównania z odczytem"
          loading="lazy"
        />
      </details>
      <div className="photo-invoice-fields">
        <label>
          Numer faktury
          <input
            name="number"
            defaultValue={info.number}
            required
            maxLength={140}
          />
        </label>
        <label>
          Data wystawienia
          <input name="date" type="date" defaultValue={info.date} required />
        </label>
        <label>
          Sprzedawca
          <input
            name="seller"
            defaultValue={info.seller}
            required
            maxLength={140}
          />
        </label>
        <label>
          Rodzaj faktury
          <select
            name="direction"
            defaultValue={
              info.direction === "unknown" ? "" : info.direction || ""
            }
            required
          >
            <option value="">Wybierz rodzaj</option>
            <option value="purchase">Zakupowa</option>
            <option value="sale">Sprzedażowa</option>
          </select>
        </label>
        <label>
          NIP sprzedawcy
          <input
            name="vendor"
            defaultValue={info.vendor}
            inputMode="numeric"
            maxLength={16}
          />
        </label>
        <label>
          NIP nabywcy
          <input
            name="buyer"
            defaultValue={info.buyer}
            inputMode="numeric"
            maxLength={16}
          />
        </label>
      </div>
      <h3>Pozycje faktury</h3>
      {lines.map((line, index) => (
        <div className="photo-invoice-line" key={index}>
          <label>
            Nazwa
            <input
              value={line.name}
              required
              maxLength={240}
              onChange={(event) => update(index, { name: event.target.value })}
            />
          </label>
          <label>
            Ilość
            <input
              value={line.qty}
              inputMode="decimal"
              maxLength={24}
              onChange={(event) => update(index, { qty: event.target.value })}
            />
          </label>
          <label>
            Jednostka
            <input
              value={line.unit}
              maxLength={16}
              onChange={(event) => update(index, { unit: event.target.value })}
            />
          </label>
          <label>
            Wartość netto
            <input
              value={line.value}
              inputMode="decimal"
              required
              onChange={(event) => update(index, { value: event.target.value })}
            />
          </label>
          <button
            type="button"
            className="outline"
            aria-label={`Usuń pozycję ${index + 1}`}
            disabled={lines.length === 1}
            onClick={() =>
              setLines((current) => current.filter((_, i) => i !== index))
            }
          >
            <Trash2 size={17} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="outline"
        disabled={lines.length >= 100}
        onClick={() => setLines((current) => [...current, emptyRow()])}
      >
        <Plus size={16} /> Dodaj pozycję
      </button>
      <label>
        Suma netto z faktury
        <input
          name="expected"
          inputMode="decimal"
          defaultValue={amount(info.expected)}
          required
        />
      </label>
      {error}
      <button type="submit" className="primary" disabled={busy}>
        Zapisz sprawdzone dane
      </button>
    </form>
  );
}
