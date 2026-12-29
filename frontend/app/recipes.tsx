import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChefHat,
  CookingPot,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { api, type Place } from "./data";
import "./recipes.css";

type Kind = "dish" | "sauce";
type Ingredient = {
  name: string;
  quantity: string;
  unit: string;
  component: number | null;
  componentName?: string | null;
};
type Recipe = {
  id: number;
  name: string;
  kind: Kind;
  yield: string;
  instructions: string;
  restaurant: number | null;
  author: number | null;
  photo: boolean;
  updated: string;
  editable: boolean;
  ingredients: Ingredient[];
};
type Draft = Pick<
  Recipe,
  "name" | "kind" | "yield" | "instructions" | "restaurant" | "ingredients"
>;

const kinds = { dish: "Danie", sauce: "Sos" };
const units = ["g", "kg", "ml", "l", "szt."];
const newIngredient = (): Ingredient => ({
  name: "",
  quantity: "",
  unit: "g",
  component: null,
});
const measure = (value: string) =>
  Number(value).toLocaleString("pl-PL", { maximumFractionDigits: 3 });

function RecipePhoto({ recipe }: { recipe: Recipe }) {
  return recipe.photo ? (
    // The image endpoint serves private, restaurant-scoped content.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="recipe-photo"
      alt={recipe.name}
      loading="lazy"
      src={`/api/recipes/${recipe.id}/photo?v=${encodeURIComponent(recipe.updated)}`}
    />
  ) : (
    <div
      className={"recipe-photo recipe-no-photo " + recipe.kind}
      aria-hidden="true"
    >
      {recipe.kind === "dish" ? <ChefHat /> : <CookingPot />}
    </div>
  );
}

