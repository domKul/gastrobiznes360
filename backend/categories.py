import re

# Kolejność ma znaczenie, np. karton do pizzy, filtr oleju, płyn do naczyń.
PATTERNS = {
    "Paliwo": r"benzyn|diesel|auto gaz|olej napędow|efecta 95|autogaz|pb ?95|\bon\b.*2710",
    "Chemia": r"papier toalet|\bcif\b|domestos|odkamieni|d-lux|fastproof|voigt|tenzi|gąbki|ścierecz|czyściwo|sól tabletk|nitr[y]+low|do spryskiwaczy|adblue|katrin|worki na śmieci|płyn do|myjąc|czyszcz|środk.*czysto",
    "Opakowania": r"papier do pieczenia|nóż czarny|^karton|folia do żywności|arkusze pp|^torba |^woreczki|^worek pa|^worki do|^kubek poj|^miska na|^pojemnik d|^poj[ .]|przykrywka|wieczko|widelec czarny|serwetk|jednoraz",
    "Bar i napoje": r"^wino|grzan(ie[c]|e star)|likier|wódk|whisky|piwo|herbat|espresso|kawa |pepsi|schwep|7up|toma s|nrb.*aqua|woda (nie)?gaz|^sok |^syrop|^vegg white",
    "Media": r"opłata za prąd|^ppe |^gaz |rozliczenie zużycia|energia elektryczna|wodociąg|ścieki",
    "Usługi": r"wywóz nieczysto|obsługa systemu|opłata za sim|usług|przesyłka|wysyłk|allegro|dostawy|transport|prowizja|licencja|gopos|lease|leasing|dzierżawa|finansowa|abonament|wynajem|doradztwo|subskrypcja|reprezentacja|odbiór program|najem|roboty ziemne|rozliczenie świadcze",
    "Wyposażenie i remont": r"obrzeże|regał|trzpień|rozdzielnica|waga elektron|wiertł|beton|filtr |styropian|wkręt|łopatka silikon|wago|wazon|wałek do|stojak|fartuch|t-shirt|smartfon|zte |stół|koc |rękawice|rekawice|rolka |softshell|balon |miernik|gniazdo|złączka|^płyta|przewód|przycisk|^w-n |nadpr|klej |mata |rura |wtyczk|ręcznik|^szkło|wiadro|reduktor|folia |^kpr |^lsi |pistolet|podkładka|tarcza|puszka herm|podajnik|mury |kontener|licznik|zegar|wd 3|^radiowy |hocucheland",
    "Żywność": r"\b(żeber|nduja|granat |kapusta |mikro[.]cięte|pak choi|pieczark|shimeji|ogórki|orzech|pancetta|panierka|panna cotta|pappardelle|pasztet|mleko|mleczko kokos|ser |sernik|ma[sś]l|masło|mascarpone|śmietan|jaja|jaj |jajow|mąka|cukier|frytk|frytur|olej rzep|chleb|buł|makaron|mięso|kurcz|wołow|wp\.|wieprz|schab|szynk|kacz|filet|polęd|karczek|policzki|kotlet|żebr|kebab|boczek|kaban|smalec|łosoś|pstrąg|dorsz|sandacz|karp |śledź|krewet|anchois|warzyw|owoc|pomidor|marchew|ogórek|ziemniak|sałat|roszponk|rukol|czosnek|bazyl|sos |ketchup|twaróg|ricotta|mozz|feta|burrata|cheddar|gęsty typ|ram[a] creme|cukini|szpinak|koper |oliwki|kapary|papryka|kukurydz|grzyb|podgrzyb|edamame|pietrusz|szczyp|rozmaryn|mikroliś|zioła|lubczyk|kwiaty jadalne|chrzan|broku|burak|buracz|oliwa|ocet|ananas|gruszk|jabłk|malin|morel|żurawin|brzoskwin|śliwka|truskaw|puree|koncentrat|pistac|sól |przypraw|mirin|majonez|cynamon|anyż|wanilia|żelatyn|agar |xanthan|krem |demi glace|baza ramen|salami|chorizo|prosciutto|spianatta|burger|hamburger|białko|żółtko|kości|golonk|zrazy|bagiet|focaccia|tortilla|lawasz|gnocchi|tagliatelle|kluski|kopytka|knedel|pier[oó]|pyzy|grzanki|groszek|talarki|miód|soda |wodorowęglan|drożdż|ciasto|czekolad|croissant|fondant|lody |tort |tarta |tart\.|vol-au-vent|łopatka wp|cebula)",
}
CATEGORIES = [
    "Żywność",
    "Bar i napoje",
    "Chemia",
    "Paliwo",
    "Opakowania",
    "Media",
    "Usługi",
    "Wyposażenie i remont",
    "Inne",
]
rules = [(key, re.compile(pattern, re.IGNORECASE)) for key, pattern in PATTERNS.items()]


def classify(text):
    return next((key for key, rx in rules if rx.search(text)), "")


def rule_key(data, line):
    return (
        ("sprzedaż|" if data.get("direction") == "sale" else "")
        + (data.get("vendor") or data.get("seller", ""))
        + "|"
        + line["name"].casefold()
    )


def invoice_direction(info, nip):
    if not nip:
        return "unknown"
    seller = re.sub(r"[ -]", "", info.get("vendor") or "") == nip
    buyer = re.sub(r"[ -]", "", info.get("buyer") or "") == nip
    if seller == buyer:
        return "unknown"
    return "sale" if seller else "purchase"
