import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import { writeClipboardTextSafely } from "@nexus/core/canvas/markdownSafety";

type CalculatorInput = {
  l: string;
  v: number;
  min: number;
  max: number;
  step?: number;
  color?: string;
};

type CalculatorItem = {
  name: string;
  fn: (a: number, b: string, c: number) => string;
  inputs: CalculatorInput[];
};

type CalculatorCategory = {
  cat: string;
  items: CalculatorItem[];
};

const CALC_CATS: CalculatorCategory[] = [
  {
    cat: "Spacing",
    items: [
      { name: "px -> rem", fn: (a) => `${(a / 16).toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}rem`, inputs: [{ l: "px", v: 16, min: 1, max: 200 }] },
      { name: "rem -> px", fn: (a) => `${a * 16}px`, inputs: [{ l: "rem", v: 1, min: 0.1, max: 20, step: 0.125 }] },
      { name: "8pt Grid", fn: (a) => `${Math.round(a / 8) * 8}px`, inputs: [{ l: "px", v: 20, min: 1, max: 200 }] },
      { name: "4pt Grid", fn: (a) => `${Math.round(a / 4) * 4}px`, inputs: [{ l: "px", v: 14, min: 1, max: 200 }] },
    ],
  },
  {
    cat: "Color",
    items: [
      {
        name: "Hex -> RGB",
        fn: (_, s) => {
          const r = parseInt(s.slice(1, 3), 16);
          const g = parseInt(s.slice(3, 5), 16);
          const b = parseInt(s.slice(5, 7), 16);
          return `rgb(${r}, ${g}, ${b})`;
        },
        inputs: [{ l: "hex", v: 0, color: "#007AFF", min: 0, max: 100 }],
      },
      {
        name: "Hex -> RGBA",
        fn: (a, s) => {
          const r = parseInt(s.slice(1, 3), 16);
          const g = parseInt(s.slice(3, 5), 16);
          const b = parseInt(s.slice(5, 7), 16);
          return `rgba(${r}, ${g}, ${b}, ${(a / 100).toFixed(2)})`;
        },
        inputs: [
          { l: "alpha%", v: 80, min: 0, max: 100 },
          { l: "hex", v: 0, color: "#007AFF", min: 0, max: 0 },
        ],
      },
      {
        name: "Contrast",
        fn: (_, s) => {
          if (!/^#[0-9a-fA-F]{6}$/.test(s)) return "-";
          const convert = (x: number) =>
            x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          const r = parseInt(s.slice(1, 3), 16) / 255;
          const g = parseInt(s.slice(3, 5), 16) / 255;
          const b = parseInt(s.slice(5, 7), 16) / 255;
          const lum = 0.2126 * convert(r) + 0.7152 * convert(g) + 0.0722 * convert(b);
          const ratio = 1.05 / (lum + 0.05);
          return `${ratio.toFixed(2)}:1 (${ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA Lg" : "Fail"})`;
        },
        inputs: [{ l: "hex", v: 0, color: "#333333", min: 0, max: 0 }],
      },
    ],
  },
  {
    cat: "Typography",
    items: [
      { name: "Line Height", fn: (a) => `${(a * 1.5).toFixed(0)}px / 1.5em`, inputs: [{ l: "font-size px", v: 16, min: 8, max: 72 }] },
      { name: "Clamp()", fn: (a, _, b) => `clamp(${a}px, ${((a + b) / 2 / 16).toFixed(2)}rem, ${b}px)`, inputs: [{ l: "min px", v: 14, min: 8, max: 100 }, { l: "max px", v: 24, min: 8, max: 100 }] },
      { name: "Tracking", fn: (a, _, b) => `${(a / b).toFixed(4)}em`, inputs: [{ l: "spacing px", v: 1, min: 0, max: 20, step: 0.5 }, { l: "font-size", v: 16, min: 8, max: 72 }] },
    ],
  },
  {
    cat: "Layout",
    items: [
      { name: "Golden ratio", fn: (a) => `${(a * 1.618).toFixed(1)}px / ${(a / 1.618).toFixed(1)}px`, inputs: [{ l: "value px", v: 100, min: 1, max: 1000 }] },
      {
        name: "Aspect",
        fn: (a, _, b) => {
          const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
          const d = gcd(Math.round(a), Math.round(b));
          return `${Math.round(a / d)} / ${Math.round(b / d)}`;
        },
        inputs: [{ l: "width", v: 1920, min: 1, max: 9999 }, { l: "height", v: 1080, min: 1, max: 9999 }],
      },
      { name: "Viewport%", fn: (a, _, b) => `${((a / b) * 100).toFixed(2)}vw`, inputs: [{ l: "element px", v: 320, min: 1, max: 3000 }, { l: "viewport", v: 1440, min: 320, max: 3840 }] },
    ],
  },
  {
    cat: "Animation",
    items: [
      { name: "FPS -> ms", fn: (a) => `${(1000 / a).toFixed(2)}ms`, inputs: [{ l: "fps", v: 60, min: 1, max: 240 }] },
      { name: "Stagger", fn: (a, _, b) => `${a * b}ms total`, inputs: [{ l: "delay ms", v: 40, min: 1, max: 500 }, { l: "items", v: 6, min: 1, max: 50 }] },
      { name: "Spring", fn: (a) => `~${(Math.sqrt(1 / a) * 1000).toFixed(0)}ms`, inputs: [{ l: "stiffness", v: 300, min: 1, max: 2000 }] },
    ],
  },
];

function CalcItem({ item }: { item: CalculatorItem }) {
  const [values, setValues] = useState(() => item.inputs.map(input => input.color ?? String(input.v)));
  const [status, report] = useState("");
  const change = (index: number, value: string) => {
    report("");
    setValues(current => current.map((field, at) => at === index ? value : field));
  };
  const valid = item.inputs.map((input, index) => {
    const text = values[index];
    if (input.color) return /^#[a-f0-9]{6}$/i.test(text);
    const number = Number(text);
    return !!text && Number.isFinite(number) && number >= input.min && number <= input.max;
  });
  const color = values[item.inputs.findIndex(input => input.color)] || "";
  const result = valid.every(Boolean) ? item.fn(Number(values[0]), color, Number(values[1])) : "";

  return <article className="nd-calc">
    <strong>{item.name}</strong>
    {item.inputs.map((input, index) => (
      <div key={input.l}>
        <small>{input.l}</small>
        <div>
          {input.color && <input type="color" aria-label={item.name + " Farbauswahl"}
            value={valid[index] ? values[index] : input.color} onChange={event => change(index, event.target.value)}/>}
          <input type={input.color ? "text" : "number"} aria-label={item.name + " " + input.l}
            aria-invalid={!valid[index]} autoCapitalize="off" autoCorrect="off"
            inputMode={input.color ? "text" : "decimal"} value={values[index]} min={input.min} max={input.max}
            step={input.step || 1} onChange={event => change(index, event.target.value)}/>
        </div>
        {!valid[index] && <small>{input.color ? "Beispiel #007AFF" : "Gültig von " + input.min + " bis " + input.max}</small>}
      </div>
    ))}
    <div className="nd-result">
      <output>{result || "–"}</output>
      <button disabled={!result} aria-label={item.name + " kopieren"} onClick={async () =>
        report(await writeClipboardTextSafely(result) ? "Kopiert" : "Bitte kopiere den Wert manuell.")}>
        {status === "Kopiert" ? <Check size={18}/> : <Copy size={18}/>}
      </button>
    </div>
    {status && <small role="status">{status}</small>}
  </article>;
}

export function DevToolsCalculatorSection() {
  const [category, select] = useState(0);
  return <div className="nd-calculators">
    <select value={category} aria-label="Rechnerkategorie" onChange={event => select(Number(event.target.value))}>
      {CALC_CATS.map(({ cat }, index) => <option key={cat} value={index}>{cat}</option>)}
    </select>
    <div key={category}>
      {CALC_CATS[category].items.map(item => <CalcItem key={item.name} item={item}/>)}
    </div>
  </div>;
}
