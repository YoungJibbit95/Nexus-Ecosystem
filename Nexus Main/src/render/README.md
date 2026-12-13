# Effekte in Nexus Main

## Neue Glasflächen

`Glass` übernimmt Theme, Rundung, Fokus und das Budget für Bewegung.
`observeSurface` teilt die Beobachter für Größe und Sichtbarkeit.
`useLowPowerMode` liefert Fenster und Karten dieselbe Einschätzung und
reagiert auf Änderungen der Systemeinstellung für reduzierte Bewegung.
Die Einstellung der App und die Freigabe des Renderers gelten zusätzlich.

Zuerst die unbewegte Variante mit den Akzentfarben gestalten. Bei Plasma
zeichnet sie den Verlauf direkt auf der Fläche. Eine bewegte Variante
verschiebt oder dreht nur den Verlauf hinter der festen Maske. Der
Weichzeichner und die Bedienelemente bleiben an ihrem Platz.
Für weitere Effekte in `components/glassEffects.css` die Regeln für
`data-nx-art-idle`, `data-art-paused` und reduzierte Bewegung ergänzen.
Permanentes `will-change` auf allen Karten oder Schaltflächen vermeiden.
In Listen mit vielen Glasflächen kann der gemeinsame Container
`data-nx-plasma-motion="interaction"` setzen. Dann bewegen sich die
Plasma-Verläufe nur bei Zeigerkontakt oder Tastaturfokus. Die anderen
Karten behalten ihren letzten Farbverlauf, auch beim Fokuswechsel.

## Hintergründe

Fenster und Vorschau verwenden `buildBackgroundLayers`. Statische Motive
liegen in `base`. Für bewegte Motive enthält `moving` ausschließlich die
Dekoration. Bei relativen Farbstopps muss die Verschiebung am Rand die
Vergrößerung ausgleichen. Bei festen Pixelradien die Fläche vergrößern,
damit sich die Radien beim Verschieben nicht ändern.

## Shader

Der Glaszweig in `panelRenderer.ts` ist zeitunabhängig. `StaticGlassPanel`
teilt einen WebGL-Kontext und kopiert das Ergebnis pro Fläche in ein
transparentes Bild. `glassBufferSize` begrenzt nur diese Bildauflösung.
Bei neuen Uniforms auch die Abhängigkeiten für das Neuzeichnen und
`setProps` ergänzen, damit sich die Flächen gegenseitig keine Werte
überschreiben. Zeitabhängige Effekte nutzen den eigenen Animationspfad
in `ThreePanelEffect`.

## Änderungen prüfen

`effects.test.mjs` prüft die Geometrie und das Pixelbudget. Für einen
Vergleich in Chromium bei gleicher Fenstergröße und identischem Theme
die zeichnenden Ebenen, Paint- und Raster-Ereignisse getrennt erfassen.
Den Fokus auf einer Karte halten, schnell ans Spaltenende scrollen und
die Systemeinstellung für reduzierte Bewegung in beide Richtungen wechseln.
Im Glasmodus darf gehaltener Fokus keine fortlaufenden Shader-Aufrufe erzeugen.
