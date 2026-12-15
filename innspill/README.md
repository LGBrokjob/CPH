# Innspill til møteprogrammet

Deltakerne leser programmet på GitHub Pages og kan skrive et innspill under den aktuelle saken. Navn eller initialer og tekst publiseres åpent. Møtekoden gir skrivetilgang. Den bekrefter ikke hvem som skriver. Programmet, avkrysninger og private notater ligger utenfor denne tjenesten.

## Oppsett for møteleder

[Start oppsettet i Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/LGBrokjob/CPH/tree/cph-innspill/innspill)

1. Logg inn i Cloudflare og velg GitHub-kontoen som skal eie kopien av tjenesten. Velg et nytt navn på kopien, for eksempel `cph-innspill`. Velg privat kopi dersom du får valget. Behold nettstedet i `CPH` uendret.
2. La Cloudflare opprette en ny D1-database med koblingen `DB`. Behold `AGENDA_ORIGIN` som `https://lgbrokjob.github.io` og `MEETING_ID` som `2026-12`. Ikke legg til skråstrek etter nettadressen.
3. Legg inn to forskjellige hemmeligheter under **Secrets**. Finn på nye koder. Bruk aldri kontoens passord. En passordbehandler kan lage og lagre begge.

| Felt | Hvem har koden? | Krav |
| --- | --- | --- |
| `MEETING_CODE` | Møtedeltakerne | Minst 12 tegn. Velg gjerne flere tilfeldige ord. |
| `ADMIN_CODE` | Bare møteleder | Minst 20 tegn. Bruk en tilfeldig, privat kode. |

4. Velg **Deploy**. Hvis du ser feltet **Deploy command**, skal det stå `npm run deploy`. Kommandoen oppretter tabellene og publiserer tjenesten. Cloudflare fyller inn den nye database-ID-en i kopien.
5. Åpne adressen som slutter på `.workers.dev`. Se etter **Tjenesten er klar** og prøv **Test kode**. Dette oppretter ingen innspill. Under **Administrer innspill** kan du prøve den private koden og logge ut igjen.
6. Velg **Kopier adresse**. Denne adressen er det eneste fra Cloudflare som trengs for å koble nettsiden til tjenesten. Hold begge kodene utenfor HTML, GitHub, nettadresser og chat. Del møtekoden separat med deltakerne.

Hvis oppsettet ikke spør etter de to kodene, legger du dem til som **Secret** under **Workers & Pages → cph-innspill → Settings → Variables and Secrets**. Kjør utrullingen på nytt om nødvendig. Hvis databasen mangler tabellene, velg `npm run deploy` som kommando for publisering og kjør på nytt. Opprett bare én tjeneste.

## Under møtet

Åpne **Innspill** under en sak i programmet. En besøkende oppgir møtekode og selvvalgt navn ved første innlegg. Siden husker dette i minnet til du laster siden på nytt, forlater den eller velger **Glem kode og navn**. Åpne faner som er synlige, sjekker for oppdateringer omtrent hvert 20. sekund.

Bruk bare informasjon som kan deles offentlig. Ikke legg inn pasientopplysninger eller interne vurderinger. Møteleder kan skjule et innlegg og vise det igjen. Skjuling beholder innlegget i databasen. Den kan ikke trekke tilbake kopier andre allerede har lest eller lagret.

## Koble til en HTML-side

Kopier `client/innspill.js` ved siden av møteprogrammet i GitHub Pages. Bruk UTF-8 i HTML-filen. Legg inn skriptet én gang og bytt ut eksempeladressen med din egen Worker-adresse.

```html
<meta charset="utf-8">
<script defer src="./innspill.js" data-meeting="2026-12"
        data-service="https://example.invalid"></script>
```

Plasser ett felt per sak i visningen for den aktuelle dagen.

```html
<cph-innspill sak="s01"></cph-innspill>
```

Bruk en fast, unik saks-ID som følger saken når den flyttes. ID-er må starte med en bokstav eller et tall og kan inneholde inntil 64 engelske bokstaver, tall, bindestreker og understreker. Nettleseren henter alle sakene i én felles oppdatering. Nye innspill gjengis som ren tekst.

## Neste møte

Endre `MEETING_ID` i tjenestens aktive konfigurasjon og i den nye HTML-siden. Bruk en ny møtekode og behold samme database. Tidligere møter kan fortsatt leses, men tar ikke imot nye innspill. Administrasjonssiden gjelder aktivt møte. Ta stilling til hvor lenge gamle innlegg skal lagres. Endre møtekoden med én gang hvis den er kommet på avveie.

## Lokal kontroll for utviklere

Bruk Node.js 22 eller nyere. Kjør `npm ci` og `npm test` i denne mappen. Testene bruker en midlertidig lokal D1-database og lager tilfeldige testkoder. De endrer ingen nettjeneste. For lokal visning kan du kopiere `.dev.vars.example` til `.dev.vars`, fylle ut med lokale testverdier og kjøre `npm run dev`. Bruk testverdier som ikke er i bruk på nettet.

Kildekode og driftsinnstillinger for den utplasserte tjenesten ligger i kopien som Cloudflare oppretter. Senere endringer i denne malen oppdaterer ikke kopien automatisk.