function RecipeEditor({
  recipe,
  restaurant,
  places,
  recipes,
  user,
  cancel,
  saved,
}: {
  recipe?: Recipe;
  restaurant: number | null;
  places: Place[];
  recipes: Recipe[];
  user: number | null;
  cancel: () => void;
  saved: (recipe: Recipe) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() =>
    recipe
      ? {
          name: recipe.name,
          kind: recipe.kind,
          instructions: recipe.instructions,
          restaurant: recipe.restaurant,
          yield: measure(recipe.yield).replace(/\s/g, ""),
          ingredients: recipe.ingredients.map((row) => ({
            ...row,
            quantity: measure(row.quantity).replace(/\s/g, ""),
          })),
        }
      : {
          name: "",
          kind: "dish",
          yield: "1",
          instructions: "",
          restaurant,
          ingredients: [newIngredient()],
        },
  );
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const sauces = recipes.filter(
    (entry) =>
      entry.kind === "sauce" &&
      entry.restaurant === draft.restaurant &&
      (draft.restaurant !== null ||
        entry.author === (recipe ? recipe.author : user)),
  );
  function patch(change: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...change }));
  }
  function changeIngredient(index: number, change: Partial<Ingredient>) {
    setDraft((current) => ({
      ...current,
      ingredients: current.ingredients.map((row, i) =>
        i === index ? { ...row, ...change } : row,
      ),
    }));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    for (const [key, value] of Object.entries(draft)) {
      if (key !== "ingredients") data.set(key, String(value ?? ""));
    }
    data.set("ingredients", JSON.stringify(draft.ingredients));
    setBusy(true);
    setNotice("");
    try {
      const result = await api(
        recipe ? "recipes/" + recipe.id : "recipes",
        data,
      );
      saved(result.recipe);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Nie udało się zapisać receptury.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="box recipe-editor">
      <div className="row">
        <h2>{recipe ? "Edytuj recepturę" : "Nowa receptura"}</h2>
        <button
          type="button"
          className="outline"
          onClick={cancel}
          disabled={busy}
        >
          Anuluj
        </button>
      </div>
      <form onSubmit={submit}>
        <div className="recipe-form-grid">
          <label>
            Nazwa
            <input
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
              maxLength={140}
              required
            />
          </label>
          <label>
            Rodzaj
            <select
              value={draft.kind}
              onChange={(e) =>
                patch({
                  kind: e.target.value as Kind,
                  yield: e.target.value === "dish" ? "1" : "",
                  ingredients: draft.ingredients.filter((row) => !row.component)
                    .length
                    ? draft.ingredients.filter((row) => !row.component)
                    : [newIngredient()],
                })
              }
            >
              <option value="dish">Danie</option>
              <option value="sauce">Sos</option>
            </select>
          </label>
          <label>
            Restauracja
            <select
              value={draft.restaurant ?? ""}
              onChange={(e) =>
                patch({
                  restaurant: e.target.value ? Number(e.target.value) : null,
                })
              }
            >
              <option value="">Moja biblioteka</option>
              {places.map((place) => (
                <option value={place.id} key={place.id}>
                  {place.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {draft.kind === "dish"
              ? "Liczba porcji"
              : "Wydajność gotowego sosu w g"}
            <input
              value={draft.yield}
              required
              inputMode={draft.kind === "dish" ? "numeric" : "decimal"}
              onChange={(e) => patch({ yield: e.target.value })}
            />
          </label>
        </div>
        <label>
          Zdjęcie
          <input
            type="file"
            name="photo"
            accept="image/jpeg,image/png,image/webp"
          />
        </label>
        {recipe?.photo && (
          <label className="check recipe-checkbox">
            <input type="checkbox" name="removePhoto" value="true" />
            Usuń obecne zdjęcie
          </label>
        )}
        <div className="row recipe-ingredients-title">
          <h3>Składniki</h3>
          <div className="actions">
            <button
              type="button"
              className="outline"
              onClick={() =>
                patch({ ingredients: [...draft.ingredients, newIngredient()] })
              }
            >
              <Plus size={16} /> Składnik
            </button>
            {draft.kind === "dish" && sauces.length > 0 && (
              <button
                type="button"
                className="outline"
                onClick={() =>
                  patch({
                    ingredients: [
                      ...draft.ingredients,
                      { ...newIngredient(), component: sauces[0].id },
                    ],
                  })
                }
              >
                <Plus size={16} /> Sos z receptury
              </button>
            )}
          </div>
        </div>
        {draft.ingredients.map((row, index) => (
          <div className="recipe-ingredient-fields" key={index}>
            {row.component !== null ? (
              <label>
                Sos
                <select
                  value={row.component}
                  onChange={(e) =>
                    changeIngredient(index, {
                      component: Number(e.target.value),
                    })
                  }
                  required
                >
                  {!sauces.some((sauce) => sauce.id === row.component) && (
                    <option value={row.component}>
                      Sos spoza wybranej biblioteki
                    </option>
                  )}
                  {sauces.map((sauce) => (
                    <option key={sauce.id} value={sauce.id}>
                      {sauce.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label>
                Nazwa składnika
                <input
                  required
                  value={row.name}
                  onChange={(e) =>
                    changeIngredient(index, { name: e.target.value })
                  }
                  maxLength={140}
                />
              </label>
            )}
            <label>
              Ilość
              <input
                required
                inputMode="decimal"
                value={row.quantity}
                onChange={(e) =>
                  changeIngredient(index, { quantity: e.target.value })
                }
              />
            </label>
            <label>
              Jednostka
              <select
                disabled={row.component !== null}
                value={row.unit}
                onChange={(e) =>
                  changeIngredient(index, { unit: e.target.value })
                }
              >
                {units.map((unit) => (
                  <option key={unit}>{unit}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="outline"
              aria-label={`Usuń składnik ${index + 1}`}
              disabled={draft.ingredients.length === 1}
              onClick={() =>
                patch({
                  ingredients: draft.ingredients.filter((_, i) => i !== index),
                })
              }
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <label>
          Przygotowanie
          <textarea
            rows={6}
            value={draft.instructions}
            onChange={(e) => patch({ instructions: e.target.value })}
            maxLength={12000}
          />
        </label>
        {notice && (
          <p className="warning" role="alert">
            {notice}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Zapisywanie…" : "Zapisz recepturę"}
        </button>
      </form>
    </section>
  );
}

export function Recipes({
  restaurant,
  places,
  notify,
}: {
  restaurant: number | null;
  places: Place[];
  notify: (message: string) => void;
}) {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [user, setUser] = useState<number | null>(null);
  const [selection, select] = useState<number>();
  const [editing, edit] = useState(false);
  const [query, search] = useState("");
  const [kind, filter] = useState<Kind | "all">("all");
  const [scope, setScope] = useState("all");
  const [loading, load] = useState(true);
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let current = true;
    api("recipes")
      .then(({ recipes, user }) => {
        if (current) {
          setRecipes(recipes);
          setUser(user);
        }
      })
      .catch((error: Error) => {
        if (current) setNotice(error.message);
      })
      .finally(() => {
        if (current) load(false);
      });
    return () => {
      current = false;
    };
  }, []);

  const selected = recipes.find(({ id }) => id === selection);
  const placeName = (id: number | null) =>
    places.find((place) => place.id === id)?.name ?? "Moja biblioteka";
  const list = recipes.filter(
    (recipe) =>
      (restaurant !== null
        ? recipe.restaurant === restaurant
        : scope === "all" ||
          (scope === "personal"
            ? recipe.restaurant === null
            : recipe.restaurant === Number(scope))) &&
      (kind === "all" || recipe.kind === kind) &&
      recipe.name
        .toLocaleLowerCase("pl-PL")
        .includes(query.trim().toLocaleLowerCase("pl-PL")),
  );
  function open(id?: number) {
    select(id);
    setNotice("");
    setConfirmDelete(false);
  }
  async function remove() {
    if (!selected) return;
    const data = new FormData();
    data.set("action", "delete");
    setDeleting(true);
    setNotice("");
    try {
      await api("recipes/" + selected.id, data);
      setRecipes((current) => current.filter(({ id }) => id !== selected.id));
      open();
      notify("Usunięto recepturę.");
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Nie udało się usunąć receptury.",
      );
    } finally {
      setDeleting(false);
    }
  }
  return (
    <section className="recipes-screen">
      <header className="recipe-page-heading">
        <div>
          <p>
            {restaurant === null ? "Biblioteka kuchni" : placeName(restaurant)}
          </p>
          <h1>
            Receptury<span>.</span>
          </h1>
        </div>
        {!selected && !editing && (
          <button
            className="primary"
            type="button"
            disabled={loading}
            onClick={() => edit(true)}
          >
            <Plus size={19} /> Dodaj recepturę
          </button>
        )}
      </header>
      {notice && (
        <p role="alert" className="warning">
          {notice}
        </p>
      )}
      {loading ? (
        <p>Ładowanie receptur…</p>
      ) : editing ? (
        <RecipeEditor
          recipe={selected}
          restaurant={restaurant}
          recipes={recipes}
          user={user}
          places={places}
          cancel={() => edit(false)}
          saved={(recipe) => {
            setRecipes((current) =>
              [...current.filter(({ id }) => id !== recipe.id), recipe].sort(
                (a, b) => a.name.localeCompare(b.name, "pl-PL"),
              ),
            );
            open(recipe.id);
            edit(false);
            notify("Zapisano recepturę.");
          }}
        />
      ) : selected ? (
        <>
          <button type="button" className="recipe-back" onClick={() => open()}>
            <ArrowLeft size={17} /> Wróć do receptur
          </button>
          <article className="box recipe-detail">
            <RecipePhoto recipe={selected} />
            <div className="recipe-detail-body">
              <small>
                {kinds[selected.kind]} · {placeName(selected.restaurant)}
              </small>
              <h2>{selected.name}</h2>
              <p>
                {measure(selected.yield)}{" "}
                {selected.kind === "dish" ? "porcji" : "g gotowego sosu"}
              </p>
              <h3>Składniki</h3>
              <dl className="recipe-ingredient-list">
                {selected.ingredients.map((row, index) => (
                  <div key={index}>
                    <dt>
                      {row.component &&
                      recipes.some(({ id }) => id === row.component) ? (
                        <button
                          type="button"
                          onClick={() => open(row.component!)}
                        >
                          {row.componentName} <ArrowUpRight size={14} />
                        </button>
                      ) : (
                        row.componentName || row.name
                      )}
                    </dt>
                    <dd>
                      {measure(row.quantity)} {row.unit}
                    </dd>
                  </div>
                ))}
              </dl>
              {selected.instructions && (
                <>
                  <h3>Przygotowanie</h3>
                  <p className="recipe-instructions">{selected.instructions}</p>
                </>
              )}
              {selected.editable && (
                <div className="actions recipe-card-actions">
                  <button
                    type="button"
                    className="outline"
                    onClick={() => {
                      setConfirmDelete(false);
                      edit(true);
                    }}
                  >
                    Edytuj recepturę
                  </button>
                  <button
                    type="button"
                    className="outline recipe-delete"
                    onClick={() => setConfirmDelete(true)}
                  >
                    Usuń
                  </button>
                </div>
              )}
              {confirmDelete && (
                <div className="warning">
                  <p>Trwale usunąć recepturę „{selected.name}”?</p>
                  <button
                    type="button"
                    className="outline"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={deleting}
                    onClick={remove}
                  >
                    Usuń trwale
                  </button>
                </div>
              )}
            </div>
          </article>
        </>
      ) : (
        <>
          <div className="recipe-filters">
            <label className="search">
              <Search size={18} />
              <input
                aria-label="Szukaj receptury"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="Szukaj receptury…"
              />
            </label>
            <select
              aria-label="Rodzaj receptury"
              value={kind}
              onChange={(e) => filter(e.target.value as Kind | "all")}
            >
              <option value="all">Dania i sosy</option>
              <option value="dish">Dania</option>
              <option value="sauce">Sosy</option>
            </select>
            {restaurant === null && (
              <select
                aria-label="Biblioteka lub restauracja"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
              >
                <option value="all">Wszystkie dostępne</option>
                <option value="personal">Moja biblioteka</option>
                {places.map((place) => (
                  <option key={place.id} value={place.id}>
                    {place.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          {list.length ? (
            <div className="recipe-cards">
              {list.map((recipe) => (
                <article className="recipe-card" key={recipe.id}>
                  <button type="button" onClick={() => open(recipe.id)}>
                    <RecipePhoto recipe={recipe} />
                    <div className="recipe-card-caption">
                      <small>
                        {kinds[recipe.kind]} · {placeName(recipe.restaurant)}
                      </small>
                      <strong>
                        {recipe.name} <ArrowUpRight size={17} />
                      </strong>
                      <span>
                        {measure(recipe.yield)}{" "}
                        {recipe.kind === "dish" ? "porcji" : "g gotowego sosu"}
                      </span>
                    </div>
                  </button>
                </article>
              ))}
            </div>
          ) : (
            !notice && <p className="box">Brak receptur w tym widoku.</p>
          )}
        </>
      )}
    </section>
  );
}
