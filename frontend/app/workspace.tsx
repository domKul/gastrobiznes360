import { useState, useRef, useEffect, type ReactNode } from "react";
import {
  ArrowUpRight,
  ChartColumnIncreasing,
  ChartNoAxesCombined,
  ChefHat,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CookingPot,
  FileUp,
  House,
  LogOut,
  PanelLeft,
  PanelRight,
  Plus,
  ReceiptText,
  Settings,
  Store,
  X,
} from "lucide-react";
import type { Place } from "./data";
import { Kitchen } from "./kitchen";
import "./workspace.css";

export type Screen =
  "start" | "home" | "docs" | "review" | "recipes" | "settings";
export type Destination = Screen | "upload";

export function Mark() {
  return (
    <div className="brand">
      <i>
        <CookingPot size={24} />
      </i>
      GastroBiznes<sup>360</sup>
    </div>
  );
}

type WorkspaceProps = {
  places: Place[];
  canManageRestaurant: boolean;
  current?: Place;
  globalRecipes: boolean;
  screen: Screen;
  issues: number;
  sending: boolean;
  select: (id: number, destination: Destination) => void;
  create?: () => void;
  logout: () => void;
  account: () => void;
  accountName?: string | null;
  children: ReactNode;
};

function Branch({
  place,
  active,
  canManageRestaurant,
  screen,
  issues,
  sending,
  select,
}: {
  place: Place;
  active: boolean;
  canManageRestaurant: boolean;
  screen: Screen;
  issues: number;
  sending: boolean;
  select: WorkspaceProps["select"];
}) {
  const key = "gastro:expanded:" + place.id;
  const [expanded, expand] = useState(
    () => sessionStorage.getItem(key) === "yes" || active,
  );
  const [foodExpanded, expandFood] = useState(false);
  function toggle(next: boolean) {
    expand(next);
    if (!next) expandFood(false);
    sessionStorage.setItem(key, next ? "yes" : "no");
  }
  useEffect(() => {
    if (active) toggle(true);
  }, [active]);
  const options = [
    ["docs", "Faktury", ReceiptText],
    ["review", "Do sprawdzenia", CircleAlert],
    ["upload", "Dodaj faktury", FileUp],
  ] as const;
  return (
    <div className={"branch" + (active ? " current" : "")}>
      <div className="place-title">
        <button
          disabled={sending && !active}
          title={place.name}
          onClick={() => {
            toggle(true);
            select(place.id, "start");
          }}
        >
          <i>
            <Store />
          </i>
          <span>{place.name}</span>
        </button>
        {canManageRestaurant && (
          <button
            type="button"
            className="restaurant-settings-button"
            aria-label={"Ustawienia restauracji " + place.name}
            title="Ustawienia restauracji"
            disabled={sending && !active}
            onClick={() => select(place.id, "settings")}
            aria-current={active && screen === "settings" ? "page" : undefined}
          >
            <Settings aria-hidden="true" />
          </button>
        )}
        <button
          aria-controls={"options-" + place.id}
          aria-label={(expanded ? "Zwiń " : "Rozwiń ") + place.name}
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          <ChevronDown />
        </button>
      </div>
      <div
        id={"options-" + place.id}
        className={"options" + (expanded ? " opened" : "")}
        inert={!expanded}
      >
        <div>
          <div className="rail">
            <div className="food-section">
              <button
                disabled={sending && !active}
                aria-current={active && screen === "home" ? "page" : undefined}
                onClick={() => select(place.id, "home")}
              >
                <ChartNoAxesCombined />
                Food cost
              </button>
              <button
                className="food-toggle"
                aria-label={
                  foodExpanded ? "Zwiń Food cost" : "Rozwiń Food cost"
                }
                aria-controls={"food-options-" + place.id}
                aria-expanded={foodExpanded}
                onClick={() => expandFood((expanded) => !expanded)}
              >
                <ChevronDown />
              </button>
            </div>
            <div
              id={"food-options-" + place.id}
              className={"options" + (foodExpanded ? " opened" : "")}
              inert={!foodExpanded}
            >
              <div>
                <div className="food-options">
                  {options.map(([dest, label, Icon]) => (
                    <button
                      key={dest}
                      disabled={sending && (!active || dest === "upload")}
                      onClick={() => select(place.id, dest)}
                      aria-current={
                        active && screen === dest ? "page" : undefined
                      }
                    >
                      <Icon />
                      {label}
                      {dest === "review" && active && issues > 0 && (
                        <em>{issues}</em>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={sending && !active}
              onClick={() => select(place.id, "recipes")}
              aria-current={active && screen === "recipes" ? "page" : undefined}
            >
              <ChefHat />
              Receptury
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Workspace({
  places,
  canManageRestaurant,
  current,
  globalRecipes,
  screen,
  issues,
  sending,
  select,
  create,
  logout,
  account,
  accountName,
  children,
}: WorkspaceProps) {
  const drawer = useRef<HTMLDialogElement>(null);
  const [mobile, setMobile] = useState(false);
  const [collapsed, collapse] = useState(false);
  const [left, dockLeft] = useState(false);
  useEffect(() => {
    dockLeft(localStorage.getItem("gastro:dock") === "left");
    const media = matchMedia("(max-width: 1000px)");
    const update = () => {
      drawer.current?.close();
      setMobile(media.matches);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  function navigate(id: number, destination: Destination) {
    drawer.current?.close();
    select(id, destination);
  }
  function add() {
    drawer.current?.close();
    create?.();
  }
  const panel = (
    <aside className="restaurant-panel" aria-label="Nawigacja po restauracjach">
      <div className="panel-brand">
        <Mark />
        <button
          title="Zwiń panel"
          aria-label="Zwiń panel"
          onClick={() => (mobile ? drawer.current?.close() : collapse(true))}
        >
          {mobile ? <X /> : <PanelRight />}
        </button>
        {accountName && (
          <div className="panel-account-name" title={accountName}>
            {accountName}
          </div>
        )}
      </div>
      <button
        className="start-link"
        aria-current={screen === "start" ? "page" : undefined}
        onClick={() => navigate(current?.id || 0, "start")}
      >
        <House />
        Strona główna
      </button>
      <button
        className="start-link library-link"
        type="button"
        aria-current={globalRecipes ? "page" : undefined}
        onClick={() => navigate(0, "recipes")}
      >
        <ChefHat />
        Receptury
      </button>
      <div className="panel-heading">
        Restauracje <span>{places.length}</span>
      </div>
      <div className="place-list">
        {places.map((p) => (
          <Branch
            key={p.id}
            place={p}
            active={current?.id === p.id}
            canManageRestaurant={canManageRestaurant}
            issues={issues}
            screen={globalRecipes ? "start" : screen}
            sending={sending}
            select={navigate}
          />
        ))}
      </div>
      <div className="panel-account-actions">
        <button
          onClick={() => {
            drawer.current?.close();
            account();
          }}
        >
          Moje konto
        </button>
        {create && (
          <button className="add-place" onClick={add} disabled={sending}>
            <Plus />
            Dodaj restaurację
          </button>
        )}
      </div>
      <div className="panel-bottom">
        <button onClick={logout} disabled={sending}>
          <LogOut />
          Wyloguj się
        </button>
        {!mobile && (
          <button
            title={
              left
                ? "Przenieś panel na prawą stronę"
                : "Przenieś panel na lewą stronę"
            }
            aria-label={
              left
                ? "Przenieś panel na prawą stronę"
                : "Przenieś panel na lewą stronę"
            }
            onClick={() => {
              localStorage.setItem("gastro:dock", left ? "right" : "left");
              dockLeft(!left);
            }}
          >
            {left ? <PanelRight /> : <PanelLeft />}
            {left ? "Na prawą" : "Na lewą"}
          </button>
        )}
      </div>
    </aside>
  );
  return (
    <div
      className={
        "workspace" +
        (collapsed ? " compact" : "") +
        (left && !mobile ? " dock-left" : "")
      }
    >
      <div className="work-area">
        <div className="workspace-bar">
          <button onClick={() => navigate(current?.id || 0, "start")}>
            <House />
            Start
          </button>
          {(globalRecipes || current) && (
            <>
              <ChevronRight />
              <strong>{globalRecipes ? "Receptury" : current?.name}</strong>
            </>
          )}
          <button
            aria-label="Otwórz panel restauracji"
            className="panel-toggle"
            onClick={() =>
              mobile ? drawer.current?.showModal() : collapse(false)
            }
          >
            <PanelRight />
            Restauracje
          </button>
        </div>
        {children}
      </div>
      {mobile ? (
        <dialog
          ref={drawer}
          className="mobile-drawer"
          onClick={(e) => {
            if (e.target === drawer.current) drawer.current.close();
          }}
        >
          {panel}
        </dialog>
      ) : (
        !collapsed && panel
      )}
    </div>
  );
}

export function StartPage({
  places,
  current,
  sending,
  select,
  compare,
}: {
  places: Place[];
  current?: Place;
  sending: boolean;
  select: WorkspaceProps["select"];
  compare: () => void;
}) {
  const links = [
    ...(current
      ? [
          {
            label: "Porównaj okresy",
            Icon: ChartColumnIncreasing,
            action: compare,
          },
          {
            label: "Food cost",
            Icon: ChartNoAxesCombined,
            action: () => select(current.id, "home"),
          },
        ]
      : []),
    { label: "Receptury", Icon: ChefHat, action: () => select(0, "recipes") },
  ];
  return (
    <section className="welcome">
      <div className="welcome-banner">
        <div className="greeting">
          <h1>
            Biznes
            <br /> <i>od kuchni.</i>
          </h1>
        </div>
        <Kitchen />
      </div>
      <nav className="welcome-shortcuts" aria-label="Skróty strony głównej">
        <div className="quick-heading">
          <h2>Skróty</h2>
          {current &&
            (places.length > 1 ? (
              <label>
                Restauracja
                <select
                  value={current.id}
                  disabled={sending}
                  onChange={(event) =>
                    select(Number(event.target.value), "start")
                  }
                >
                  {places.map((place) => (
                    <option key={place.id} value={place.id}>
                      {place.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span>{current.name}</span>
            ))}
        </div>
        <div className="quick-links">
          {links.map(({ label, Icon, action }) => (
            <button type="button" key={label} onClick={action}>
              <span aria-hidden="true">
                <i>
                  <Icon />
                </i>
                <ArrowUpRight />
              </span>
              <strong>{label}</strong>
            </button>
          ))}
        </div>
      </nav>
    </section>
  );
}
