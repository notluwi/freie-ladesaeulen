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
| Parkhäuser | Name oder Betreiber der Station, sonst Umriss aus OpenStreetMap in `daten/parkhaeuser.json` | von Hand: `python3 werkzeuge/parkhaeuser.py`, Stand 27. Dezember 2026 |
| Karte, Ortssuche | OpenFreeMap, Photon | |

- Verbund-Stationen erkennt die App an den Kennungen `DE*LVP` und `DE*MNV` (Mainova).
- Roaming: Mit Partner-Tarif zählen auch die Betreiber aus `ROAMING` in `js/daten.js` zu „Meine Karte“, abgelesen aus der LVPlus-App in Schwerin (WEMAG, Contipark, Qwello, Dezember 2026). Bei Qwello sind 0,65 €/kWh und die Blockiergebühr dort bestätigt. Eine amtliche Liste gibt es nicht.
- Stationen ohne Live-Meldung kommen aus dem Register der Bundesnetzagentur und tragen ein Fragezeichen. Liegt eine Live-Station näher als 30 m (selber Betreiber: 100 m), gilt der Registereintrag als doppelt.
- Netto gemeldete Preise werden in brutto umgerechnet. Meldet eine Quelle nicht, ob netto oder brutto, gilt der Preis als brutto.
- Preisstufen: €€ ab 0,50 € je kWh (AC) oder 0,60 € (DC), €€€ ab 0,65 € oder 0,85 €, Startgebühr auf 30 kWh umgelegt. Die Grenzen stehen als `STUFEN` in `js/daten.js`.
- Die Parkhaus-Kennzeichnung ist nicht vollständig: Tiefgaragen ohne passenden Namen fehlen, und Säulen direkt an der Hauswand können falsch zugeordnet sein.
- Apple Karten öffnet den eigenen Eintrag der Station, wenn ihre Place ID in `daten/apple.json` steht, sonst einen benannten Pin. Ergänzen auf dem Mac: `python3 werkzeuge/apple_eintraege.py 52.5235 13.4070 50`.
- Abfragen bleiben unter 500 Einträgen, darüber drosselt die Schnittstelle.

## Aufbau

`js/daten.js` Umrechnung und Preise, `js/api.js` Abrufe, `js/parkhaus.js` Parkhaus-Erkennung, `js/ring.js` Marker, `js/app.js` Oberfläche, `sw.js` Start bei schwachem Netz.
