# TorchArch V1.5

TorchArch is a lightweight, browser-based architecture design environment for exploring and editing PyTorch networks visually.

**Maintainer:** Chelvyn Christson Immanuel (2026)  
**License:** MIT. TorchArch is a modified fork of [Torch Canvas](https://github.com/JesseTNRoberts/torch-canvas) by Jesse Roberts. Its original code and copyright notice are retained.

## Quick start

1. Download or clone this repository.
2. Open `index.html` in a recent Chrome, Edge, Firefox, or other browser with modern JavaScript and SVG support. Chrome was used for interaction testing.
3. The included default ResidualMLP opens automatically. No Python runtime, PyTorch installation, package manager, or server is required to view and edit diagrams.

To open your own model, choose **Open / import** and paste PyTorch code or load a compatible graph JSON file. Python source is parsed, not executed by the app. The default is the upstream generic ResidualMLP; other upstream generic examples are bundled. No weights or training data are included.

## Workflows

- **Overview and detail:** Drag the **Detail** slider from 0 to 3 to build a separate hierarchy preview. The source model remains available in its own tab; **← Model** returns to it.
- **Selective hierarchy:** Choose **Open** on a block (or double-click it). **← Parent** returns to the enclosing block. Blocks can be edited as definitions in the normal editor.
- **Canvas and code:** **Canvas** focuses the diagram; **Panels** restores the component palette and PyTorch editor. Pan empty space, zoom with the controls, and press **Fit** to see the full graph.
- **Tensor shapes:** Inspect shapes using the labels, port tooltips and details. Compact multiport cards display input/output counts and retain full shape information.
- **Light and dark:** Use the Light/Dark control to switch themes.
- **Export:** Save an SVG diagram or export supported model code through the existing editor. Keep copies of your work; diagram storage is browser-local.

## Limitations and privacy

This is a design and inspection tool, not a neural-network execution engine. A custom operator may be opaque to the shape engine; inferred contract dimensions are not proof of executable equivalence. Graphs explicitly named with `DIAGRAM_ONLY` or containing `UNIMPLEMENTED_` operator markers are labeled diagram-only. Their variance and model export are disabled; SVG export remains available. `HIERARCHICAL_DIAGRAM_ONLY` marks a diagram that opts into compact hierarchical presentation and an initial readable layout; Undo restores imported positions.

Deeply expanded diagrams can be dense. Prefer the collapsed overview and selective drilldown for reading large architectures. The app itself is static and can run offline. It does not upload a graph automatically. Explicitly opening a remote model URL requests that URL. Links made by a hosted copy can contain the model in the URL fragment; do not share them for confidential projects. Offline users should export a local file rather than create a share link.

## Credits and license

TorchArch's interface, hierarchy preview, compact presentation, and theme changes build upon Torch Canvas. The original Torch Canvas source and generic default model are credited to Jesse Roberts under MIT. TorchArch modifications are copyright (c) 2026 Chelvyn Christson Immanuel. See [LICENSE](LICENSE) for both notices and the complete permission terms.

## V1.5 additions

- Auto-layout and connector routing use deterministic orthogonal routes, straight arrowhead approaches, and obstacle-aware spacing.
- Selection without dragging preserves the settled connector geometry; incoming and outgoing visual port positions are separated when they conflict, without changing logical port identifiers.
- Dense graphs can still contain crossings or overlapping parallel segments. The router is a bounded heuristic, not a guarantee of optimal layout.

## V1.4 additions

- Faster large-graph rendering through per-render edge/node indices, cached geometry, and viewport-only zoom/pan updates.
- Read-only linked Python source explorer: load explicit files or a project folder, Ctrl+double-click a class identifier, and Back to return. Dynamic imports and ambiguous definitions are not resolved. Python is not executed.
- Optional local dependency-free Node.js CLI: use `node torcharch.cjs help` (or `torcharch.cmd help` on Windows), `inspect`, `validate`, `patch`, `export`, and `preview`. Writes use new destinations only. No Python runtime is required for diagram inspection.

## Upgrade and privacy

Existing browser storage key families are unchanged. Export important graph JSON before switching versions, browser profile, or file path, because browser origins (especially file URLs) can isolate storage. Startup recovery is best-effort, not a permanent backup.

The browser may retrieve a model only from a user-provided URL, or look for optional examples on its own origin (read-only GET). Library customizations are browser-local only. Hosted library read-only loading cannot upload or delete files; saving and deleting custom definitions remain local. The program does not automatically upload a model. A hosted share link can contain your graph in its URL fragment; treat that link as confidential. Linked-source previews explicitly embed the selected source text; do not publish them or private graph exports. The public repository contains only generic application files and bundled upstream examples, not private project sources or browser profiles.
