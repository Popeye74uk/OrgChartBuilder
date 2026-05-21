# Local-First Org Chart Builder - Project Handover

Welcome! This document provides a comprehensive overview of the application's architecture, data schema, and custom implementations to help you onboard seamlessly.

## 1. Project Overview & Philosophy
This is a Local-First Desktop Application for building and managing organization charts. 
* **Data Ownership:** All data is saved directly to a user-selected local workspace folder as human-readable `.json` flat-files. There is no cloud, no database, and no `localStorage` dependency for core data.
* **Portability:** The entire workspace folder can be zipped, emailed, or backed up easily. Images are copied into the workspace folder so it remains self-contained.

## 2. Tech Stack
* **Framework:** Electron (Node.js backend, Chromium frontend).
* **Styling:** TailwindCSS v4 + Vanilla CSS (`src/styles.css`).
* **Rendering:** D3.js (v7) for SVG hierarchy tree rendering, zooming, and drag-and-drop.
* **Frontend Logic:** Pure Vanilla JS (`src/renderer.js`).

## 3. Directory Structure
```text
OrgChartBuilder/
├── main.js             # Electron Main Process (FS operations, Native Menus)
├── preload.js          # Electron ContextBridge (Secure IPC exposes `window.electronAPI`)
├── index.html          # Main UI Shell, Modals, Drawer, D3 Canvas container
├── package.json        # NPM scripts (`npm start`, `npm run build:css`)
├── HANDOVER.md         # This file
├── dist/
│   └── output.css      # Compiled Tailwind CSS
└── src/
    ├── styles.css      # Tailwind entry point + custom variables/classes
    └── renderer.js     # Core frontend logic (D3, state, events)
```

## 4. Local Workspace Data Schema
When a user selects a workspace, the app expects/creates the following structure:

* `config.json`: 
  ```json
  {
    "cardTheme": "standard", // or "compact"
    "spacingX": 40,
    "spacingY": 80,
    "customFields": [{ "key": "slack", "label": "Slack", "type": "text" }],
    "labels": [{ "id": "lbl_123", "text": "Board", "x": 0, "y": 0, "fontSize": 24, "color": "#E0E0E0" }]
  }
  ```
* `departments.json`:
  ```json
  [{ "id": "dept_123", "name": "Engineering", "description": "", "color": "#ef4444" }]
  ```
* `people/*.json` (One file per person, named `${sanitized_name}_${timestamp}.json`):
  ```json
  {
    "id": "John_Doe_12345",
    "name": "John Doe",
    "title": "Engineer",
    "email": "john@co.com",
    "photo": "file:///path/to/workspace/people/John_Doe_12345_photo.jpg",
    "reports_to": "Jane_Doe_67890", // null if root level
    "department_id": "dept_123",
    "is_open_role": false,
    "custom_fields": { "slack": "@johnd" }
  }
  ```

## 5. Core Features Implemented
* **D3 Hierarchical Rendering:** Auto-calculates bounding boxes, curved vertical links (`d3.linkVertical()`).
* **Drag-and-Drop Hierarchy:** Users can drag cards onto other cards to change `reports_to`, or onto the empty background to detach them (`reports_to = null`).
* **Multi-Select & Bulk Edit:** Shift+Click allows selecting multiple nodes. The drawer switches to a bulk-edit context (e.g., bulk re-assigning departments).
* **Floating Labels:** Users can add, drag, and edit custom text labels anywhere on the SVG canvas.
* **Smart File Renaming:** If a person's name is edited, the `main.js` process intelligently renames their `.json` file, their local photo file, and updates all subordinate `reports_to` pointers.
* **Local Image Uploads:** Images are copied via Node `fs` into the workspace's `/people` folder and loaded via `file://` protocols.
* **Expand/Collapse:** Native D3 sub-tree collapsing with dynamic `[+]`/`[-]` visual indicators.
* **Exporting:** High-res PNG and SVG exports directly from the SVG DOM via native Electron File Menus.
* **Undo System:** Basic 20-step deep-clone state history stack tied to `Ctrl+Z`.

## 6. Notable Custom Workarounds & Quirks (Important for V2)
1. **Electron Prompt Limitation:** Native `prompt()` blocks Electron renderers. A custom `#prompt-modal` (HTML/Promise based) handles all prompts (`customPrompt()`).
2. **D3 Drag vs Click Conflict:** D3 drag events can swallow native `click` events. In `dragstarted`/`dragged`/`dragended`, there is a `hasDragged` boolean. If `false` on mouseup, it forces a click-selection instead.
3. **SVG Pointer Events:** SVG `<text>` elements default to blocking pointer events or text-selection. `.style("pointer-events", "auto")` and invisible `<rect>` hitboxes were implemented heavily for Floating Labels to ensure they are clickable/draggable.
4. **Synthetic Root for Loose Nodes:** D3 `stratify` requires exactly 1 root node. Since we support multiple "loose" people (no manager), we inject a hidden `synthetic_root` node dynamically before passing data to D3, and then shift all `Y` coordinates up by one row to hide it visually.
5. **Electron Input Selection Bug:** Electron sometimes prevents typing in text inputs if `-webkit-user-select: none` bleeds from the body. Aggressive `!important` CSS overrides are in `index.html` to ensure `input, select, textarea` are always focusable.

## 7. Roadmap & Potential Next Steps
* **Animations:** Refine D3 transitions. Currently set to `400ms`, but enter/exit logic for D3 links/nodes can occasionally clip if dragged too fast.
* **Importing:** Needs a CSV/Excel importer that translates tabular data into the local `.json` file schema.
* **Orthogonal Lines:** A previous attempt at square/orthogonal lines had math issues with different `spacingY` values. Can be re-implemented using standard D3 stepped curves.
* **Packaging:** Setup Electron Forge to compile `.exe` / `.dmg` installers.