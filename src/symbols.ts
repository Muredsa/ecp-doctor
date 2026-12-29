const ns = "http://www.w3.org/2000/svg";
const marks = {
  search: "M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0",
  ok: "M5 12l4.5 4.5L19 7",
  bad: "M12 5v9m0 4.5v.15",
  warn: "M12 5v9m0 4.5v.15",
  unknown: "M10 10h2v8m-2.5 0h5M12 5v.2",
  skip: "M6 12h12",
  loading: "M12 5v7l4 2",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3",
  puzzle:
    "M10 5a2.5 2.5 0 1 1 4 0h5v5a2.5 2.5 0 1 1 0 4v5h-5a2.5 2.5 0 1 0-4 0H5v-5a2.5 2.5 0 1 1 0-4V5Z",
  external: "M6 18 18 6M7 6h11v11",
};
type Mark = keyof typeof marks;
function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
) {
  const node = document.createElementNS(ns, tag);
  for (const [name, value] of Object.entries(attrs))
    node.setAttribute(name, value);
  return node;
}
export function icon(mark: Mark) {
  const node = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  node.append(svg("path", { d: marks[mark] }));
  return node;
}

// Two interlaced rings, like the engraved border of a stamp on a document.
export function seal(mark: Mark) {
  const badge = svg("svg", {
    class: "seal",
    viewBox: "-50 -50 100 100",
    "aria-hidden": "true",
  });
  const border = svg("g", { fill: "none", "stroke-width": ".82" });
  for (let i = 0; i < 18; i++)
    border.append(
      svg("ellipse", {
        cx: "0",
        cy: "0",
        rx: "46",
        ry: "32",
        transform: "rotate(" + i * 10 + ")",
      }),
    );
  badge.append(
    border,
    svg("circle", { r: "28.5", class: "center", "stroke-width": "1" }),
  );
  const symbol = icon(mark);
  for (const a of ["x", "y"]) symbol.setAttribute(a, "-18");
  for (const a of ["width", "height"]) symbol.setAttribute(a, "36");
  badge.append(symbol);
  return badge;
}
