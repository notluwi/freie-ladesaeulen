// Liest Zeilen "id<TAB>lat<TAB>lon" und gibt je Apple-Eintrag "id<TAB>place-id<TAB>name<TAB>meter" aus, danach "id<TAB>fertig".
import MapKit
setvbuf(stdout, nil, _IOLBF, 0)
Task { @MainActor in
  while let zeile = readLine() {
    let t = zeile.split(separator: "\t").map(String.init)
    guard t.count == 3, let la = Double(t[1]), let lo = Double(t[2]) else { continue }
    let r = MKLocalPointsOfInterestRequest(center: .init(latitude: la, longitude: lo), radius: 100)
    r.pointOfInterestFilter = MKPointOfInterestFilter(including: [.evCharger])
    do {
      for m in try await MKLocalSearch(request: r).start().mapItems {
        guard let id = m.identifier?.rawValue else { continue }
        let c = m.placemark.coordinate
        let d = CLLocation(latitude: la, longitude: lo).distance(from: CLLocation(latitude: c.latitude, longitude: c.longitude))
        print("\(t[0])\t\(id)\t\(m.name ?? "")\t\(Int(d))")
      }
      print("\(t[0])\tfertig")
    } catch let e as MKError where e.code == .placemarkNotFound { print("\(t[0])\tfertig")
    } catch { print("\(t[0])\tfehler"); exit(1) } // gedrosselt oder offline: später fortsetzen
    try? await Task.sleep(nanoseconds: 900_000_000) // Apple erlaubt nur etwa eine Abfrage je Sekunde
  }
  exit(0)
}
dispatchMain()
