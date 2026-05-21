# OrgChartBuilder 🏢✨

A premium, professional-grade, **Local-First Desktop Application** for building, managing, and visualizing interactive organization charts. Built with Electron, TailwindCSS, and D3.js.

![Banner](https://images.unsplash.com/photo-1531538606174-0f90ff5dce83?q=80&w=1200&auto=format&fit=crop)

---

## 🌟 Philosophy & Core Strengths

* **Local-First Data Ownership:** All data is saved directly to a user-selected local workspace folder as human-readable, flat `.json` files. There are no databases, cloud accounts, or third-party servers required.
* **Complete Portability:** The workspace folder is fully self-contained. It can be zipped, emailed, backed up, or shared easily. Photos are copied directly into the workspace under the `people/` folder.
* **Enterprise-Ready Performance:** Utilizing dynamic synthetic roots, the application can effortlessly render complex hierarchical networks, loose/manager-less nodes, and custom floating text annotations.
* **Premium Glassmorphic UX:** Features a state-of-the-art dark/light mode, smooth CSS micro-animations, glassmorphic layout panels, and responsive drag-and-drop operations that make mapping team structures delightful.

---

## 🚀 Key Features

* **Interactive D3 Canvas:** Vertical tree layouts with curved lines (`d3.linkVertical`), smooth pan-and-zoom controls, and instant layout fitting.
* **Drag-and-Drop Restructuring:** Intuitively re-parent personnel nodes by dragging cards onto new managers, or drag them onto the canvas background to detach them into manager-less status.
* **Keyboard-Centric Navigation:** Move between sibling, parent, and child cards using arrow keys. Press `Enter` to edit and `Escape` to close drawers or settings.
* **Floating Text Annotations:** Add, customize, and drag free-floating text labels anywhere on the canvas to annotate sections, divisions, or projects. You can also bind labels to follow specific personnel cards.
* **Smart Asset & Profile Sync:** Changing an employee's name automatically renames their `.json` record and local photo asset on disk, cascading update pointers to all subordinate reporting child nodes to prevent broken links.
* **Automatic Photo Management:** Supports local image uploading and caching. Deleting a profile automatically sweeps the local workspace and purges the associated orphaned photo files.
* **Settings & Custom Fields:** Define custom metadata fields (like Slack handle, Hire Date, or Location) that instantly appear on all profile sheets. Add departments with custom color swatches.
* **Universal Command Palette:** Press `Ctrl + K` or `Ctrl + P` to trigger a spotlight search bar to instantly jump to people, change theme styles, or trigger app commands.
* **High-Res Exports:** Native Electron file-saving integration for high-definition vector `SVG` and raster `PNG` exports.
* **Deep History Stack:** 20-step deep-cloning undo/redo history system mapped directly to `Ctrl + Z`.

---

## 📁 Workspace Data Schema

When you open or create a workspace directory, the application structures data as follows:

```text
workspace-folder/
├── config.json               # Spacing, active card theme, labels, custom fields
├── departments.json          # Custom departments & color hex codes
└── people/                   # Directory containing employee profiles
    ├── John_Doe_171630.json  # Individual profile flat-file
    └── John_Doe_171630_photo.png # Copied local photo asset
```

### Profile JSON Sample (`people/*.json`)
```json
{
  "id": "John_Doe_171630",
  "name": "John Doe",
  "title": "Senior software Engineer",
  "email": "john.doe@company.com",
  "photo": "file:///C:/path/to/workspace/people/John_Doe_171630_photo.png",
  "reports_to": "Jane_Smith_162540",
  "department_id": "dept_12345",
  "is_open_role": false,
  "custom_fields": {
    "slack": "@johndoe"
  }
}
```

---

## 🛠️ Installation & Setup

Ensure you have [Node.js](https://nodejs.org/) installed on your machine.

1. **Clone the Repository:**
   ```bash
   git clone https://github.com/Popeye74uk/OrgChartBuilder.git
   cd OrgChartBuilder
   ```

2. **Install Dependencies:**
   ```bash
   npm install
   ```

3. **Compile Styles & Launch App:**
   ```bash
   npm start
   ```

---

## ⌨️ Global Hotkeys & Shortcuts

| Action | Shortcut |
| :--- | :--- |
| **Undo Last Action** | `Ctrl + Z` (Edit Mode) |
| **Command Palette** | `Ctrl + P` or `Ctrl + K` |
| **Save Profile Changes** | `Ctrl + S` or `Enter` (inside Drawer Input) |
| **Discard Profile Edits** | `Escape` (inside Drawer Input) |
| **Close Settings Panel** | `Escape` (inside Settings Modal) |
| **Keyboard Navigation** | `Arrow Keys` (across canvas node selections) |
| **Open Card in Drawer** | `Enter` (when card is selected via keys) |

---

## 📝 Technologies Used

* **Desktop Shell:** Electron (v30+)
* **Graph Engine:** D3.js (v7.9+)
* **CSS Framework:** TailwindCSS v4
* **App Code:** Vanilla JavaScript & HTML5
