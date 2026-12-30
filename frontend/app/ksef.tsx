import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, Link2, RefreshCw } from "lucide-react";
import { api, type Place, showDate } from "./data";
import "./ksef.css";

type Connection = {
  nip: string;
  unit: string;
  canManage: boolean;
  connected: boolean;
  automatic: boolean;
  start: string;
  status: "running" | "queued" | "idle";
  lastSync?: string;
  lastCount: number;
  error: string;
  restaurants: { id: number; name: string }[];
  pending: {
    id: number;
    number: string;
    reference: string;
    issue_date: string | null;
    seller: string;
  }[];
};

type RestaurantSettingsProps = {
  place: Place | undefined;
  notify: (message: string) => void;
};

export function RestaurantSettings({ place, notify }: RestaurantSettingsProps) {
  const [ksefOpen, setKsefOpen] = useState(false);

  return (
    <section className="restaurant-settings">
      <header>
        <p className="caption">{place?.name}</p>
        <h1>
          Ustawienia restauracji<b>.</b>
        </h1>
      </header>
      {place && (
        <details onToggle={(event) => setKsefOpen(event.currentTarget.open)}>
          <summary className="box restaurant-integration-summary">
            <Link2 size={18} aria-hidden="true" />
            <strong>KSeF</strong>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          {ksefOpen && <KsefPanel place={place} notify={notify} />}
        </details>
      )}
    </section>
  );
}

