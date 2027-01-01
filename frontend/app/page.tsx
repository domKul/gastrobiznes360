"use client";
import { useEffect, useRef, useState, FormEvent, ReactNode } from "react";
import {
  CalendarDays,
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
  ChartNoAxesCombined,
  ChartColumnIncreasing,
  ReceiptText,
  BookOpen,
  RotateCcw,
} from "lucide-react";
import {
  Invoice,
  Place,
  Report,
  RegistryPage,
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
import { RestaurantSettings } from "./ksef";
import { PhotoInvoiceForm } from "./photo-invoice";
import { Recipes } from "./recipes";
import { PurchaseProductList } from "./purchase-product-list";
import { PrintReport, type PrintMode } from "./print-report";
import { PeriodComparison } from "./period-comparison";

const LOGIN_ANIMATION_MS = 1125;
const REMEMBERED_LOGIN = "gastro:remembered-login";

type AccountProfile = {
  firstName: string;
  lastName: string;
  username: string;
  displayName: string;
};
type Auth = {
  logged: boolean;
  setup: boolean;
  admin?: boolean;
  role?: "system" | "administrator" | "owner" | null;
  profile?: AccountProfile | null;
};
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
  className,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  className?: string;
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
      className={className}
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
  const canManageRestaurant =
    auth?.role === "system" || auth?.role === "administrator";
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
  const [offsetRows, setOffsetRows] = useState(0);
  const [registry, setRegistry] = useState<{
    key: string;
    result: RegistryPage;
  }>();
  const [selectedDocument, setSelectedDocument] = useState<Invoice>();
  const [printedDocs, setPrintedDocs] = useState<Invoice[]>([]);
  const [busy, lock] = useState(false);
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
    seq = useRef(0),
    lastDashboardKey = useRef(""),
    requestedRefresh = useRef(0),
    printing = useRef(false),
    previousPrintTitle = useRef<string | undefined>(undefined),
    manual = useRef(false),
    promptedStock = useRef(new Set<number>()),
    toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined),
    announcedBatch = useRef("");
  const current = places.find((p) => p.id === place);
  const r = summary(data, span, cats);
  const doc = selectedDocument?.id === item ? selectedDocument : undefined;
  const documentScreen =
    screen !== "start" && screen !== "recipes" && screen !== "settings";
  const allRegistry = screen === "docs" && allPeriods;
  const dashboardParams = new URLSearchParams({
    place: String(place),
    start: span.start,
    end: span.end,
  });
  const registryParams = new URLSearchParams({
    ...Object.fromEntries(dashboardParams),
    mode: screen,
    type: documentType,
    category,
    query,
    all: allRegistry ? "1" : "0",
    offset: String(offsetRows),
  });
  const registryKey = registryParams.toString();
  const dashboardKey = dashboardParams.toString() + "|" + batch;
  const currentRegistry =
    registry?.key === registryKey ? registry.result : undefined;
  const request = useRef({
    place,
    dashboardParams,
    registryKey,
    documentScreen,
    batch,
  });
  request.current = {
    place,
    dashboardParams,
    registryKey,
    documentScreen,
    batch,
  };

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
    setOffsetRows(0);
    window.scrollTo(0, 0);
  }
  function close() {
    open("");
    pick(0);
    message("");
  }
  function preparePrintTitle() {
    const report = document.querySelector(".print-report");
    if (!report || previousPrintTitle.current !== undefined) return;
    const title =
      report.querySelector(".report-author")?.textContent?.trim() ||
      report.querySelector("h1")?.textContent;
    if (!title) return;
    previousPrintTitle.current = document.title;
    document.title = title;
  }
  async function exportPdf(mode: PrintMode) {
    const id = place;
    const key = registryKey;
    let started = false;
    printing.current = true;
    lock(true);
    await run(async () => {
      let documents: Invoice[] = [];
      if (mode !== "summary") {
        const params = new URLSearchParams(
          screen === "home" ? dashboardParams : registryParams,
        );
        if (screen === "home") params.set("mode", "print");
        params.set("export", "1");
        const result = await api("documents?" + params);
        if (request.current.place !== id || request.current.registryKey !== key)
          return;
        documents = result.docs;
      }
      close();
      setPrintedDocs(documents);
      setPrintMode(mode);
      started = true;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          preparePrintTitle();
          window.print();
        }),
      );
    }).finally(() => {
      if (!started) printing.current = false;
      lock(false);
    });
  }
  async function refresh(id: number, includeDashboard = true) {
    const active = request.current;
    if (active.place !== id || !active.documentScreen) return;
    const number = ++seq.current;
    const params = new URLSearchParams(active.dashboardParams);
    if (!manual.current) params.set("initial", "1");
    if (active.batch) params.set("batch", active.batch);
    requestedRefresh.current = number;
    const [resp, rows]: [Report | undefined, RegistryPage] = await Promise.all([
      includeDashboard ? api("report?" + params) : Promise.resolve(undefined),
      api("documents?" + active.registryKey),
    ]).finally(() => {
      if (requestedRefresh.current === number) requestedRefresh.current = 0;
    });
    if (
      seq.current !== number ||
      printing.current ||
      request.current.registryKey !== active.registryKey
    )
      return;
    if (resp && !manual.current) {
      const latestStock = resp.docs
        .filter((d) => d.status === "inventory" && d.info.stockAssignment)
        .map((d) => d.info.stockAssignment!)
        .sort((a, b) => b.end.localeCompare(a.end))[0];
      const latest = resp.metadata?.latest;
      const suggested = latest
        ? month(new Date(latest + "T12:00"))
        : latestStock;
      if (suggested) {
        manual.current = true;
        if (
          suggested.start !== params.get("start") ||
          suggested.end !== params.get("end")
        ) {
          dates({ start: suggested.start, end: suggested.end });
          return;
        }
      }
    }
    if (resp) {
      lastDashboardKey.current =
        active.dashboardParams.toString() + "|" + active.batch;
      setData(resp);
    }
    setRegistry({ key: active.registryKey, result: rows });
    online(true);
    load(false);
  }
  function showDocument(id: number, target = "doc") {
    setSelectedDocument(undefined);
    pick(id);
    open(target);
  }
  function navigate(id: number, destination: Destination) {
    if (sending && id !== place) return;
    if (destination === "settings" && !canManageRestaurant) return;
    if (destination === "recipes") {
      setRecipePlace(id || null);
      if (id && id !== place) choose(id, "recipes");
      else go("recipes");
      return;
    }
    const target = destination === "upload" ? "home" : destination;
    if (id === place) {
      go(target);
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
    setRegistry(undefined);
    lastDashboardKey.current = "";
    select(id);
    dates(savedSpan ?? month(new Date()));
    go(target);
    track("");
    showImportDetails(false);
    close();
    if (id) {
      localStorage.setItem("place", String(id));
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
      setRegistry(undefined);
      lastDashboardKey.current = "";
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
        preparePrintTitle();
      },
      after = () => {
        printing.current = false;
        if (previousPrintTitle.current !== undefined) {
          document.title = previousPrintTitle.current;
          previousPrintTitle.current = undefined;
        }
        setPrintMode(undefined);
        setPrintedDocs([]);
      };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  const running = data.metadata?.running ?? 0;
  const selectedBatch = batch || data.metadata?.batch;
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
    if (!place || !documentScreen) return;
    const timer = setTimeout(
      () => {
        refresh(place, lastDashboardKey.current !== dashboardKey).catch((e) => {
          online(false);
          load(false);
          message(e.message);
        });
      },
      query ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      seq.current++;
    };
  }, [registryKey, batch]);
  useEffect(() => {
    if (!place || !documentScreen) return;
    const timer = setInterval(
      () => {
        if (!printing.current && !document.hidden && !requestedRefresh.current)
          refresh(place).catch(() => online(false));
      },
      running || loading ? 1200 : 8000,
    );
    return () => clearInterval(timer);
  }, [place, documentScreen, !!running, loading]);
  useEffect(() => {
    if (!batch || modal || screen === "recipes" || screen === "settings")
      return;
    const next = data.docs.find(
      (d) =>
        d.batch === batch &&
        d.status === "inventory" &&
        !d.info.stockAssignment &&
        !promptedStock.current.has(d.id),
    );
    if (next) {
      promptedStock.current.add(next.id);
      showDocument(next.id, "stockPeriod");
    }
  }, [batch, modal, data.docs, screen]);
  useEffect(() => {
    if (!item || (modal !== "doc" && modal !== "stockPeriod")) return;
    let active = true;
    api(
      "document?" +
        new URLSearchParams({ place: String(place), id: String(item) }),
    )
      .then((result) => {
        if (active) setSelectedDocument(result);
      })
      .catch((e) => {
        if (active) {
          close();
          message(e.message);
        }
      });
    return () => {
      active = false;
    };
  }, [place, item, modal, data.metadata?.revision]);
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
  function upload(files: FileList | null) {
    if (!files?.length || sending || !place) return;
    const f = new FormData();
    f.set("place", String(place));
    Array.from(files).forEach((file) => f.append("files", file));
    send(true);
    open("");
    go("home");
    run(async () => {
      const result = await api("upload", f);
      showImportDetails(false);
      track(result.batch);
      notify("Przesłano pliki · " + files.length + ".");
      await refresh(place);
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
  const issueCount = data.metadata?.allIssues ?? 0;
  const count = (s: string) => jobs.filter((d) => d.status === s).length;
  const batchDates = jobs
    .flatMap((d) => (d.info.date ? [d.info.date] : []))
    .sort();
  const outsidePeriod = jobs.filter(
    (d) =>
      d.status === "ok" &&
      d.info.date &&
      (d.info.date < span.start || d.info.date > span.end),
  );
  const otherStocks = data.docs.filter(
    (d) =>
      d.status === "inventory" && !r.stocks.some((stock) => stock.id === d.id),
  );
  const lastPurchase = data.metadata?.lastPurchase;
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
  const missingSales = r.period.sales === undefined;
  const partialPos = r.salesSource === "pos" && r.posDays < r.periodDays;
  const partial = data.metadata?.issues ?? 0;
  const incomplete =
    (!allRegistry &&
      (r.stockIncomplete ||
        (r.unclassifiedSales > 0 && !r.salesSource) ||
        partialPos)) ||
    Boolean(
      allRegistry
        ? issueCount || running
        : partial || data.metadata?.periodPending,
    );
  const list = currentRegistry?.docs ?? [];
  const registryCount = currentRegistry?.total ?? 0;
  const selectableCount = currentRegistry?.selectable ?? 0;
  const pageSize = currentRegistry?.pageSize ?? 40;
  const selected = selectedIds;
  function startDeleting(id?: number) {
    setDeleting(true);
    setSelectedIds(id === undefined ? [] : [id]);
    setUsedSelectAll(false);
  }
  async function selectAllDocuments() {
    lock(true);
    await run(async () => {
      const params = new URLSearchParams(registryParams);
      params.set("ids", "1");
      const result = await api("documents?" + params);
      if (request.current.registryKey !== registryKey) return;
      setSelectedIds(result.ids);
      setUsedSelectAll(true);
    }).finally(() => lock(false));
  }
  function reviewDeletion() {
    setDeletion({
      ids: selected,
      confirmAll: usedSelectAll || selected.length === selectableCount,
    });
    setConfirmAll(false);
    open("delete");
  }
  const range = (s: Span) => {
    showAllPeriods(false);
    setOffsetRows(0);
    setSelectedIds([]);
    setUsedSelectAll(false);
    manual.current = true;
    if (place)
      localStorage.setItem(
        "report-span:" + place,
        JSON.stringify({ start: s.start, end: s.end }),
      );
    if (s.start !== span.start || s.end !== span.end) load(true);
    dates(s);
    close();
  };
  const offset = (n: number) =>
    range(month(new Date(span.start + "T12:00"), n));
  const fileCount = data.metadata?.purchaseCount ?? 0;
  const title =
    screen === "home"
      ? "Food cost"
      : screen === "docs"
        ? "Faktury"
        : "Do sprawdzenia";
  const selectFile = (
    <input
      type="file"
      ref={input}
      hidden
      multiple
      accept=".pdf,.xml,.xlsx,.csv,.zip"
      onChange={(e) => {
        upload(e.target.files);
        e.target.value = "";
      }}
    />
  );
  return (
    <div
      className={
        loginMotion === "arrived" ? "app-shell login-arrived" : "app-shell"
      }
      onDragOver={(e) => {
        e.preventDefault();
        if (!modal && place && screen !== "recipes" && screen !== "settings")
          dragging(true);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragging(false);
        if (!modal && screen !== "recipes" && screen !== "settings")
          upload(e.dataTransfer.files);
      }}
    >
      <Workspace
        account={() => open("account")}
        accountName={auth.profile?.displayName}
        canManageRestaurant={canManageRestaurant}
        places={places}
        current={current}
        globalRecipes={screen === "recipes" && recipePlace === null}
        screen={screen}
        issues={issueCount}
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
          {screen === "start" ||
          (screen === "settings" && !canManageRestaurant) ? (
            <StartPage
              places={places}
              current={current}
              sending={sending}
              select={navigate}
              compare={() => {
                navigate(place, "home");
                open("compare-periods");
              }}
            />
          ) : screen === "settings" ? (
            <RestaurantSettings key={place} place={current} notify={notify} />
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
                      disabled={
                        busy ||
                        loading ||
                        (screen === "docs" && !currentRegistry)
                      }
                      onClick={() =>
                        screen === "home" ? open("pdf") : exportPdf("register")
                      }
                    >
                      <Download />
                      PDF
                    </button>
                  </>
                )}
                {screen === "home" && (
                  <button
                    className="outline"
                    disabled={!place || loading}
                    onClick={() => open("compare-periods")}
                  >
                    <ChartColumnIncreasing /> Porównaj okresy
                  </button>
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
                                showDocument(d.id);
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
                        showDocument(d.id, "stockPeriod");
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
                        <span>Rozliczone faktury · {r.purchaseCount}</span>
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
                      <span>Sprzedaż spożywcza</span>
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
                    <div>
                      <span>Różnica kosztów i zakupów</span>
                      <strong>{money(r.costDifference, true)}</strong>
                      {r.costDifference === undefined && (
                        <small>Uzupełnij stany magazynu</small>
                      )}
                    </div>
                    <button className="outline" onClick={() => open("period")}>
                      <BookOpen />
                      Dane okresu
                    </button>
                  </div>
                  {!r.purchaseCount ? (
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
                      <strong>{money(r.salesTotal)}</strong> · {r.salesCount}{" "}
                      dokumentów.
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
                    {!!r.salesCount && (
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
                                        showDocument(stock.id, "stockPeriod");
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
                        : registryCount +
                          " dokumentów" +
                          (allRegistry
                            ? " · wszystkie okresy"
                            : " · " +
                              (fileCount - r.purchaseCount) +
                              " rozliczonych poza okresem")}
                    </p>
                  </div>
                  {screen === "home" ? (
                    <button onClick={() => go("docs")}>
                      Zobacz wszystkie <ArrowRight />
                    </button>
                  ) : (
                    <div className="actions">
                      <label className="search">
                        <Search />
                        <input
                          placeholder="Nazwa pliku, produkt, dostawca…"
                          value={query}
                          onChange={(e) => {
                            search(e.target.value);
                            setOffsetRows(0);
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
                              setOffsetRows(0);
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
                            setOffsetRows(0);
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
                          setOffsetRows(0);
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
                          disabled={!selectableCount || busy}
                          onClick={selectAllDocuments}
                        >
                          Zaznacz wszystko ({selectableCount})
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
                      params={registryKey}
                      revision={data.metadata?.revision}
                      openInvoice={showDocument}
                    />
                  )}
                {category && (
                  <p>
                    Rozliczone pozycje · {categoryLabel(category)} ·{" "}
                    {money(currentRegistry?.categoryTotal)}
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
                      {list.map((d) => (
                        <tr
                          key={d.id}
                          onClick={() => {
                            if (deleting) return;
                            showDocument(d.id);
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
                                ? d.categoryValue
                                : (d.info.stockTotals?.total ?? d.info.total),
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!currentRegistry && <p>Ładowanie dokumentów…</p>}
                {currentRegistry && !list.length && (
                  <p>
                    {screen === "review"
                      ? "Brak dokumentów do sprawdzenia."
                      : documentType === "inventory"
                        ? "Brak pasujących inwentur."
                        : "Brak pasujących dokumentów."}
                  </p>
                )}
                {screen !== "home" &&
                  currentRegistry &&
                  (registryCount > pageSize || offsetRows > 0) && (
                    <div className="actions document-actions">
                      <button
                        className="outline"
                        type="button"
                        disabled={!offsetRows}
                        onClick={() =>
                          setOffsetRows(Math.max(0, offsetRows - pageSize))
                        }
                      >
                        <ChevronLeft size={16} /> Poprzednia
                      </button>
                      <span>
                        {offsetRows + 1}–
                        {Math.min(offsetRows + pageSize, registryCount)} z{" "}
                        {registryCount}
                      </span>
                      <button
                        className="outline"
                        type="button"
                        disabled={offsetRows + pageSize >= registryCount}
                        onClick={() => setOffsetRows(offsetRows + pageSize)}
                      >
                        Następna <ChevronRight size={16} />
                      </button>
                    </div>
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
          authorName={[auth.profile?.firstName, auth.profile?.lastName]
            .filter(Boolean)
            .join(" ")}
          span={span}
          allPeriods={allRegistry || screen === "review"}
          report={r}
          documents={printMode ? printedDocs : list}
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
          {error}
          <form
            onSubmit={submit(async (f) => {
              const profile: AccountProfile = await api("profile", f);
              setAuth((user) => (user?.logged ? { ...user, profile } : user));
              notify("Zapisano dane konta.");
              const restaurants = await api("restaurants");
              setPlaces(restaurants.places);
              close();
            })}
          >
            <h3>Dane profilu</h3>
            <label>
              Login
              <input value={auth.profile?.username ?? ""} readOnly />
            </label>
            <div className="account-name-fields">
              <label>
                Imię
                <input
                  name="firstName"
                  autoComplete="given-name"
                  defaultValue={auth.profile?.firstName}
                  maxLength={150}
                  required
                />
              </label>
              <label>
                Nazwisko
                <input
                  name="lastName"
                  autoComplete="family-name"
                  defaultValue={auth.profile?.lastName}
                  maxLength={150}
                  required
                />
              </label>
            </div>
            <button className="primary" disabled={busy}>
              Zapisz dane
            </button>
          </form>
          <form
            onSubmit={submit(async (f) => {
              await api("password", f);
              close();
              notify("Hasło zostało zmienione.");
            })}
          >
            <h3>Zmiana hasła</h3>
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
              setOffsetRows(0);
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
          <button
            className="primary"
            disabled={busy}
            onClick={() => exportPdf("summary")}
          >
            <ChartNoAxesCombined />
            Podsumowanie wydatków
          </button>
          <button
            className="outline"
            disabled={busy}
            onClick={() => exportPdf("details")}
          >
            <FileText />
            Pełny raport z pozycjami faktur
          </button>
          {error}
          <p>
            W oknie drukowania wybierz „Zapisz jako PDF”.{" "}
            {incomplete ? "Raport będzie oznaczony jako częściowy." : ""}
          </p>
        </Modal>
      )}
      {modal === "compare-periods" && (
        <Modal
          title="Porównaj okresy"
          close={close}
          className="comparison-dialog"
        >
          {lastDashboardKey.current === dashboardKey ? (
            <PeriodComparison
              key={place}
              place={place}
              span={span}
              categories={cats}
            />
          ) : (
            error || <p role="status">Ustalam okres raportu…</p>
          )}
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
            <small>PDF i XML KSeF, XLSX, CSV i ZIP</small>
          </button>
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
            {(data.metadata?.months ?? []).map((v) => (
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
      {(modal === "stockPeriod" || modal === "doc") && !doc && (
        <Modal title="Ładowanie dokumentu…" close={close}>
          <p>Proszę czekać.</p>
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
