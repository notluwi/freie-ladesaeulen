# Freie Ladesäulen

Web-App fürs iPhone: Ladestationen mit Live-Status und Preis, für die Ladekarte von Ladeverbund+ und zum spontanen Laden ohne Karte. Kein Build, kein Server, keine Schlüssel.

## Starten

    python3 -m http.server 8123

Dann http://localhost:8123 öffnen. Tests: http://localhost:8123/tests/

Fürs iPhone muss der Ordner unter einer https-Adresse liegen (z. B. GitHub Pages, Netlify, Cloudflare Pages), weil Safari den Standort sonst nicht freigibt. Danach in Safari: Teilen, „Zum Home-Bildschirm“.

## Daten

| Was | Woher | Aktualität |
|---|---|---|
| Stationen, Status, Preise ohne Karte | [MobiData BW, OCPDB](https://api.mobidata-bw.de/ocpdb/documentation/public.json) | Status jede Minute, Preise alle 12 Stunden |
| Preise mit Karte | `KARTE` in `js/daten.js`, abgeschrieben von [ladeverbundplus.de/laden](https://ladeverbundplus.de/laden/) | **von Hand pflegen**, Stand 1. September 2026 |
| PayPal bei den Berliner Stadtwerken | [berlinerstadtwerke.de](https://berlinerstadtwerke.de/oeffentliche-ladeinfrastruktur/) | fest hinterlegt |
| Karte, Ortssuche | OpenFreeMap, Photon | |

- Verbund-Stationen erkennt die App an der Kennung `DE*LVP`. Betreibt ein Partner Säulen unter eigener Kennung, erscheinen sie nicht unter „Meine Karte“.
- Stationen ohne Live-Meldung (nur im Register der Bundesnetzagentur) sind ausgeblendet.
- Netto gemeldete Preise werden in brutto umgerechnet. Meldet eine Quelle nicht, ob netto oder brutto, gilt der Preis als brutto.
- Abfragen bleiben unter 500 Einträgen, darüber drosselt die Schnittstelle.

## Aufbau

`js/daten.js` Umrechnung und Preise, `js/api.js` Abrufe, `js/ring.js` Marker, `js/app.js` Oberfläche, `sw.js` Start bei schwachem Netz.
