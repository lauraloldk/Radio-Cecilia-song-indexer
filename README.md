# Radio Arkivet — Radio Cecilia

Automatisk playliste-arkiv for Radio Cecilia. En lille Node.js-server poller
RadioKing-streamens metadata hvert 10. sekund, indekserer sange/kunstnere og
viser det hele i et dashboard (`playlist.html`).

## Kom i gang

```powershell
npm start
```

Åbn derefter <http://localhost:3000> i browseren. (Du kan ikke bare åbne
`playlist.html` direkte som en fil — dashboardet henter data over HTTP, og
selve indekseringen sker i Node-processen, så serveren skal køre.)

Vil du bruge en anden port: `$env:PORT = 8080; npm start`.

## Hosting på Render

Tilføj en persistent disk til webservicen med mount path `/var/data`. Når
Render sætter miljøvariablen `RENDER=true`, læser og skriver både polleren og
dashboardet arkivet på denne disk. Uden en persistent disk overlever data
ikke nødvendigvis genstart eller deploy; Render kræver en disk-understøttende
serviceplan.

Første gang en tom datamappe bruges, kopieres de medfølgende filer fra
`data/` dertil. En mappe med eksisterende indhold overskrives ikke. Data fra
en tidligere Render-deploy uden persistent disk skal kopieres manuelt til
disken, hvis de skal bevares.

Lokalt bruges fortsat `data/`. Miljøvariablen `DATA_DIR` kan valgfrit sættes
til en anden mappe og har forrang, også på Render.

Debugsiden `/renderstatus/` viser den aktuelle sti til `songs.txt` og alle
gemte sange samt seneste polling og eventuelle fejl. Den viser også læsefejl
og ugyldige linjer. Siden er ikke med
i menuen, men er offentlig og kræver ikke login; den viser ikke, om mappen
faktisk er monteret på en persistent disk.

## Hvordan det virker

- **`config.js`** — delt konfiguration for både server og dashboard. Her
  står RadioKing stream-URL'en (`stream`) og hvor ofte der polles
  (`pollIntervalMs`, default 10000 ms). Skift radiostation ved kun at ændre
  denne ene fil.
- **`radioking.js`** — udleder RadioKings offentlige "now playing"-endpoint
  ud fra stream-URL'en og henter aktuelt spor derfra.
- **`poller.js`** — selve arkiv-logikken: sammenligner nyt spor med
  `data/current.txt`, opretter/opdaterer kunstnere, sange og dagens
  dato-fil, og afgør om en sang har "premiere".
- **`server.js`** — statisk filserver for dashboardet (`playlist.html`,
  `app.js`, `style.css`, `data/*`) og starter polling-loopet.
- **`data-dir.js`** — vælger og initialiserer den fælles datamappe.
- **`app.js` / `style.css`** — selve dashboardet (single-page app med
  hash-routing: Nu spiller, Sange, Kunstnere, Dato-arkiv).
- **`archive-stats.js`** — beregner top 10 for et år eller en måned ud fra
  dagsfilerne i den aktive datamappe, også på Render.
- **`archive-browse.js`** — henter sideinddelt sanghistorik og kunstnerliste.

## Datafiler (`data/`)

Alle filer er tekstfiler med én JSON-post pr. linje (JSON Lines), så de er
nemme at læse både for mennesker og for dashboardets JavaScript.

- `current.txt` — ét JSON-objekt: hvad der spiller lige nu.
- `songs.txt` — én linje pr. **unik** sang (kunstner + titel), med
  `playCount`, `firstSeen` (= premieretidspunkt), `lastSeen` og en liste
  `plays` med alle tidspunkter sangen er blevet spillet.
- `artists.txt` — én linje pr. kunstner, med samlet afspilningsantal.
- `dato/YYYY-MM-DD.txt` — kronologisk log over *alle* afspilninger den dag
  (inkl. gentagelser), hver linje markeret med `"premiere": true/false`.
- `dato/index.txt` — liste over alle dage der findes en logfil for.

En datofil oprettes ved første polling på dagen, også hvis der endnu ikke er
registreret sange. Datoen følger dansk tid (`Europe/Copenhagen`) uanset
serverens tidszone. Datoindekset genopbygges ud fra de eksisterende datofiler.
Hvis RadioKing ikke kan kontaktes, vil der ikke blive registreret afspilninger;
se `/renderstatus/` og serverloggen for fejl. Et kald til RadioKing afbrydes
efter 15 sekunder, så polling kan forsøges igen. Manglende historiske
afspilninger kan ikke genskabes automatisk.

Sange identificeres som `kunstner-id__sang-id` (begge "slugificeret"), så to
forskellige kunstneres sange med samme titel aldrig bliver regnet som én og
samme sang.

Jingler/stations-ID (RadioKings `forced_title`) opdaterer "Nu spiller" men
indekseres ikke som rigtige sange. Det samme gælder `Radio Cecilia` uden
kunstner. Tidligere gemte poster slettes ikke, men netop dette stations-ID
udelades fra datoarkivets top 10-lister.

Datoarkivet viser dage for det valgte år og den valgte måned samt top 10-lister
over sange og kunstnere. Månedens lister vises automatisk; årets hentes først,
når man trykker på knappen. Dagsknapperne er grå uden premierer, lysegrønne ved
1–4 og grønne ved 5 eller flere.

Sanglisten og kunstnersider viser et rotationslabel, målt over de seneste 3, 7
og 30 dage. Første regel der passer gælder:

1. **Hot Hits**: mindst 2 afspilninger på 3 dage.
2. **Vedvarende**: mindst 2 afspilninger på 7 dage.
3. **Ude af rotation**: ingen afspilninger i 30 dage.
4. **Rare hits**: præcis 1 afspilning i 30 dage, og ingen i de seneste 7 dage.
5. **Perler**: resten (højst 1 afspilning den seneste uge).

Top 10-listerne
tæller registrerede afspilninger i dagsfilerne; manglende historik kan ikke
medregnes. Sanghistorik og kunstnerlister vises sideinddelt.
Sanghistorikken og kunstnerlisten henter kun den valgte side fra serveren.
Den øvrige sangliste og kunstnerdetaljer henter stadig sang- og
kunstnerfilerne i deres helhed af browseren.
