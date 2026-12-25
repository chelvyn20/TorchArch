# <img src="TorchArch.svg" width="38" height="38" alt="TorchArch icon"> TorchArch

TorchArch is a lightweight, browser-based architecture design environment for exploring and editing PyTorch networks visually.

**Maintainer:** Chelvyn Christson Immanuel (2026)  
**License:** MIT. TorchArch is a modified fork of [Torch Canvas](https://github.com/JesseTNRoberts/torch-canvas) by Jesse Roberts. Its original code and copyright notice are retained.

## Quick start

1. Download or clone this repository.
2. Open `index.html` in a recent Chrome, Edge, Firefox, or other browser with modern JavaScript and SVG support. Chrome was used for interaction testing.
3. The included default ResidualMLP opens automatically. No Python runtime, PyTorch installation, package manager, or server is required to view and edit diagrams.

To open your own model, choose **Open / import** and paste PyTorch code or load a compatible graph JSON file. Python source is parsed, not executed by the app. Only the original generic ResidualMLP example is bundled; no weights or training data are included.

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
