"use client";
import { useEffect, useRef, useState, FormEvent, ReactNode } from "react";
import {
  CalendarDays,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  ArrowRight,
  Plus,
  Download,
  FileText,
  Utensils,
  Search,
  X,
  Upload,
  Trash2,
  ChevronUp,
  ChartNoAxesCombined,
  ReceiptText,
  BookOpen,
  RotateCcw,
} from "lucide-react";
import {
  Invoice,
  Place,
  Report,
  Span,
  api,
  empty,
  issue,
  invoiceKinds,
  pending,
  states,
  stockKinds,
  summary,
  month,
  money,
  categoryLabel,
  FOOD_CATEGORY,
  ownerLabel,
  showDate,
} from "./data";

import { Charts, StockChart } from "./charts";
import { InvoiceLines } from "./invoice-lines";
import { FoodCosts } from "./food-costs";
import { KsefPanel } from "./ksef";
import { PhotoInvoiceForm } from "./photo-invoice";
import { Recipes } from "./recipes";
import { PurchaseProductList } from "./purchase-product-list";
import { PrintReport, type PrintMode } from "./print-report";

const LOGIN_ANIMATION_MS = 1125;
const REMEMBERED_LOGIN = "gastro:remembered-login";

type Auth = { logged: boolean; setup: boolean; admin?: boolean };
import {
  Mark,
  StartPage,
  Workspace,
  type Screen,
  type Destination,
} from "./workspace";
import { Kitchen, LoginFlames } from "./kitchen";
const fields = [
  ["sales", "Sprzedaż produktów spożywczych"],
  ["opening", "Stan magazynu na początek"],
  ["closing", "Stan magazynu na koniec"],
];
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <div className="row">
          <h2>{title}</h2>
          <button aria-label="Zamknij" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export default function App() {
  const [auth, setAuth] = useState<Auth>(),
    [msg, message] = useState(""),
    [toast, showToast] = useState(""),
    [canCreate, setCanCreate] = useState(false),
    [places, setPlaces] = useState<Place[]>([]),
    [cats, setCats] = useState<string[]>([]);
  const [loginEmail, setLoginEmail] = useState("");
  const [rememberLogin, setRememberLogin] = useState(false);
  const [loginMotion, setLoginMotion] = useState<"idle" | "flame" | "arrived">(
    "idle",
  );
  const [place, select] = useState(0),
    [data, setData] = useState<Report>(empty),
    [span, dates] = useState<Span>(month(new Date()));
  const [screen, view] = useState<Screen>("start"),
    [modal, open] = useState(""),
    [item, pick] = useState(0),
    [query, search] = useState(""),
    [category, filter] = useState(""),
    [documentType, filterType] = useState("all");
  const [drag, dragging] = useState(false),
    [sending, send] = useState(false),
    [live, online] = useState(true),
    [batch, track] = useState(""),
    [importDetails, showImportDetails] = useState(false),
    [loading, load] = useState(true);
  const [recipePlace, setRecipePlace] = useState<number | null>(null);
  const [allPeriods, showAllPeriods] = useState(false);
  const [more, expand] = useState(false),
    [busy, lock] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [usedSelectAll, setUsedSelectAll] = useState(false);
  const [deletion, setDeletion] = useState<{
    ids: number[];
    confirmAll: boolean;
    stockName?: string;
  }>();
  const [confirmAll, setConfirmAll] = useState(false);
  const [printMode, setPrintMode] = useState<PrintMode>();
  const input = useRef<HTMLInputElement>(null),
    invoiceCamera = useRef<HTMLInputElement>(null),
    invoiceCameraPlace = useRef<number>(0),
    seq = useRef(0),
    printing = useRef(false),
    manual = useRef(false),
    promptedStock = useRef(new Set<number>()),
    toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined),
    announcedBatch = useRef("");
  const current = places.find((p) => p.id === place);
  const r = summary(data, span, cats);
  const doc = data.docs.find((d) => d.id === item);
  const run = async (fn: () => Promise<void>) => {
    message("");
    try {
      await fn();
    } catch (e) {
      message((e as Error).message);
    }
  };
  function notify(text: string) {
    clearTimeout(toastTimer.current);
    showToast(text);
    toastTimer.current = setTimeout(() => showToast(""), 2000);
  }
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  function go(s: Screen, c = "") {
    setDeleting(false);
    setSelectedIds([]);
    setUsedSelectAll(false);
    view(s);
    filter(c);
    filterType("all");
    showAllPeriods(false);
    search("");
    expand(false);
    window.scrollTo(0, 0);
  }
  function close() {
    open("");
    message("");
  }
  function exportPdf(mode: PrintMode) {
    close();
    printing.current = true;
    setPrintMode(mode);
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  }
  async function refresh(id: number) {
    const number = ++seq.current;
    const resp: Report = await api("report?place=" + id);
    if (seq.current !== number || printing.current) return;
    if (!manual.current) {
      const latest = resp.docs
        .filter((d) => d.status === "ok")
        .map((d) => d.info.date || "")
        .sort()
        .at(-1);
      const latestStock = resp.docs
        .filter((d) => d.status === "inventory" && d.info.stockAssignment)
        .map((d) => d.info.stockAssignment!)
        .sort((a, b) => b.end.localeCompare(a.end))[0];
      const latestPos = resp.docs
        .filter((d) => d.status === "sales_report")
        .map((d) => d.info.dailySales?.at(-1)?.date ?? "")
        .sort()
        .at(-1);
      const latestDate = latest || latestPos;
      if (latestDate) dates(month(new Date(latestDate + "T12:00")));
      else if (latestStock)
        dates({ start: latestStock.start, end: latestStock.end });
      manual.current = !!(latestDate || latestStock);
    }
    setData(resp);
    online(true);
    load(false);
  }
  function navigate(id: number, destination: Destination) {
    if (sending && id !== place) return;
    if (destination === "recipes") {
      setRecipePlace(id || null);
      if (id && id !== place) choose(id, "recipes");
      else go("recipes");
      return;
    }
    const target = destination === "upload" ? "home" : destination;
    if (id === place) {
      go(target);
      if (id && target !== "start") refresh(id).catch(() => online(false));
    } else {
      choose(id, target);
    }
    if (destination === "upload") open("upload");
  }
  function choose(id: number, target: Screen = "start") {
    seq.current++;
    let savedSpan: Span | undefined;
    if (id) {
      try {
        const value = JSON.parse(
          localStorage.getItem("report-span:" + id) || "null",
        );
        if (
          typeof value?.start === "string" &&
          typeof value?.end === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(value.start) &&
          /^\d{4}-\d{2}-\d{2}$/.test(value.end) &&
          Number.isFinite(Date.parse(value.start)) &&
          Number.isFinite(Date.parse(value.end)) &&
          value.start >= "1900-01-01" &&
          value.end <= "2100-12-31" &&
          value.start <= value.end
        )
          savedSpan = { start: value.start, end: value.end };
      } catch {
        // A saved range is optional.
      }
    }
    manual.current = !!savedSpan;
    load(true);
    setData(empty);
    select(id);
    dates(savedSpan ?? month(new Date()));
    go(target);
    track("");
    showImportDetails(false);
    close();
    if (id) {
      localStorage.setItem("place", String(id));
      refresh(id).catch((e) => {
        online(false);
        message(e.message);
      });
    }
  }
  async function init(id?: number) {
    const result = await api("restaurants");
    setPlaces(result.places);
    setCats(result.categories);
    setCanCreate(!!result.canCreate);
    const prev = Number(localStorage.getItem("place"));
    const next =
      id ||
      result.places.find((p: Place) => p.id === prev)?.id ||
      result.places[0]?.id;
    if (next) choose(next);
    else {
      load(false);
      if (result.canCreate) open("new");
    }
  }
  async function session(f?: FormData) {
    const user = await api("session", f);
    const signedIn = user.logged && f && f.get("action") !== "logout";
    if (signedIn) {
      if (f.get("rememberLogin")) {
        const email = String(f.get("email") ?? "").trim();
        localStorage.setItem(REMEMBERED_LOGIN, email);
        setLoginEmail(email);
      } else {
        localStorage.removeItem(REMEMBERED_LOGIN);
        setLoginEmail("");
      }
    }
    if (
      signedIn &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      localStorage.getItem("kitchen-motion") !== "off"
    ) {
      setLoginMotion("flame");
      try {
        await Promise.all([
          init(),
          new Promise<void>((resolve) =>
            setTimeout(resolve, LOGIN_ANIMATION_MS),
          ),
        ]);
      } finally {
        setAuth(user);
        setLoginMotion("arrived");
      }
      return;
    }
    setLoginMotion("idle");
    setAuth(user);
    if (user.logged) await init();
    else {
      seq.current++;
      select(0);
      setData(empty);
      setPlaces([]);
      close();
    }
  }
  useEffect(() => {
    const remembered = localStorage.getItem(REMEMBERED_LOGIN);
    if (remembered) {
      setLoginEmail(remembered);
      setRememberLogin(true);
    }
    run(() => session());
    const before = () => {
        printing.current = true;
      },
      after = () => {
        printing.current = false;
        setPrintMode(undefined);
      };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  const running = data.docs.filter(pending).length;
  const selectedBatch = batch || data.docs.find(pending)?.batch;
  const jobs = selectedBatch
    ? data.docs.filter((d) => d.batch === selectedBatch)
    : [];
  const done = jobs.filter((d) => !pending(d)).length;
  useEffect(() => {
    if (
      batch &&
      jobs.length &&
      done === jobs.length &&
      announcedBatch.current !== batch
    ) {
      announcedBatch.current = batch;
      notify("Import zakończony · " + done + " dokumentów.");
    }
  }, [batch, done, jobs.length]);
  useEffect(() => {
    if (!place) return;
    const timer = setInterval(
      () => {
        if (!printing.current && !document.hidden)
          refresh(place).catch(() => online(false));
      },
      running || loading ? 1200 : 8000,
    );
    return () => clearInterval(timer);
  }, [place, !!running, loading]);
  useEffect(() => {
    if (!batch || modal || screen === "recipes" || screen === "ksef") return;
    const next = data.docs.find(
      (d) =>
        d.batch === batch &&
        d.status === "inventory" &&
        !d.info.stockAssignment &&
        !promptedStock.current.has(d.id),
    );
    if (next) {
      promptedStock.current.add(next.id);
      pick(next.id);
      open("stockPeriod");
    }
  }, [batch, modal, data.docs, screen]);
  const submit =
    (fn: (f: FormData) => Promise<void>) => (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      f.set("place", String(place));
      const b = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
      if (b?.name) f.set(b.name, b.value);
      lock(true);
      run(() => fn(f)).finally(() => lock(false));
    };
  async function save(action: string, f: FormData) {
    const resp = await api(action, f);
    if (action === "new") await init(resp.id);
    else {
      await refresh(place);
      close();
    }
    const messages: Record<string, string> = {
      new: "Dodano restaurację.",
      stock: "Zapisano inwenturę.",
      period: "Zapisano dane okresu.",
      ignore: "Wykluczono dokument.",
      restore: "Przywrócono dokument.",
      change: "Zatwierdzono fakturę.",
    };
    notify(messages[String(f.get("mode"))] || messages[action]);
  }
  function openInvoiceCamera(restaurant: number) {
    if (sending || !places.some(({ id }) => id === restaurant)) return;
    invoiceCameraPlace.current = restaurant;
    invoiceCamera.current?.click();
  }
  function upload(files: FileList | null, restaurant = place) {
    if (!files?.length || sending || !restaurant) return;
    const f = new FormData();
    f.set("place", String(restaurant));
    Array.from(files).forEach((file) => f.append("files", file));
    send(true);
    open("");
    if (restaurant === place) go("home");
    else choose(restaurant, "home");
    run(async () => {
      const result = await api("upload", f);
      showImportDetails(false);
      track(result.batch);
      notify("Przesłano pliki · " + files.length + ".");
      await refresh(restaurant);
    }).finally(() => send(false));
  }
  const error = msg && (
    <div role="alert" className="warning">
      {msg}
    </div>
  );
  if (!auth) return <main>{error || "Ładowanie…"}</main>;
  if (!auth.logged)
    return (
      <div
        className={loginMotion === "flame" ? "login login-flame" : "login"}
        style={
          {
            "--login-animation": LOGIN_ANIMATION_MS + "ms",
          } as React.CSSProperties
        }
      >
        <div className="poster">
          <Mark />
          <div>
            <h1>
              Biznes od kuchni<span>.</span>
            </h1>
          </div>
          <Kitchen flare={loginMotion === "flame"} />
        </div>
        <form onSubmit={submit(session)} aria-busy={busy}>
          <h2>{auth.setup ? "Utwórz konto" : "Zaloguj się"}</h2>
          <p>
            {auth.setup
              ? "Ustaw dane logowania do prywatnego panelu restauracji."
              : "Wróć do panelu restauracji."}
          </p>
          <input
            type="hidden"
            name="action"
            value={auth.setup ? "create" : "login"}
          />
          <label>
            E-mail
            <input
              type="email"
              name="email"
              required
              autoComplete="username"
              value={loginEmail}
              onChange={(event) => setLoginEmail(event.target.value)}
            />
          </label>
          <label>
            Hasło
            <input
              type="password"
              name="password"
              minLength={auth.setup ? 12 : 1}
              placeholder={auth.setup ? "Minimum 12 znaków" : ""}
              autoComplete={auth.setup ? "new-password" : "current-password"}
              required
            />
          </label>
          <label className="check login-remember">
            <input
              type="checkbox"
              name="rememberLogin"
              checked={rememberLogin}
              onChange={(event) => {
                setRememberLogin(event.target.checked);
                if (!event.target.checked)
                  localStorage.removeItem(REMEMBERED_LOGIN);
              }}
            />
            Zapamiętaj login na tym urządzeniu
          </label>
          {error}
          <button className="primary" disabled={busy}>
            {busy ? "Logowanie…" : auth.setup ? "Utwórz konto" : "Zaloguj się"}{" "}
            <ArrowRight />
          </button>
        </form>
        {loginMotion === "flame" && <LoginFlames />}
      </div>
    );
  const issues = data.docs.filter(issue);
  const count = (s: string) => jobs.filter((d) => d.status === s).length;
  const batchDates = jobs
    .flatMap((d) => (d.info.date ? [d.info.date] : []))
    .sort();
  const outsidePeriod = jobs.filter(
    (d) => d.status === "ok" && !r.visible.includes(d),
  );
  const otherStocks = data.docs.filter(
    (d) =>
      d.status === "inventory" && !r.stocks.some((stock) => stock.id === d.id),
  );
  const lastPurchase = data.docs
    .filter(
      (d) =>
        d.status === "ok" &&
        d.info.direction !== "sale" &&
        d.info.direction !== "unknown",
    )
    .map((d) => d.info.date || "")
    .sort()
    .at(-1);
  const stockRanges = [
    ...new Map(
      data.docs.flatMap((d) => {
        const assignment = d.info.stockAssignment;
        if (d.status !== "inventory" || !assignment) return [];
        const { start, end } = assignment;
        return [[start + "/" + end, { start, end }] as const];
      }),
    ).values(),
  ].sort((a, b) => b.end.localeCompare(a.end));
  const allRegistry = screen === "docs" && allPeriods;
  const missingSales = r.period.sales === undefined;
  const partialPos = r.salesSource === "pos" && r.posDays < r.periodDays;
  const incomplete =
    (!allRegistry &&
      (r.stockIncomplete ||
        (r.unclassifiedSales > 0 && !r.salesSource) ||
        partialPos)) ||
    (allRegistry ? data.docs : r.visible).some((d) => pending(d) || issue(d));
  const list = (
    screen === "home"
      ? r.ok
      : screen === "review"
        ? issues
        : allRegistry
          ? data.docs
          : r.visible
  )
    .filter((d) => {
      const inventory = !!d.info.inventory;
      const pos = !!d.info.dailySales;
      if (screen === "docs" && documentType !== "all") {
        if (
          documentType === "inventory"
            ? !inventory
            : documentType === "pos"
              ? !pos
              : inventory || pos
        )
          return false;
      }
      if (
        screen === "docs" &&
        (documentType === "sale" || documentType === "purchase") &&
        d.info.direction !== documentType
      )
        return false;
      if (category && !d.info.lines?.some((l) => l.category === category))
        return false;
      return [
        d.name,
        d.info.number,
        d.info.seller,
        ...(d.info.lines || []).map((l) => l.name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase());
    })
    .sort((a, b) => (b.info.date || "").localeCompare(a.info.date || ""));
  const selectable = list
    .filter((d) => d.status !== "reading")
    .map((d) => d.id);
  const selected = selectable.filter((id) => selectedIds.includes(id));
  function startDeleting(id?: number) {
    setDeleting(true);
    expand(true);
    setSelectedIds(id === undefined ? [] : [id]);
    setUsedSelectAll(false);
  }
  function reviewDeletion() {
    setDeletion({
      ids: selected,
      confirmAll: usedSelectAll || selected.length === selectable.length,
    });
    setConfirmAll(false);
    open("delete");
  }
  const range = (s: Span) => {
    showAllPeriods(false);
    setSelectedIds([]);
    setUsedSelectAll(false);
    manual.current = true;
    if (place)
      localStorage.setItem(
        "report-span:" + place,
        JSON.stringify({ start: s.start, end: s.end }),
      );
    dates(s);
    close();
  };
  const offset = (n: number) =>
    range(month(new Date(span.start + "T12:00"), n));
  const fileCount = data.docs.filter(
    (d) =>
      d.status === "ok" &&
      d.info.direction !== "sale" &&
      d.info.direction !== "unknown",
  ).length;
  const partial = r.visible.filter(issue).length;
  const documentScreen =
    screen !== "start" && screen !== "recipes" && screen !== "ksef";
  const title =
    screen === "home"
      ? "Food cost"
      : screen === "docs"
        ? "Faktury"
        : "Do sprawdzenia";
  const selectFile = (
    <>
      <input
        type="file"
        ref={input}
        hidden
        multiple
        accept=".pdf,.xml,.xlsx,.csv,.zip,.jpg,.jpeg,.png,.webp,.heic,.heif"
        onChange={(e) => {
          upload(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        type="file"
        ref={invoiceCamera}
        aria-label="Aparat do zdjęć faktur"
        hidden
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          upload(e.target.files, invoiceCameraPlace.current);
          invoiceCameraPlace.current = 0;
          e.target.value = "";
        }}
      />
    </>
  );
  return (
    <div
      className={
        loginMotion === "arrived" ? "app-shell login-arrived" : "app-shell"
      }
      onDragOver={(e) => {
        e.preventDefault();
        if (!modal && place && screen !== "recipes" && screen !== "ksef")
          dragging(true);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragging(false);
        if (!modal && screen !== "recipes" && screen !== "ksef")
          upload(e.dataTransfer.files);
      }}
    >
      <Workspace
        account={() => open("account")}
        places={places}
        current={current}
        globalRecipes={screen === "recipes" && recipePlace === null}
        screen={screen}
        issues={issues.length}
        sending={sending}
        select={navigate}
        create={canCreate ? () => open("new") : undefined}
        logout={() => {
          const f = new FormData();
          f.set("action", "logout");
          run(() => session(f));
        }}
      >
        <main className="wrap">
          {!modal && error}
          {!live && (
            <div className="warning">
              Utracono połączenie. Widoczne dane mogą być nieaktualne. Ponawiam
              połączenie…
            </div>
          )}
          {selectFile}
          {drag && (
            <div className="drop" onDragLeave={() => dragging(false)}>
              <Upload />
              Upuść dokumenty dla restauracji {current?.name}
            </div>
          )}
          {screen === "start" ? (
            <>
              {places.length > 0 && (
                <button
                  type="button"
                  className="primary invoice-camera home-invoice-camera"
                  disabled={sending}
                  onClick={() =>
                    places.length === 1
                      ? openInvoiceCamera(places[0].id)
                      : open("camera-place")
                  }
                >
                  <Camera size={20} /> Zrób zdjęcie faktury
                </button>
              )}
              <StartPage />
            </>
          ) : screen === "ksef" ? (
            <KsefPanel
              key={place}
              place={current}
              back={() => go("docs")}
              notify={notify}
            />
          ) : screen === "recipes" ? (
            <Recipes
              key={recipePlace ?? "library"}
              restaurant={recipePlace}
              places={places}
              notify={notify}
            />
          ) : (
            <div className="top">
              <div>
                <div className="over">
                  <i className={live ? "online" : ""} />
                  {live ? "Na żywo" : "Offline"} <span> / </span>{" "}
                  {current?.name}
                </div>
                <h1>
                  {title}
                  <b>.</b>
                </h1>
              </div>
              <div className="actions tools">
                {screen !== "review" && (
                  <>
                    <div className="calendar">
                      <button
                        aria-label="Poprzedni miesiąc"
                        onClick={() => offset(-1)}
                      >
                        <ChevronLeft />
                      </button>
                      <button onClick={() => open("dates")}>
                        <CalendarDays />
                        {showDate(span.start)} – {showDate(span.end)}
                      </button>
                      <button
                        aria-label="Następny miesiąc"
                        onClick={() => offset(1)}
                      >
                        <ChevronRight />
                      </button>
                    </div>
                    <button
                      className="outline"
                      onClick={() =>
                        screen === "home" ? open("pdf") : exportPdf("register")
                      }
                    >
                      <Download />
                      PDF
                    </button>
                  </>
                )}
                <button
                  className="primary"
                  disabled={!place || sending}
                  onClick={() => open("upload")}
                >
                  <Plus />
                  Dodaj faktury
                </button>
              </div>
            </div>
          )}
          {documentScreen &&
            jobs.length > 0 &&
            done === jobs.length &&
            !importDetails && (
              <button
                type="button"
                className="outline import-results"
                onClick={() => showImportDetails(true)}
              >
                Wyniki ostatniego importu
              </button>
            )}
          {documentScreen &&
            (sending ||
              (jobs.length > 0 && (done !== jobs.length || importDetails))) && (
              <div className="progress">
                <div className="row">
                  <strong>
                    {sending
                      ? "Przesyłanie dokumentów…"
                      : "Import " + done + " / " + jobs.length}
                  </strong>
                  <span>
                    Rozliczone {count("ok")} · Już w rejestrze{" "}
                    {count("duplicate")} · Do sprawdzenia{" "}
                    {jobs.filter(issue).length} · Inwentury {count("inventory")}
                  </span>
                  {!sending && done === jobs.length && (
                    <button
                      aria-label="Zamknij postęp"
                      onClick={() => showImportDetails(false)}
                    >
                      <X />
                    </button>
                  )}
                </div>
                {count("duplicate") > 0 && (
                  <p>
                    Dokumenty już w rejestrze zostały rozliczone przy
                    wcześniejszym imporcie lub czekają tam na sprawdzenie.
                  </p>
                )}
                {outsidePeriod.length > 0 && (
                  <p>
                    {outsidePeriod.length} rozliczonych faktur jest poza
                    wyświetlanym okresem.{" "}
                    <button
                      onClick={() =>
                        range({
                          start: batchDates[0],
                          end: batchDates[batchDates.length - 1],
                        })
                      }
                    >
                      Pokaż zakres dat z paczki
                    </button>
                  </p>
                )}
                {done > 0 && (
                  <details>
                    <summary>Wyniki importu według dokumentu</summary>
                    <ul>
                      {jobs
                        .filter((d) => !pending(d))
                        .map((d) => (
                          <li key={d.id}>
                            <button
                              onClick={() => {
                                pick(d.id);
                                open("doc");
                              }}
                            >
                              {d.info.number || d.name}
                            </button>
                            {" · "}
                            {states[d.status]}
                            {d.reason ? " · " + d.reason : ""}
                          </li>
                        ))}
                    </ul>
                  </details>
                )}
                {jobs
                  .filter((d) => d.status === "inventory")
                  .map((d) => (
                    <button
                      type="button"
                      key={d.id}
                      onClick={() => {
                        pick(d.id);
                        open("stockPeriod");
                      }}
                    >
                      Rozlicz inwenturę · {d.name}
                    </button>
                  ))}
                <progress
                  max={jobs.length || 1}
                  value={sending ? undefined : done}
                />
              </div>
            )}
          {!documentScreen ? null : loading ? (
            <p>Ładowanie dokumentów…</p>
          ) : !place ? null : (
            <>
              {screen === "home" && (
                <>
                  <div className="hero">
                    <div className="heroArt" />
                    <div className="heroText">
                      <div className="eyebrow">
                        <ReceiptText />
                        Zakupy netto
                      </div>
                      <div className="amount">
                        {money(r.total).replace(" zł", "")} <small>zł</small>
                      </div>
                      <div className="tags">
                        <span>Rozliczone faktury · {r.ok.length}</span>
                        {incomplete && (
                          <button
                            onClick={() =>
                              r.stockIncomplete
                                ? open("period")
                                : partialPos
                                  ? open("pos-upload")
                                  : go("review")
                            }
                          >
                            Wynik częściowy {partial > 0 && <ArrowUpRight />}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="cost">
                      <div className="eyebrow">
                        <Utensils />
                        Rzeczywisty food cost
                      </div>
                      <strong>
                        {r.ratio === null
                          ? "—"
                          : r.ratio.toLocaleString("pl-PL", {
                              maximumFractionDigits: 2,
                            })}
                        {r.ratio !== null && <small> %</small>}
                      </strong>
                      <button
                        onClick={() =>
                          open(missingSales ? "pos-upload" : "period")
                        }
                      >
                        {missingSales
                          ? "Dodaj raport sprzedaży"
                          : r.ratio === null
                            ? "Uzupełnij dane"
                            : "Szczegóły obliczeń"}
                        <ArrowUpRight />
                      </button>
                    </div>
                  </div>
                  <div className="metrics">
                    <div>
                      <span>Zakupy spożywcze</span>
                      <strong>{money(r.food)}</strong>
                      <button
                        type="button"
                        className="product-list-link"
                        onClick={() => {
                          go("docs", FOOD_CATEGORY);
                          filterType("purchase");
                        }}
                      >
                        Pokaż produkty <ArrowRight size={14} />
                      </button>
                    </div>
                    <div>
                      <span>Pozostałe zakupy</span>
                      <strong>{money(r.total - r.food)}</strong>
                    </div>
                    <div>
                      <span>Sprzedaż produktów spożywczych</span>
                      <strong>{money(r.period.sales)}</strong>
                      {r.salesSource === "invoices" && (
                        <small>Z faktur sprzedażowych</small>
                      )}
                      {r.salesSource === "pos" && (
                        <small>
                          Z raportu POS · {r.posDays} z {r.periodDays} dni
                        </small>
                      )}
                      {missingSales && <small>Brak danych o sprzedaży</small>}
                    </div>
                    <div>
                      <span>
                        Koszty spożywcze
                        {Number.isFinite(r.used) ? "" : " z faktur"}
                      </span>
                      <strong>
                        {money(Number.isFinite(r.used) ? r.used : r.food)}
                      </strong>
                    </div>
                    <button className="outline" onClick={() => open("period")}>
                      <BookOpen />
                      Dane okresu
                    </button>
                  </div>
                  {!r.ok.length ? (
                    <div className="box empty">
                      <h2>Brak rozliczonych faktur w tym okresie</h2>
                      <p>
                        {fileCount
                          ? "Faktury wchodzą do raportu według daty wystawienia. W tym zakresie zakupy z faktur wynoszą 0 zł."
                          : "Dodaj faktury, aby zobaczyć zakupy w raporcie."}
                      </p>
                      <div className="actions">
                        {lastPurchase && (
                          <button
                            className="primary"
                            onClick={() =>
                              range(month(new Date(lastPurchase + "T12:00")))
                            }
                          >
                            Pokaż ostatni miesiąc z fakturami
                          </button>
                        )}
                        <button
                          className="outline"
                          onClick={() => open("upload")}
                        >
                          Dodaj pliki
                        </button>
                      </div>
                    </div>
                  ) : (
                    <Charts report={r} choose={(name) => go("docs", name)} />
                  )}
                  <div className="cost-overview">
                    <FoodCosts report={r} span={span} />
                  </div>
                  <section className="box reconciliation-status">
                    <h2>Kompletność rozliczenia</h2>
                    <p>
                      Sprzedaż netto z faktur:{" "}
                      <strong>{money(r.salesTotal)}</strong> ·{" "}
                      {r.salesInvoices.length} dokumentów.
                    </p>
                    <ul>
                      {(r.period.opening === undefined ||
                        r.period.closing === undefined) && (
                        <li>
                          Brakuje{" "}
                          {r.period.opening === undefined &&
                          r.period.closing === undefined
                            ? "obu stanów magazynu"
                            : r.period.opening === undefined
                              ? "stanu początkowego"
                              : "stanu końcowego"}
                          .
                        </li>
                      )}
                      {r.stockIncomplete && (
                        <li>
                          W inwenturze brakuje wyceny części produktów
                          spożywczych.
                        </li>
                      )}
                      {r.unclassifiedSales > 0 && (
                        <li>
                          Pozycje sprzedaży bez kategorii: {r.unclassifiedSales}
                          .{" "}
                          <button
                            type="button"
                            onClick={() => {
                              go("docs");
                              filterType("sale");
                            }}
                          >
                            Pokaż sprzedaż
                          </button>
                        </li>
                      )}
                      {partial > 0 && (
                        <li>
                          {partial} dokumentów oczekuje na sprawdzenie.{" "}
                          <button type="button" onClick={() => go("review")}>
                            Do sprawdzenia
                          </button>
                        </li>
                      )}
                      {partialPos && (
                        <li>
                          Raport POS podaje sprzedaż dla {r.posDays} z{" "}
                          {r.periodDays} dni wybranego okresu.
                        </li>
                      )}
                      {(!r.salesSource || r.salesSource === "invoices") && (
                        <li>
                          Dodaj raport POS, aby uwzględnić sprzedaż z kasy.
                        </li>
                      )}
                    </ul>
                    <button
                      className="outline"
                      type="button"
                      onClick={() => open("pos-upload")}
                    >
                      Dodaj raport POS
                    </button>
                    {!!r.salesInvoices.length && (
                      <button
                        className="outline"
                        type="button"
                        onClick={() => {
                          go("docs");
                          filterType("sale");
                        }}
                      >
                        Faktury sprzedażowe
                      </button>
                    )}
                  </section>
                  <details className="box stock-panel">
                    <summary className="outline">
                      <BookOpen size={19} />
                      Stany magazynu
                      <ChevronDown size={18} />
                    </summary>
                    <div className="stock-panel-content">
                      <StockChart report={r} />
                      {!!otherStocks.length && (
                        <section className="stock-register">
                          <h2>Inwentury do przypisania i z innych okresów</h2>
                          {otherStocks.map((stock) => {
                            const assignment = stock.info.stockAssignment;
                            return (
                              <div key={stock.id} className="stock-entry">
                                <div>
                                  <strong>{stock.name}</strong>
                                  <small>
                                    {assignment
                                      ? showDate(assignment.start) +
                                        " – " +
                                        showDate(assignment.end)
                                      : "Bez przypisanego okresu"}{" "}
                                    · {money(stock.info.stockTotals?.total)}{" "}
                                    netto
                                  </small>
                                </div>
                                <div className="stock-entry-actions">
                                  {assignment ? (
                                    <button
                                      type="button"
                                      className="outline"
                                      onClick={() => range(assignment)}
                                    >
                                      Pokaż okres
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className="outline"
                                      onClick={() => {
                                        pick(stock.id);
                                        open("stockPeriod");
                                      }}
                                    >
                                      Przypisz do okresu
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="outline stock-remove"
                                    aria-label={"Usuń inwenturę " + stock.name}
                                    onClick={() => {
                                      setDeletion({
                                        ids: [stock.id],
                                        confirmAll: false,
                                        stockName: stock.name,
                                      });
                                      open("delete");
                                    }}
                                  >
                                    <Trash2 size={16} /> Usuń
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </section>
                      )}
                    </div>
                  </details>
                </>
              )}
              <section className="box tablebox">
                <div className="row">
                  <div>
                    <h2>
                      {screen === "home"
                        ? "Ostatnie faktury"
                        : screen === "review"
                          ? "Wszystkie okresy"
                          : "Rejestr faktur"}
                    </h2>
                    <p className="caption">{ownerLabel(current)}</p>
                    <p className="caption">
                      {screen === "review"
                        ? "Wyłączone z obliczeń do wyjaśnienia"
                        : list.length +
                          " dokumentów" +
                          (allRegistry
                            ? " · wszystkie okresy"
                            : " · " +
                              (fileCount - r.ok.length) +
                              " rozliczonych poza okresem")}
                    </p>
                  </div>
                  {screen === "home" ? (
                    <button onClick={() => go("docs")}>
                      Zobacz wszystkie <ArrowRight />
                    </button>
                  ) : (
                    <div className="actions">
                      {screen === "docs" && (
                        <button
                          className="outline"
                          type="button"
                          onClick={() => go("ksef")}
                        >
                          KSeF
                        </button>
                      )}
                      <label className="search">
                        <Search />
                        <input
                          placeholder="Nazwa pliku, produkt, dostawca…"
                          value={query}
                          onChange={(e) => {
                            search(e.target.value);
                            setSelectedIds([]);
                            setUsedSelectAll(false);
                          }}
                        />
                      </label>
                      {screen === "docs" && (
                        <label className="check all-periods-filter">
                          <input
                            type="checkbox"
                            checked={allPeriods}
                            onChange={(e) => {
                              showAllPeriods(e.target.checked);
                              setSelectedIds([]);
                              setUsedSelectAll(false);
                            }}
                          />
                          Wszystkie okresy
                        </label>
                      )}
                      {screen === "docs" && (
                        <select
                          aria-label="Rodzaj dokumentu"
                          value={documentType}
                          onChange={(e) => {
                            filterType(e.target.value);
                            if (
                              e.target.value === "inventory" ||
                              e.target.value === "pos"
                            )
                              filter("");
                            setSelectedIds([]);
                            setUsedSelectAll(false);
                          }}
                        >
                          <option value="all">Wszystkie dokumenty</option>
                          <option value="invoice">Faktury</option>
                          <option value="purchase">Faktury zakupowe</option>
                          <option value="sale">Faktury sprzedażowe</option>
                          <option value="inventory">Inwentury</option>
                          <option value="pos">Raporty sprzedaży POS</option>
                        </select>
                      )}
                      <select
                        aria-label="Kategoria"
                        disabled={
                          screen === "docs" &&
                          (documentType === "inventory" ||
                            documentType === "pos")
                        }
                        value={category}
                        onChange={(e) => {
                          filter(e.target.value);
                          setSelectedIds([]);
                          setUsedSelectAll(false);
                        }}
                      >
                        <option value="">Wszystkie kategorie</option>
                        {cats.map((c) => (
                          <option key={c} value={c}>
                            {categoryLabel(c)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                {screen !== "home" && (
                  <div className="actions document-actions">
                    {deleting ? (
                      <>
                        <button
                          className="outline"
                          disabled={!selectable.length}
                          onClick={() => {
                            setSelectedIds(selectable);
                            setUsedSelectAll(true);
                          }}
                        >
                          Zaznacz wszystko ({selectable.length})
                        </button>
                        <button
                          className="outline"
                          onClick={() => {
                            setSelectedIds([]);
                            setUsedSelectAll(false);
                          }}
                        >
                          Odznacz wszystko
                        </button>
                        <button
                          className="primary"
                          disabled={!selected.length}
                          onClick={reviewDeletion}
                        >
                          Usuń zaznaczone ({selected.length})
                        </button>
                        <button
                          className="outline"
                          onClick={() => setDeleting(false)}
                        >
                          Anuluj
                        </button>
                        <p>
                          {allRegistry
                            ? "Zaznaczanie obejmuje wszystkie okresy i uwzględnia pozostałe filtry."
                            : "Zaznaczanie obejmuje bieżący widok. W Fakturach możesz włączyć Wszystkie okresy."}
                        </p>
                      </>
                    ) : (
                      <button
                        className="outline delete-document"
                        onClick={() => startDeleting()}
                      >
                        <Trash2 size={16} /> Usuń
                      </button>
                    )}
                  </div>
                )}
                {screen === "docs" &&
                  category &&
                  documentType !== "sale" &&
                  documentType !== "inventory" &&
                  documentType !== "pos" &&
                  !deleting && (
                    <PurchaseProductList
                      key={category}
                      category={category}
                      invoices={list}
                      query={query}
                      openInvoice={(id) => {
                        pick(id);
                        open("doc");
                      }}
                    />
                  )}
                {category && (
                  <p>
                    Rozliczone pozycje · {categoryLabel(category)} ·{" "}
                    {money(
                      list
                        .filter((d) => d.status === "ok")
                        .flatMap((d) => d.info.lines || [])
                        .filter((l) => l.category === category)
                        .reduce((s, l) => s + l.value, 0),
                    )}
                  </p>
                )}
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {deleting && (
                          <th className="document-actions">Wybór</th>
                        )}
                        <th>Dokument / Dostawca</th>
                        <th>Wystawiono</th>
                        <th>Status</th>
                        <th>{category ? "W kategorii" : "Netto"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((d, i) => (
                        <tr
                          className={
                            i >= (screen === "home" ? 5 : 40) && !more
                              ? "extra"
                              : ""
                          }
                          key={d.id}
                          onClick={() => {
                            if (deleting) return;
                            pick(d.id);
                            open("doc");
                          }}
                        >
                          {deleting && (
                            <td className="document-actions">
                              <input
                                type="checkbox"
                                disabled={d.status === "reading"}
                                aria-label={
                                  "Zaznacz " + (d.info.number || d.name)
                                }
                                checked={
                                  d.status !== "reading" &&
                                  selectedIds.includes(d.id)
                                }
                                onChange={(e) =>
                                  setSelectedIds(
                                    e.target.checked
                                      ? [...selectedIds, d.id]
                                      : selectedIds.filter((id) => id !== d.id),
                                  )
                                }
                              />
                            </td>
                          )}
                          <td>
                            <button disabled={deleting}>
                              {d.info.number || d.name}
                            </button>
                            <small>
                              {d.info.stockAssignment
                                ? stockKinds[d.info.stockAssignment.kind] +
                                  " · " +
                                  showDate(d.info.stockAssignment.start) +
                                  " – " +
                                  showDate(d.info.stockAssignment.end)
                                : d.info.seller || d.reason}
                            </small>
                            {issue(d) && d.info.seller && (
                              <small className="reason">{d.reason}</small>
                            )}
                          </td>
                          <td>{d.info.date ? showDate(d.info.date) : "—"}</td>
                          <td>
                            {d.info.direction && (
                              <small>{invoiceKinds[d.info.direction]}</small>
                            )}
                            <span className={"chip " + d.status}>
                              {states[d.status]}
                            </span>
                          </td>
                          <td>
                            {money(
                              category
                                ? d.info.lines
                                    ?.filter((l) => l.category === category)
                                    .reduce((s, l) => s + l.value, 0)
                                : (d.info.stockTotals?.total ?? d.info.total),
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!list.length && (
                  <p>
                    {screen === "review"
                      ? "Brak dokumentów do sprawdzenia."
                      : documentType === "inventory"
                        ? "Brak pasujących inwentur."
                        : "Brak pasujących dokumentów."}
                  </p>
                )}
                {screen !== "home" && list.length > 40 && (
                  <button className="more" onClick={() => expand(!more)}>
                    {more ? "Zwiń" : "Pokaż pozostałe " + (list.length - 40)}
                    {more ? <ChevronUp /> : <ChevronDown />}
                  </button>
                )}
              </section>
            </>
          )}
        </main>
      </Workspace>
      {current && documentScreen && (
        <PrintReport
          mode={printMode || (screen === "home" ? "summary" : "register")}
          place={current}
          span={span}
          allPeriods={allRegistry || screen === "review"}
          report={r}
          documents={
            screen === "home"
              ? r.visible
                  .slice()
                  .sort((a, b) =>
                    (a.info.date || "").localeCompare(b.info.date || ""),
                  )
              : list
          }
          category={category}
          filter={[
            category && categoryLabel(category),
            documentType === "inventory"
              ? "Inwentury"
              : documentType === "invoice"
                ? "Faktury"
                : documentType === "purchase"
                  ? "Faktury zakupowe"
                  : documentType === "sale"
                    ? "Faktury sprzedażowe"
                    : "",
            query.trim(),
          ]
            .filter(Boolean)
            .join(" · ")}
          incomplete={incomplete}
        />
      )}
      <div className="activity-toast-region" role="status" aria-live="polite">
        {toast && <span className="activity-toast">{toast}</span>}
      </div>
      {modal === "account" && (
        <Modal title="Moje konto" close={close}>
          {auth.admin && <a href="/admin/">Panel administratora</a>}
          <form
            onSubmit={submit(async (f) => {
              await api("password", f);
              close();
              notify("Hasło zostało zmienione.");
            })}
          >
            <label>
              Obecne hasło
              <input
                type="password"
                autoComplete="current-password"
                name="old"
                required
              />
            </label>
            <label>
              Nowe hasło
              <input
                type="password"
                autoComplete="new-password"
                name="password"
                minLength={10}
                required
              />
            </label>
            <label>
              Powtórz nowe hasło
              <input
                type="password"
                autoComplete="new-password"
                name="repeat"
                required
              />
            </label>
            {error}
            <button className="primary" disabled={busy}>
              Zmień hasło
            </button>
          </form>
        </Modal>
      )}
      {modal === "delete" && deletion && (
        <Modal
          title={
            deletion.stockName
              ? "Trwale usunąć inwenturę?"
              : "Trwale usunąć zaznaczone dokumenty?"
          }
          close={close}
        >
          {deletion.stockName ? (
            <p>
              {deletion.stockName} · {current?.name}. Raport przypisanego okresu
              przeliczy się po usunięciu.
            </p>
          ) : (
            <p>
              Restauracja {current?.name}. Liczba dokumentów do trwałego
              usunięcia: {deletion.ids.length}.
            </p>
          )}
          <form
            onSubmit={submit(async (f) => {
              if (deletion.confirmAll && !confirmAll) return;
              f.set("ids", JSON.stringify(deletion.ids));
              await api("delete", f);
              setDeleting(false);
              setSelectedIds([]);
              close();
              await refresh(place);
              notify(
                deletion.stockName
                  ? "Usunięto inwenturę."
                  : "Usunięto trwale dokumenty (" + deletion.ids.length + ").",
              );
            })}
          >
            {deletion.confirmAll && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={confirmAll}
                  onChange={(e) => setConfirmAll(e.target.checked)}
                  required
                />
                Potwierdzam trwałe usunięcie wszystkich zaznaczonych dokumentów.
              </label>
            )}
            {error}
            <button
              type="button"
              className="outline"
              disabled={busy}
              onClick={close}
            >
              Anuluj
            </button>
            <button
              className="primary"
              disabled={busy || (deletion.confirmAll && !confirmAll)}
            >
              Usuń trwale
            </button>
          </form>
        </Modal>
      )}
      {modal === "pdf" && (
        <Modal title="Raport PDF" close={close}>
          <p>
            {current?.name} · {showDate(span.start)} – {showDate(span.end)}
          </p>
          <button className="primary" onClick={() => exportPdf("summary")}>
            <ChartNoAxesCombined />
            Podsumowanie wydatków
          </button>
          <button className="outline" onClick={() => exportPdf("details")}>
            <FileText />
            Pełny raport z pozycjami faktur
          </button>
          <p>
            W oknie drukowania wybierz „Zapisz jako PDF”.{" "}
            {incomplete ? "Raport będzie oznaczony jako częściowy." : ""}
          </p>
        </Modal>
      )}
      {modal === "new" && (
        <Modal title="Dodaj restaurację" close={close}>
          <form onSubmit={submit((f) => save("new", f))}>
            <label>
              Nazwa restauracji
              <input name="name" required maxLength={100} />
            </label>
            <label>
              NIP nabywcy
              <input
                name="nip"
                inputMode="numeric"
                pattern="[0-9]{10}"
                placeholder="10 cyfr"
              />
            </label>
            <p>Bez NIP-u przypisanie faktur wymaga potwierdzenia.</p>
            {error}
            <button disabled={busy} className="primary">
              Zapisz restaurację
            </button>
          </form>
        </Modal>
      )}
      {modal === "pos-upload" && (
        <Modal title="Dodaj raport sprzedaży POS" close={close}>
          <p>Wybierz dzienny raport CSV lub XLSX dla {current?.name}.</p>
          <p>
            Użyj kolumn „Data sprzedaży” i „Sprzedaż netto produktów
            spożywczych”. Wpisz jedną kwotę na dzień, także 0 zł w dni bez
            sprzedaży.
          </p>
          <button className="primary" onClick={() => input.current?.click()}>
            <Upload size={19} /> Wybierz plik
          </button>
        </Modal>
      )}
      {modal === "camera-place" && (
        <Modal title="Wybierz restaurację" close={close}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const restaurant = new FormData(event.currentTarget).get(
                "restaurant",
              );
              openInvoiceCamera(Number(restaurant));
            }}
          >
            <label>
              Restauracja
              <select name="restaurant" defaultValue={place} required>
                <option value="">Wybierz restaurację</option>
                {places.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="primary" disabled={sending}>
              <Camera size={19} /> Otwórz aparat
            </button>
          </form>
        </Modal>
      )}
      {modal === "upload" && (
        <Modal title="Dodaj faktury" close={close}>
          <p>{current?.name} · do 250 dokumentów naraz</p>
          <button
            className="picker"
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              upload(e.dataTransfer.files);
            }}
          >
            <Upload size={30} />
            Wybierz lub upuść pliki
            <small>PDF i XML KSeF, XLSX, CSV, ZIP i zdjęcia faktur</small>
          </button>
          <button
            type="button"
            className="outline invoice-camera"
            onClick={() => openInvoiceCamera(place)}
          >
            <Camera size={19} /> Zrób zdjęcie faktury
          </button>
          <p>Po odczycie zdjęcia sprawdź pozycje i kwoty w „Do sprawdzenia”.</p>
          <p>
            Do 15 MB na plik i 100 MB łącznie. Skoroszyt może zawierać wiele
            arkuszy. W każdym umieść pozycje jednej faktury z kolumnami „Data”,
            „Nr faktury”, „Nazwa” i „Wartość netto”.
          </p>
          <p>
            Możesz tu dodać także inwenturę XLSX lub raport sprzedaży POS. Po
            odczycie inwentury wybierz rodzaj spisu.
          </p>
        </Modal>
      )}
      {modal === "dates" && (
        <Modal title="Okres raportu" close={close}>
          <form
            onSubmit={submit(async (f) => {
              const start = String(f.get("start")),
                end = String(f.get("end"));
              if (start > end || start < "1900-01-01" || end > "2100-12-31")
                throw Error("Sprawdź zakres i kolejność dat.");
              range({ start, end });
            })}
          >
            <div className="pair">
              <label>
                Od
                <input
                  type="date"
                  name="start"
                  required
                  defaultValue={span.start}
                />
              </label>
              <label>
                Do
                <input
                  type="date"
                  name="end"
                  required
                  defaultValue={span.end}
                />
              </label>
            </div>
            <div className="actions">
              <button
                type="button"
                className="outline"
                onClick={() => range(month(new Date()))}
              >
                Ten miesiąc
              </button>
              <button
                type="button"
                className="outline"
                onClick={() => range(month(new Date(), -1))}
              >
                Poprzedni
              </button>
            </div>
            {error}
            <button disabled={busy} className="primary">
              Pokaż raport
            </button>
          </form>
          {!!stockRanges.length && (
            <>
              <p>Okresy przypisanych inwentur</p>
              <div className="actions">
                {stockRanges.map((entry) => (
                  <button
                    type="button"
                    className="outline"
                    key={entry.start + entry.end}
                    onClick={() => range(entry)}
                  >
                    {showDate(entry.start)} – {showDate(entry.end)}
                  </button>
                ))}
              </div>
            </>
          )}
          <p>Miesiące z fakturami</p>
          <div className="actions">
            {Array.from(
              new Set(
                data.docs.map((d) => d.info.date?.slice(0, 7)).filter(Boolean),
              ),
            )
              .sort()
              .reverse()
              .map((v) => (
                <button
                  key={v}
                  className="outline"
                  onClick={() => range(month(new Date(v + "-01T12:00")))}
                >
                  {v}
                </button>
              ))}
          </div>
        </Modal>
      )}
      {modal === "stockPeriod" && doc?.info.stockTotals && (
        <Modal title="Rodzaj inwentury" close={close}>
          <p>
            {doc.name} · {current?.name}
          </p>
          <p>
            Wartość spisu {money(doc.info.stockTotals.total)} · Spożywcze{" "}
            {money(doc.info.stockTotals.food)}
          </p>
          {doc.info.stockTotals.missing > 0 && (
            <p className="warning">
              Pozycje bez wyceny ({doc.info.stockTotals.missing}) pominięto w
              sumie.
            </p>
          )}
          <form
            onSubmit={submit(async (f) => {
              f.set("id", String(doc.id));
              await save("stock", f);
              range({
                start: String(f.get("start")),
                end: String(f.get("end")),
              });
            })}
          >
            <div className="pair">
              <label>
                Okres od
                <input
                  type="date"
                  name="start"
                  defaultValue={doc.info.stockAssignment?.start ?? span.start}
                  required
                />
              </label>
              <label>
                Okres do
                <input
                  type="date"
                  name="end"
                  defaultValue={doc.info.stockAssignment?.end ?? span.end}
                  required
                />
              </label>
            </div>
            <label>
              Rodzaj spisu
              <select
                name="kind"
                required
                defaultValue={doc.info.stockAssignment?.kind || ""}
              >
                <option value="" disabled>
                  Wybierz rodzaj
                </option>
                {Object.entries(stockKinds).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <p>Spis śródokresowy jest widoczny w historii okresu.</p>
            {error}
            <button className="primary" disabled={busy}>
              Zapisz inwenturę
            </button>
          </form>
        </Modal>
      )}
      {modal === "period" && (
        <Modal title="Sprzedaż i magazyn" close={close}>
          <p>
            {current?.name} · {showDate(span.start)} – {showDate(span.end)}
            <br />
            Kwoty netto w złotych dla produktów spożywczych.
          </p>
          {r.stocks.map((stock) => (
            <p key={stock.id}>
              {stockKinds[stock.info.stockAssignment!.kind]} · {stock.name} ·{" "}
              {money(stock.info.stockTotals?.total)} łącznie · spożywcze{" "}
              {money(stock.info.stockTotals?.food)}
            </p>
          ))}
          {r.stockIncomplete && (
            <p className="warning">
              Wynik częściowy. W spisie brakuje wyceny części pozycji
              spożywczych.
            </p>
          )}
          <form onSubmit={submit((f) => save("period", f))}>
            <input type="hidden" name="start" value={span.start} />
            <input type="hidden" name="end" value={span.end} />
            {fields.map(([name, t]) =>
              (name === "opening" || name === "closing") &&
              r.stockByBoundary[name] ? (
                <div key={name}>
                  <p>
                    {t} · {money(r.period[name])} z inwentury
                  </p>
                  <input
                    type="hidden"
                    name={name}
                    value={
                      r.manualPeriod[name] === undefined
                        ? ""
                        : (r.manualPeriod[name] / 100).toFixed(2)
                    }
                  />
                </div>
              ) : (
                <label key={name}>
                  {t}
                  <input
                    name={name}
                    inputMode="decimal"
                    pattern="[0-9]+([.,][0-9]{1,2})?"
                    placeholder={
                      name === "sales" && r.salesSource === "invoices"
                        ? money(r.period.sales) + " z faktur"
                        : "Brak danych"
                    }
                    defaultValue={
                      r.manualPeriod[name] === undefined
                        ? ""
                        : (r.manualPeriod[name] / 100)
                            .toFixed(2)
                            .replace(".", ",")
                    }
                  />
                </label>
              ),
            )}
            <p>
              Pole sprzedaży można uzupełnić pełną kwotą z kasy lub POS. Food
              cost to koszty spożywcze podzielone przez sprzedaż produktów
              spożywczych. Koszt liczymy jako stan początkowy plus zakupy minus
              stan końcowy.
            </p>
            {r.used < 0 && (
              <div className="warning">
                Ujemne koszty spożywcze. Sprawdź wartości magazynu i kompletność
                faktur.
              </div>
            )}
            {error}
            <button disabled={busy} className="primary">
              Zapisz i przelicz
            </button>
          </form>
        </Modal>
      )}
      {modal === "doc" && doc && (
        <Modal title={doc.info.number || "Dokument"} close={close}>
          <p>
            {doc.info.seller} · {doc.info.date && showDate(doc.info.date)} ·{" "}
            {states[doc.status]}
            {doc.info.photo && " · Zdjęcie faktury"}
            <br />
            {doc.name}
          </p>
          {doc.status !== "duplicate" && (
            <a href={"/api/source?place=" + place + "&id=" + doc.id}>
              <Download size={15} /> Pobierz oryginał
            </a>
          )}
          <button
            className="outline"
            disabled={doc.status === "reading"}
            onClick={() => {
              if (screen === "home") go("docs");
              close();
              startDeleting(doc.id);
            }}
          >
            Usuń
          </button>
          {doc.info.dailySales && (
            <p>
              Sprzedaż z {doc.info.dailySales.length} dni ·{" "}
              {money(doc.info.total)} netto
            </p>
          )}
          {doc.info.inventory && (
            <button className="primary" onClick={() => open("stockPeriod")}>
              Rozlicz inwenturę w okresie
            </button>
          )}
          {doc.info.direction && (
            <p>Rodzaj faktury · {invoiceKinds[doc.info.direction]}</p>
          )}
          {doc.info.sheets && <p>Arkusze: {doc.info.sheets.join(", ")}</p>}
          {doc.reason && <p className="warning">{doc.reason}</p>}
          {doc.status === "ok" && doc.info.mismatchAccepted && (
            <p className="warning">
              Rozliczono według pozycji ({money(doc.info.total)}). Suma netto
              dokumentu wynosi {money(doc.info.expected)}.
            </p>
          )}
          {doc.status === "review" && doc.info.photoDraft && (
            <>
              <button
                type="button"
                className="outline"
                disabled={busy}
                onClick={() => {
                  const f = new FormData();
                  f.set("place", String(place));
                  f.set("id", String(doc.id));
                  lock(true);
                  run(async () => {
                    await api("retry-photo", f);
                    await refresh(place);
                    notify("Ponawiam odczyt zdjęcia.");
                  }).finally(() => lock(false));
                }}
              >
                <RotateCcw size={17} /> Odczytaj ponownie
              </button>
              <PhotoInvoiceForm
                key={doc.id}
                invoice={doc}
                place={place}
                busy={busy}
                error={error}
                onSubmit={submit(async (f) => {
                  const result = await api("photo-invoice", f);
                  await refresh(place);
                  if (result.status === "ok") {
                    close();
                    notify("Rozliczono fakturę ze zdjęcia.");
                  }
                })}
              />
            </>
          )}
          {!pending(doc) &&
            doc.status !== "duplicate" &&
            (!doc.info.photoDraft || doc.status === "ignored") &&
            !doc.info.inventory &&
            !doc.info.dailySales && (
              <form
                key={doc.id}
                onSubmit={submit(async (f) => {
                  f.set("id", String(doc.id));
                  await save("change", f);
                })}
              >
                {doc.info.direction === "unknown" &&
                  doc.info.lines &&
                  doc.status !== "ignored" && (
                    <label>
                      Rodzaj faktury
                      <select name="direction" defaultValue="">
                        <option value="">Wybierz rodzaj</option>
                        <option value="purchase">Zakupowa</option>
                        <option value="sale">Sprzedażowa</option>
                      </select>
                    </label>
                  )}
                {(doc.info.crossRestaurant ||
                  doc.info.buyerMismatch ||
                  doc.info.sharedNip) && (
                  <label className="check">
                    <input type="checkbox" name="confirmPlace" />
                    {doc.info.crossRestaurant
                      ? "Faktura została już dodana w " +
                        (places.find((p) => p.id === doc.info.crossRestaurant)
                          ?.name || "innej restauracji") +
                        ". "
                      : ""}
                    Potwierdzam przypisanie do {current?.name}.
                  </label>
                )}
                {doc.info.lines && (
                  <InvoiceLines
                    lines={doc.info.lines}
                    categories={cats}
                    disabled={!!doc.info.blocked || doc.status === "ignored"}
                  />
                )}
                {!!doc.info.lines && (
                  <div className="row">
                    <strong>Razem netto</strong>
                    <strong>{money(doc.info.total)}</strong>
                  </div>
                )}
                {error}
                {doc.status === "ignored" ? (
                  <button
                    className="outline"
                    disabled={busy}
                    name="mode"
                    value="restore"
                  >
                    <RotateCcw />
                    Przywróć do sprawdzenia
                  </button>
                ) : (
                  <>
                    {!doc.info.blocked && doc.info.lines && (
                      <>
                        <label className="check">
                          <input
                            type="checkbox"
                            name="remember"
                            defaultChecked
                          />
                          Zapamiętaj zmienione kategorie dla tego dostawcy
                        </label>
                        {doc.info.mismatch &&
                          !(
                            doc.status === "ok" && doc.info.mismatchAccepted
                          ) && (
                            <label className="check">
                              <input type="checkbox" name="confirmMismatch" />
                              Potwierdzam rozliczenie według sumy pozycji{" "}
                              {money(doc.info.total)} netto. Suma netto
                              dokumentu wynosi {money(doc.info.expected)}.
                            </label>
                          )}
                        <button className="primary" disabled={busy}>
                          Zatwierdź fakturę
                        </button>
                      </>
                    )}
                    <button
                      className="outline"
                      disabled={busy}
                      name="mode"
                      value="ignore"
                    >
                      Wyklucz z raportu
                    </button>
                  </>
                )}
              </form>
            )}
        </Modal>
      )}
    </div>
  );
}