function KsefPanel({
  place,
  notify,
}: {
  place: Place;
  notify: RestaurantSettingsProps["notify"];
}) {
  const [connection, setConnection] = useState<Connection>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirmDisconnect, confirm] = useState(false);
  const tokenInput = useRef<HTMLInputElement>(null);
  const version = useRef(0);

  async function load() {
    const current = ++version.current;
    const value = await api("ksef?place=" + place.id);
    if (version.current === current) setConnection(value);
  }

  useEffect(() => {
    function refresh() {
      if (!document.hidden)
        load().catch((error: Error) => setNotice(error.message));
    }
    refresh();
    const timer = setInterval(refresh, 4000);
    return () => {
      clearInterval(timer);
      version.current++;
    };
  }, [place.id]);

  async function submit(
    action: string,
    data = new FormData(),
    destination = place.id,
  ) {
    if (!destination || busy) return;
    data.set("place", String(destination));
    data.set("action", action);
    setBusy(true);
    setNotice("");
    try {
      await api("ksef", data);
      if (tokenInput.current) tokenInput.current.value = "";
      confirm(false);
      await load();
      notify(
        action === "sync"
          ? "Zlecono pobranie faktur z KSeF."
          : action === "assign"
            ? "Przypisano fakturę."
            : action === "disconnect"
              ? "Odłączono KSeF."
              : "Zapisano ustawienia KSeF.",
      );
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Operacja KSeF nie powiodła się.",
      );
    } finally {
      setBusy(false);
    }
  }

  function settings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit("save", new FormData(event.currentTarget));
  }

  const fetching =
    connection?.status === "running" || connection?.status === "queued";

  return (
    <section className="ksef-panel">
      {notice && (
        <p role="alert" className="warning">
          {notice}
        </p>
      )}
      {!connection ? (
        <p>Ładowanie ustawień KSeF…</p>
      ) : !connection.canManage ? (
        <p className="box">
          {connection.nip
            ? "Ustawieniami KSeF może zarządzać osoba, która ma dostęp do wszystkich restauracji z tym NIP-em."
            : "Dodaj prawidłowy NIP restauracji, aby podłączyć KSeF."}
        </p>
      ) : (
        <>
          <section className="box ksef-connection">
            <div className="row">
              <h2>Połączenie z KSeF</h2>
              <span className="caption">NIP {connection.nip}</span>
            </div>
            <p>
              {connection.connected
                ? "Token zapisany."
                : "Połączenie jest opcjonalne."}{" "}
              Użyj tokena KSeF 2.0 z uprawnieniem przeglądania faktur.
            </p>
            {connection.restaurants.length > 1 && (
              <p className="caption">
                Ustawienia pobierania obowiązują dla wszystkich lokali z tym
                NIP-em.
              </p>
            )}
            <form key={String(connection.connected)} onSubmit={settings}>
              <fieldset disabled={busy || fetching}>
                <label>
                  {connection.connected ? "Nowy token KSeF" : "Token KSeF"}
                  <input
                    ref={tokenInput}
                    name="token"
                    type="password"
                    maxLength={160}
                    autoComplete="new-password"
                    spellCheck={false}
                    required={!connection.connected}
                    placeholder={
                      connection.connected
                        ? "Pozostaw puste, aby zachować obecny token"
                        : ""
                    }
                  />
                </label>
                <div className="pair">
                  <label>
                    Pobieraj od
                    <input
                      type="date"
                      name="start"
                      defaultValue={connection.start}
                      required
                    />
                  </label>
                  <label>
                    IDWew tego lokalu
                    <input
                      name="unit"
                      maxLength={16}
                      defaultValue={connection.unit}
                      placeholder="Opcjonalnie"
                    />
                  </label>
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    name="automatic"
                    value="true"
                    defaultChecked={connection.automatic}
                  />
                  Pobieraj automatycznie co 30 minut
                </label>
                <div className="actions">
                  <button type="submit" className="primary">
                    <Link2 size={17} />{" "}
                    {connection.connected ? "Zapisz ustawienia" : "Połącz KSeF"}
                  </button>
                  {connection.connected && (
                    <button
                      type="button"
                      className="outline"
                      onClick={() => confirm(true)}
                    >
                      Odłącz KSeF
                    </button>
                  )}
                </div>
              </fieldset>
            </form>
            {confirmDisconnect && (
              <div className="warning">
                <p>Odłączyć pobieranie KSeF dla tego NIP-u?</p>
                <div className="actions">
                  <button
                    type="button"
                    className="outline"
                    onClick={() => confirm(false)}
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    className="outline"
                    disabled={busy || fetching}
                    onClick={() => submit("disconnect")}
                  >
                    Odłącz
                  </button>
                </div>
              </div>
            )}
          </section>
          {connection.connected && (
            <section className="box ksef-connection">
              <div className="row">
                <h2>Pobieranie faktur</h2>
                <button
                  type="button"
                  className="outline"
                  disabled={busy || fetching}
                  onClick={() => submit("sync")}
                >
                  <RefreshCw size={17} /> Pobierz teraz
                </button>
              </div>
              <p>
                {fetching
                  ? connection.status === "running"
                    ? "Trwa pobieranie faktur…"
                    : "Pobieranie czeka w kolejce."
                  : connection.lastSync
                    ? "Ostatnie zakończone pobieranie · " +
                      new Date(connection.lastSync).toLocaleString("pl-PL") +
                      " · nowe faktury " +
                      connection.lastCount
                    : "Brak zakończonego pobierania."}
              </p>
              {connection.error && (
                <p role="alert" className="warning">
                  {connection.error}
                </p>
              )}
            </section>
          )}
          {connection.pending.length > 0 && (
            <section className="box ksef-connection">
              <h2>Faktury bez przypisanego lokalu</h2>
              {connection.pending.map((invoice) => (
                <form
                  key={invoice.id}
                  className="ksef-assignment"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    submit("assign", data, Number(data.get("restaurant")));
                  }}
                >
                  <input type="hidden" name="id" value={invoice.id} />
                  <div>
                    <strong>{invoice.reference || invoice.number}</strong>
                    <p className="caption">
                      {[
                        invoice.seller,
                        invoice.issue_date && showDate(invoice.issue_date),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <select
                    name="restaurant"
                    aria-label="Restauracja"
                    defaultValue=""
                    required
                    disabled={busy || fetching}
                  >
                    <option value="">Wybierz restaurację</option>
                    {connection.restaurants.map(({ id, name }) => (
                      <option value={id} key={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <button className="outline" disabled={busy || fetching}>
                    Przypisz
                  </button>
                </form>
              ))}
            </section>
          )}
        </>
      )}
    </section>
  );
}
