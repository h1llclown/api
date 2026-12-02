# API-arkitektur och stresstester

## Arkitektur

```mermaid
flowchart LR
    Client["API-klient"]
    Host["AppHost / .NET Aspire"]
    Shared["Shared<br/>modeller och datatjänst"]
    Authority["JWT-utfärdare"]

    subgraph External["External API-process | api.csproj"]
        ExternalAuth["API-nyckelmiddleware"]
        ExternalEndpoints["/api/external/animals<br/>lista och hämta"]
        ExternalService["ExternalAnimalService<br/>offentliga profiler"]
        ExternalStore["AnimalDataService-instans<br/>ConcurrentDictionary i minnet"]
        ExternalPartner["PartnerApi HttpClient<br/>API-nyckelhanterare"]
        ExternalAuth --> ExternalEndpoints --> ExternalService --> ExternalStore
    end

    subgraph Internal["Internal API-process | InternalApi.csproj"]
        JwtAuth["JWT Bearer-autentisering"]
        InternalEndpoints["/api/internal/animals<br/>lista, hämta, skapa, ta bort"]
        InternalService["InternalAnimalService<br/>registerposter"]
        InternalStore["AnimalDataService-instans<br/>ConcurrentDictionary i minnet"]
        InternalPartner["InternalPartnerApi HttpClient<br/>Bearer-hanterare"]
        JwtAuth --> InternalEndpoints --> InternalService --> InternalStore
    end

    Host -. startar .-> External
    Host -. startar .-> Internal
    Client -->|X-API-Key| ExternalAuth
    Client -->|Bearer-token| JwtAuth
    Authority -. validerar token .-> JwtAuth
    External -. projektberoende .-> Shared
    Internal -. projektberoende .-> Shared
    External -. registrerad, ej anropad i nuvarande kod .-> ExternalPartner
    Internal -. registrerad, ej anropad i nuvarande kod .-> InternalPartner
```

`AppHost` startar projekten som separata processer. Båda använder samma klassbibliotek, men registrerar var sin singleton av `AnimalDataService`. Datatjänsten är lokal för processen och använder en `ConcurrentDictionary`; det finns ingen gemensam databas eller delad lagring mellan API:erna. Data försvinner därför vid omstart och poster skapade via Internal API blir inte automatiskt synliga i External API.

External API autentiserar anrop med `X-API-Key`. Internal API använder JWT Bearer och kräver autentisering på hela endpointgruppen. Partnerklienterna och deras delegating handlers är registrerade, men inga anrop till dem finns i de nuvarande endpointflödena.

## Stresstester

### Körbar belastningskörning (k6)

Skriptet [`load-tests/animals.js`](../load-tests/animals.js) belastar samtidigt:

- External API: listning med giltig API-nyckel.
- Internal API: listning och skapa–hämta–ta bort för varje iteration med Bearer-token.

Kör båda API:erna lokalt (External API på `http://localhost:5007`, Internal API på `http://localhost:5099`) och ange giltiga testuppgifter:

```powershell
dotnet run --project .\api.csproj
# I en andra terminal:
dotnet run --project .\InternalApi\InternalApi.csproj
# I terminalen där k6 körs:
$env:EXTERNAL_API_KEY = "<test-api-key>"
$env:INTERNAL_BEARER_TOKEN = "<test-access-token>"
k6 run .\load-tests\animals.js
```

Konfigurera Internal API med en riktig testutfärdare och audience innan du begär en giltig token; standardvärdena är platshållare.

Valfria miljövariabler: `EXTERNAL_API_URL` och `INTERNAL_API_URL`. Kör endast mot en lokal eller uttryckligen avsedd testmiljö. Skriptets startvärden är 10, 50 och 100 samtidiga virtuella användare. Inledande riktvärden är högst 1 % misslyckade HTTP-anrop, p95 under 750 ms och p99 under 1 500 ms. Dessa är testförslag, inte fastställda produktions-SLO:er; anpassa dem efter krav och testmiljö.

Belastningskörningen håller inte en stor dataset: External API saknar en seed-väg och interna poster tas bort efter varje iteration. För att mäta listprestanda med realistiska datamängder behöver testmiljön först kunna seed:a data.

### Funktionella scenarier att verifiera

| Scenario | Förväntat resultat |
|---|---|
| Anropa extern listning med giltig API-nyckel | `200`; svaret är en JSON-lista. |
| Anropa extern API utan eller med felaktig API-nyckel | `401`; skyddat innehåll returneras inte. |
| Anropa intern API utan eller med ogiltig/utgången Bearer-token | `401`. |
| Skapa en giltig intern post och hämta den med dess ID | `201` följt av `200`; ID och fält stämmer. |
| Hämta en existerande post via External API | `200` med offentlig profil. I nuvarande kod saknas en väg att skapa/seed:a data i External API, så ett lyckat `200`-fall kräver att testdata tillförs där. |
| Skapa en post med saknade obligatoriska fält eller för långa värden | Valideringsfel (`400`); ingen post skapas. |
| Ta bort en befintlig post och hämta den igen | `204` vid borttagning och `404` vid efterföljande hämtning. |
| Hämta ett okänt GUID från respektive API | `404`. |
| Skapa många poster parallellt med unika namn och sedan lista dem | Unika ID:n, inga förlorade skapanden och sortering enligt namn. |
| Skapa via Internal API och leta efter posten i External API | Verifiera förväntad datadelning. Med nuvarande separata in-memory-instanser finns posten inte i External API. |
| Starta om en API-process och lista poster igen | Bekräfta om dataförlust är acceptabel. Nuvarande in-memory-lagring återställs vid omstart. |
| Prova tenant-, roll- och gruppbehörigheter för interna anrop | Bekräfta förväntad isolering. Konfigurationen i rotens `appsettings.json` beskriver tenant-/rollregler, men Internal API kopplar i nuläget endast på generell JWT-autentisering och `RequireAuthorization`; reglerna tillämpas inte av endpointkoden. |

Kör negativa autentiseringsfall separat från k6-skriptets prestandatrösklar: förväntade `401`-svar räknas inte som framgångsrika anrop i belastningsskriptet.
