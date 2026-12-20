// A sample UbikNote plugin. Copy this folder to `.workspace-md/plugins/simple-chart/`
// in a workspace, then enable it in Settings → Plugins.
//
// ```bars
// Apples: 12
// Pears: 7
// Plums: 3.5
// ```

function el(tag, attrs, text) {
  var node = document.createElement(tag);
  for (var k in attrs || {}) node.setAttribute(k, attrs[k]);
  if (text !== undefined) node.textContent = text;
  return node;
}

axisnote.registerCodeBlock("bars", function (source, root, ctx) {
  var rows = source
    .split("\n")
    .map(function (line) {
      var m = /^\s*(.+?)\s*[:：]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(line);
      return m ? { label: m[1], value: Number(m[2]) } : null;
    })
    .filter(Boolean);
  if (rows.length === 0) {
    root.appendChild(el("p", { style: "opacity:.6;font-size:13px" }, "「ラベル: 数値」の行を書くと、横棒グラフになります。"));
    return;
  }
  var max = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.value); })) || 1;
  var bar = ctx.theme === "dark" ? "#60a5fa" : "#2563eb";
  var table = el("div", { style: "display:grid;grid-template-columns:max-content 1fr max-content;gap:6px 10px;align-items:center;font-size:13px;padding:4px 0" });
  rows.forEach(function (r) {
    table.appendChild(el("span", {}, r.label));
    var track = el("div", { style: "height:12px;border-radius:6px;background:rgba(127,127,127,.15)" });
    track.appendChild(el("div", { style: "height:100%;border-radius:6px;background:" + bar + ";width:" + (Math.abs(r.value) / max) * 100 + "%" }));
    table.appendChild(track);
    table.appendChild(el("span", { style: "font-variant-numeric:tabular-nums;opacity:.7" }, String(r.value)));
  });
  root.appendChild(table);
});

axisnote.registerCommand("note-stats", function (root, ctx) {
  if (!ctx.note) {
    root.appendChild(el("p", {}, "ノートを開いてから実行してください。"));
    return;
  }
  var text = ctx.note.text;
  var stats = [
    ["ノート", ctx.note.path],
    ["文字数", text.replace(/\s/g, "").length],
    ["行数", text.split("\n").length],
    ["見出し", (text.match(/^#{1,6}\s/gm) || []).length],
    ["タスク（完了 / 全体）", (text.match(/^\s*[-*+] \[[xX]\]/gm) || []).length + " / " + (text.match(/^\s*[-*+] \[[ xX]\]/gm) || []).length],
    ["リンク", (text.match(/\[\[[^\]]+\]\]/g) || []).length],
  ];
  var dl = el("dl", { style: "display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0;font-size:14px" });
  stats.forEach(function (s) {
    dl.appendChild(el("dt", { style: "opacity:.6" }, s[0]));
    dl.appendChild(el("dd", { style: "margin:0;font-variant-numeric:tabular-nums;word-break:break-all" }, String(s[1])));
  });
  root.appendChild(dl);
});
