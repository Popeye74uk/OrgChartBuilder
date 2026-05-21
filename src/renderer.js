/**
 * Local-First Org Chart Builder - Renderer
 * This file handles all data persistence, DOM manipulation, and D3.js SVG rendering.
 */

// =========================================================================
// APPLICATION STATE REGISTRY
// =========================================================================

/**
 * Absolute directory path of the active workspace.
 * @type {string|null}
 */
let workspaceDir = null;

/**
 * Flag denoting if the interface is in read-only (false) or administrative edit mode (true).
 * @type {boolean}
 */
let editMode = false;

/**
 * Global database payload. Adheres to flat-file JSON schema definitions.
 * @type {{
 *   config: {
 *     customFields: Array<{key: string, label: string, type: string}>,
 *     labels: Array<{id: string, text: string, x: number, y: number, fontSize: number, color: string}>,
 *     cardTheme: string,
 *     linkStyle: string,
 *     spacingX: number,
 *     spacingY: number
 *   },
 *   departments: Array<{id: string, name: string, description: string, color: string}>,
 *   people: Array<{
 *     id: string,
 *     name: string,
 *     title: string,
 *     email: string,
 *     photo: string,
 *     reports_to: string|null,
 *     department_id: string,
 *     is_open_role: boolean,
 *     custom_fields: Object<string, string>
 *   }>
 * }}
 */
let appData = { 
  config: { 
    customFields: [], 
    labels: [], 
    cardTheme: 'standard', 
    linkStyle: 'curved', 
    spacingX: 40, 
    spacingY: 80 
  }, 
  departments: [], 
  people: [] 
};

/**
 * Set containing active multiple-selection identifiers.
 * Supports Shift+Click bulk adjustments.
 * @type {Set<string>}
 */
let selectedNodeIds = new Set();

/**
 * Active selected floating text canvas label ID.
 * @type {string|null}
 */
let selectedLabelId = null;

/**
 * State history stack for the 20-step undo buffer.
 * @type {Array<Object>}
 */
let historyStack = [];

/**
 * Set containing node identifiers whose hierarchical subtree is collapsed in D3 view.
 * @type {Set<string>}
 */
let collapsedNodes = new Set();

/**
 * Lowercased and trimmed search token filtering D3 view hierarchy.
 * @type {string}
 */
let searchTerm = "";

/**
 * Timeout reference for the delayed hover popover card.
 * @type {number|null}
 */
let hoverTimeout = null;

/**
 * Active hovered D3 node datum representing the displayed popover record.
 * @type {Object|null}
 */
let activeHoveredNode = null;

/**
 * Built-in default color palettes for auto-assigning department theme codes.
 * @type {Array<string>}
 */
const defaultDeptColors = ["#ef4444", "#f97316", "#f59e0b", "#eab308", "#84cc16", "#22c55e", "#10b981", "#14b8a6", "#06b6d4", "#0ea5e9", "#3b82f6", "#6366f1", "#8b5cf6", "#a855f7", "#d946ef", "#ec4899", "#f43f5e"];

/**
 * Retrieves the color assigned to a specific department.
 * Generates an algorithmic hash fallback based on name to ensure uniform color stability.
 * @param {string} id - The department ID.
 * @returns {string} Hex color string.
 */
function getDeptColor(id) {
  if (!id) return "#444";
  const dept = appData.departments.find(d => d.id === id);
  if (dept && dept.color) return dept.color;
  
  let hash = 0;
  for(let i=0; i<id.length; i++) hash = id.charCodeAt(i) + ((hash << 5) - hash);
  return defaultDeptColors[Math.abs(hash) % defaultDeptColors.length];
}

// =========================================================================
// DOM ELEMENTS CACHE REGISTER
// =========================================================================
const els = {
  workspacePath: document.getElementById('workspace-path'),
  searchInput: document.getElementById('search-input'),
  btnToggleEdit: document.getElementById('btn-toggle-edit'),
  modeView: document.getElementById('mode-view'),
  modeEdit: document.getElementById('mode-edit'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  editActions: document.getElementById('edit-actions'),
  btnFit: document.getElementById('btn-fit'),
  btnZoomIn: document.getElementById('btn-zoom-in'),
  btnZoomOut: document.getElementById('btn-zoom-out'),
  saveStatus: document.getElementById('save-status'),
  profileDrawer: document.getElementById('profile-drawer'),
  drawerOverlay: document.getElementById('drawer-overlay'),
  drawerTitle: document.getElementById('drawer-title'), // Cached here to ensure consistent selection
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  drawerContent: document.getElementById('drawer-content'),
  drawerFooter: document.getElementById('drawer-footer'),
  btnSaveProfile: document.getElementById('btn-save-profile'),
  btnDeleteProfile: document.getElementById('btn-delete-profile'),
  settingsModal: document.getElementById('settings-modal'),
  btnSettings: document.getElementById('btn-settings'),
  btnCloseSettings: document.getElementById('btn-close-settings'),
  customFieldsList: document.getElementById('custom-fields-list'),
  btnAddField: document.getElementById('btn-add-field'),
  settingCardTheme: document.getElementById('setting-card-theme'),
  settingLinkStyle: document.getElementById('setting-link-style'),
  settingSpacingX: document.getElementById('setting-spacing-x'),
  settingSpacingY: document.getElementById('setting-spacing-y'),
  btnUndo: null
};

/**
 * Creates a custom blocking prompt using HTML/CSS to bypass Electron's native prompt limitations.
 * @param {string} title - The prompt question.
 * @param {string} [defaultValue=''] - Optional default value.
 * @returns {Promise<string|null>} The inputted string or null if canceled.
 */
function customPrompt(title, defaultValue = '') {
  return new Promise((resolve) => {
    const modal = document.getElementById('prompt-modal');
    const titleEl = document.getElementById('prompt-title');
    const inputEl = document.getElementById('prompt-input');
    const btnCancel = document.getElementById('prompt-cancel');
    const btnConfirm = document.getElementById('prompt-confirm');

    titleEl.textContent = title;
    inputEl.value = defaultValue;
    modal.classList.remove('hidden');
    
    // Defer focus/selection to ensure browser layout completes reflow
    // and click bubbling doesn't steal focus back.
    setTimeout(() => {
      inputEl.focus();
      inputEl.select();
    }, 50);

    const cleanup = () => {
      modal.classList.add('hidden');
      btnCancel.removeEventListener('click', onCancel);
      btnConfirm.removeEventListener('click', onConfirm);
      inputEl.removeEventListener('keydown', onKeyDown);
    };

    const onCancel = () => { cleanup(); resolve(null); };
    const onConfirm = () => { cleanup(); resolve(inputEl.value); };
    const onKeyDown = (e) => {
      if (e.key === 'Enter') onConfirm();
      if (e.key === 'Escape') onCancel();
    };

    btnCancel.addEventListener('click', onCancel);
    btnConfirm.addEventListener('click', onConfirm);
    inputEl.addEventListener('keydown', onKeyDown);
  });
}

// =========================================================================
// PREMIUM UX HELPERS: POPOVERS & DRAG PREVIEWS
// =========================================================================

/**
 * Handles node group pointer entry. Initiates the 500ms delay countdown to trigger the popover.
 * @param {MouseEvent} event - The mouse event.
 * @param {Object} d - The D3 node datum.
 * @returns {void}
 */
function handleNodeMouseEnter(event, d) {
  if (editMode) return; // Disable popovers in edit mode to prevent conflict with dragging
  if (hoverTimeout) clearTimeout(hoverTimeout);
  activeHoveredNode = d;

  // Cache coordinate system relative to container
  const clientX = event.clientX;
  const clientY = event.clientY;

  hoverTimeout = setTimeout(() => {
    if (activeHoveredNode === d) {
      showPopover(clientX, clientY, d);
    }
  }, 500);
}

/**
 * Handles node group pointer exit. Cancels the hover countdown and hides any active popovers.
 * @returns {void}
 */
function handleNodeMouseLeave() {
  if (hoverTimeout) {
    clearTimeout(hoverTimeout);
    hoverTimeout = null;
  }
  activeHoveredNode = null;
  hidePopover();
}

/**
 * Renders and positions the floating glassmorphic popover card with detailed personnel attributes.
 * @param {number} clientX - The screen coordinate X of the mouse trigger.
 * @param {number} clientY - The screen coordinate Y of the mouse trigger.
 * @param {Object} d - The D3 node datum.
 * @returns {void}
 */
function showPopover(clientX, clientY, d) {
  const popover = document.getElementById("hover-popover");
  if (!popover) return;

  const dept = appData.departments.find(dp => dp.id === d.data.department_id);
  const deptName = dept ? dept.name : "No Department";
  const deptColor = getDeptColor(d.data.department_id);
  const isGhost = d.data.is_open_role === true;

  // Calculate direct report count
  const directReportsCount = d.children ? d.children.length : (d._children ? d._children.length : 0);
  
  // Calculate total subtree reports count recursively
  function countAllReports(nodeId) {
    let count = 0;
    appData.people.forEach(p => {
      if (p.reports_to === nodeId) {
        count += 1 + countAllReports(p.id);
      }
    });
    return count;
  }
  const totalSubtreeCount = countAllReports(d.id);

  const avatarHtml = (d.data.photo && !isGhost) 
    ? `<img src="${d.data.photo}" class="w-12 h-12 rounded-full object-cover border border-[var(--color-border-subtle)] shrink-0">`
    : `<div class="w-12 h-12 rounded-full bg-[var(--color-input-bg)] flex items-center justify-center border border-[var(--color-border-subtle)] shrink-0">
         <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="text-[var(--color-text-secondary)]"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
       </div>`;

  const customFieldsHtml = appData.config.customFields.map(f => {
    const val = (d.data.custom_fields && d.data.custom_fields[f.key]) || '';
    if (!val) return '';
    return `
      <div class="flex justify-between text-[11px] border-b border-[var(--color-border-subtle)]/30 py-0.5">
        <span class="text-[var(--color-text-secondary)]">${f.label}:</span>
        <span class="text-[var(--color-text-primary)] font-medium truncate max-w-[120px]">${val}</span>
      </div>
    `;
  }).join('');

  // Set Popover markup content
  popover.innerHTML = `
    <div class="flex gap-3 items-center pb-2 border-b border-[var(--color-border-subtle)] shrink-0">
      ${avatarHtml}
      <div class="overflow-hidden">
        <h4 class="text-sm font-bold text-[var(--color-text-primary)] leading-tight truncate">${d.data.name || "Unnamed"}</h4>
        <div class="text-xs text-[var(--color-text-secondary)] leading-tight truncate mt-0.5">${d.data.title || (isGhost ? "Open Requisition" : "No Title")}</div>
      </div>
    </div>
    <div class="flex flex-col gap-1.5 pt-1">
      <div class="flex items-center gap-2 text-xs">
        <span class="w-2 h-2 rounded-full shrink-0" style="background-color: ${deptColor}"></span>
        <span class="text-[var(--color-text-primary)] font-medium truncate">${deptName}</span>
      </div>
      ${d.data.email ? `
      <div class="text-xs text-[var(--color-text-secondary)] truncate flex items-center gap-1.5">
        <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="shrink-0"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>
        <span class="truncate">${d.data.email}</span>
      </div>` : ''}
      <div class="text-xs text-[var(--color-text-secondary)] flex items-center gap-1.5 mt-0.5">
        <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="shrink-0 text-accent"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
        <span>Reports: <strong class="text-[var(--color-text-primary)]">${directReportsCount}</strong> direct / ${totalSubtreeCount} total</span>
      </div>
      ${customFieldsHtml ? `
      <div class="mt-1.5 pt-1.5 border-t border-[var(--color-border-subtle)] flex flex-col gap-0.5">
        <div class="text-[9px] font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-0.5">Custom Fields</div>
        ${customFieldsHtml}
      </div>` : ''}
    </div>
  `;

  // Find node position in client viewport
  const canvasContainer = document.getElementById("canvas-container");
  const containerRect = canvasContainer.getBoundingClientRect();
  
  // Convert tree coordinates to viewport screen coordinates
  const screenX = d.x * currentTransform.k + currentTransform.x;
  const screenY = d.y * currentTransform.k + currentTransform.y;
  
  const { width: cardWidth } = getCardDimensions();
  const cardScreenWidth = cardWidth * currentTransform.k;
  
  popover.classList.remove("hidden");
  popover.style.opacity = "0";
  popover.style.transform = "scale(0.96)";
  
  // Wait for DOM layout sizing to calculate coordinates
  setTimeout(() => {
    const popoverWidth = popover.offsetWidth;
    const popoverHeight = popover.offsetHeight;
    
    // Position to the right of the card
    let xPos = screenX + cardScreenWidth / 2 + 12;
    let yPos = screenY - popoverHeight / 2;
    
    // Boundary check: if overflows right, place on the left of the card
    if (xPos + popoverWidth > containerRect.width) {
      xPos = screenX - cardScreenWidth / 2 - popoverWidth - 12;
    }
    if (xPos < 8) xPos = 8;
    
    if (yPos + popoverHeight > containerRect.height - 8) {
      yPos = containerRect.height - popoverHeight - 8;
    }
    if (yPos < 8) yPos = 8;
    
    popover.style.left = `${xPos}px`;
    popover.style.top = `${yPos}px`;
    popover.style.opacity = "1";
    popover.style.transform = "scale(1)";
  }, 10);
}

/**
 * Dismisses the active hover popover with a smooth exit transition.
 * @returns {void}
 */
function hidePopover() {
  const popover = document.getElementById("hover-popover");
  if (!popover) return;
  
  popover.style.opacity = "0";
  popover.style.transform = "scale(0.96)";
  
  // Hide completely after opacity transition finishes
  setTimeout(() => {
    if (!activeHoveredNode) {
      popover.classList.add("hidden");
    }
  }, 150);
}

/**
 * Updates the visual "Ghost" drop-zone previews during drag actions.
 * Draws dashed indicator lines and a translucent holographic card representing
 * the prospective new parent structure in real-time.
 * @param {Object|null} draggedDatum - The D3 datum of the card being dragged, or null to clear.
 * @param {Object|null} event - The D3 drag event, or null.
 * @returns {void}
 */
function updateDragPreview(draggedDatum, event) {
  // Remove any existing preview group
  g.selectAll(".drag-preview-group").remove();
  
  if (!draggedDatum || !event || !dropTarget) return;

  const previewGroup = g.append("g").attr("class", "drag-preview-group");
  const { width: cardWidth, height: cardHeight } = getCardDimensions();
  const spacingY = appData.config.spacingY || 80;

  // Coordinates
  const parentX = dropTarget.x;
  const parentY = dropTarget.y;
  const draggedX = event.x;
  const draggedY = event.y;

  // Prospective coordinate below the parent
  const ghostX = parentX;
  const ghostY = parentY + cardHeight + spacingY;

  // 1. Draw dashed indicator from target parent base to active cursor position
  previewGroup.append("path")
    .attr("d", `M${parentX},${parentY + cardHeight / 2} L${draggedX},${draggedY}`)
    .attr("stroke", "var(--color-success)")
    .attr("stroke-width", 2)
    .attr("stroke-dasharray", "5 5")
    .attr("fill", "none")
    .attr("opacity", 0.7);

  // 2. Draw dashed prospective link from parent base to the ghost position
  let linkPath = "";
  const source = { x: parentX, y: parentY + cardHeight / 2 };
  const target = { x: ghostX, y: ghostY - cardHeight / 2 };
  
  if (appData.config.linkStyle === 'orthogonal') {
    const midY = (source.y + target.y) / 2;
    linkPath = `M${source.x},${source.y} L${source.x},${midY} L${target.x},${midY} L${target.x},${target.y}`;
  } else {
    const linkGenerator = d3.linkVertical().x(d => d.x).y(d => d.y);
    linkPath = linkGenerator({ source, target });
  }

  previewGroup.append("path")
    .attr("d", linkPath)
    .attr("stroke", "var(--color-success)")
    .attr("stroke-width", 2)
    .attr("stroke-dasharray", "4 4")
    .attr("fill", "none")
    .attr("opacity", 0.5);

  // 3. Render the translucent holographic "ghost card"
  const ghostCard = previewGroup.append("g")
    .attr("transform", `translate(${ghostX},${ghostY})`)
    .attr("opacity", 0.85);

  ghostCard.append("rect")
    .attr("x", -cardWidth / 2)
    .attr("y", -cardHeight / 2)
    .attr("width", cardWidth)
    .attr("height", cardHeight)
    .attr("rx", 10)
    .attr("fill", "rgba(16, 185, 129, 0.08)")
    .attr("stroke", "var(--color-success)")
    .attr("stroke-width", 1.5)
    .attr("stroke-dasharray", "4 4");

  // Top color bar matching parent's department color
  const deptColor = getDeptColor(draggedDatum.data.department_id);
  ghostCard.append("path")
    .attr("d", `M${-cardWidth/2+8},${-cardHeight/2} h${cardWidth-16} a8,8 0 0 1 8,8 v-4 h${-cardWidth} v4 a8,8 0 0 1 8,-8 z`)
    .attr("fill", deptColor)
    .attr("opacity", 0.5);

  // Text details inside holographic card
  ghostCard.append("text")
    .attr("x", 0)
    .attr("y", -6)
    .attr("text-anchor", "middle")
    .attr("fill", "var(--color-success)")
    .attr("font-size", "10px")
    .attr("font-weight", "700")
    .text("MOVE HERE");

  const nameText = draggedDatum.data.name || "Unnamed";
  ghostCard.append("text")
    .attr("x", 0)
    .attr("y", 14)
    .attr("text-anchor", "middle")
    .attr("fill", "var(--color-text-primary)")
    .attr("font-size", "11px")
    .attr("font-weight", "600")
    .text(nameText.length > 20 ? nameText.slice(0, 17) + "..." : nameText);
}

// D3 Setup
const svg = d3.select("#org-canvas");
const g = svg.append("g");
let currentTransform = d3.zoomIdentity;
const zoom = d3.zoom().scaleExtent([0.1, 3]).on("zoom", (e) => {
  currentTransform = e.transform;
  g.attr("transform", e.transform);
});
svg.call(zoom);

/**
 * Returns dynamic card dimensions based on the selected theme.
 * @returns {{width: number, height: number}} Dimensions for D3 layout.
 */
function getCardDimensions() {
  const theme = appData.config.cardTheme || 'standard';
  if (theme === 'compact') {
    return { width: 220, height: 60 };
  }
  return { width: 240, height: 100 };
}

/**
 * INITIALIZATION & EVENT BINDINGS
 * Bootstraps the application view, DOM registries, global settings, listeners, and menu callbacks.
 */

/**
 * Initializes frontend components, creates the Undo UI trigger, registers events,
 * and boots the initial workspace if remembered from user settings.
 * @returns {Promise<void>}
 */
async function init() {
  console.log("Initializing application...");
  
  // Dynamically inject the Undo UI trigger next to the edit toggle
  const btnUndo = document.createElement('button');
  btnUndo.id = 'btn-undo';
  btnUndo.className = 'px-2 py-1 rounded text-text-secondary hover:text-text-primary transition hidden cursor-pointer';
  btnUndo.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7v6h6"></path><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"></path></svg>';
  btnUndo.title = 'Undo (Ctrl+Z)';
  els.btnToggleEdit.parentElement.insertBefore(btnUndo, els.btnToggleEdit);
  els.btnUndo = btnUndo;

  // Bind core control interactions
  els.btnToggleEdit.addEventListener('click', toggleEditMode);
  els.btnThemeToggle.addEventListener('click', () => document.body.classList.toggle('light-mode'));
  els.btnSettings.addEventListener('click', () => { els.settingsModal.classList.remove('hidden'); renderSettings(); });
  els.btnCloseSettings.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
  els.btnCloseDrawer.addEventListener('click', closeDrawer);
  els.drawerOverlay.addEventListener('click', closeDrawer);
  els.btnFit.addEventListener('click', fitToScreen);
  els.btnZoomIn.addEventListener('click', () => svg.transition().duration(300).call(zoom.scaleBy, 1.3));
  els.btnZoomOut.addEventListener('click', () => svg.transition().duration(300).call(zoom.scaleBy, 0.7));
  els.btnAddField.addEventListener('click', handleAddField);
  els.btnUndo.addEventListener('click', undo);
  
  // Real-time incremental search filtering logic
  els.searchInput.addEventListener('input', (e) => {
    searchTerm = e.target.value.toLowerCase().trim();
    renderChart();
  });

  // Profile save and remove panel clicks
  els.btnSaveProfile.addEventListener('click', handleSaveProfileClick);
  els.btnDeleteProfile.addEventListener('click', handleDeleteProfileClick);

  // Administrative canvas overlay buttons (Edit Mode only)
  document.getElementById('btn-add-person').addEventListener('click', handleAddPerson);
  document.getElementById('btn-add-dept').addEventListener('click', handleAddDept);
  document.getElementById('btn-add-label').addEventListener('click', handleAddFloatingLabel);

  // Global key bindings
  window.addEventListener('keydown', (e) => {
    // Intercept and bypass canvas keyboard hotkeys when modal dialogs are active
    const promptModal = document.getElementById('prompt-modal');
    const settingsModal = document.getElementById('settings-modal');
    
    const isPromptActive = promptModal && !promptModal.classList.contains('hidden');
    const isSettingsActive = settingsModal && !settingsModal.classList.contains('hidden');

    if (isPromptActive) {
      return;
    }
    if (isSettingsActive) {
      if (e.key === 'Escape') {
        settingsModal.classList.add('hidden');
        e.preventDefault();
      }
      return;
    }

    if (e.ctrlKey && e.key === 's') {
      if (editMode && !els.profileDrawer.classList.contains('closed')) {
        e.preventDefault();
        handleSaveProfileClick();
        return;
      }
    }

    if (e.ctrlKey && (e.key === 'k' || e.key === 'p')) {
      e.preventDefault();
      toggleCommandPalette();
      return;
    }

    if (commandPaletteOpen) {
      const visibleCount = filteredCommandItems.slice(0, 15).length;
      if (visibleCount > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          commandActiveIndex = (commandActiveIndex + 1) % visibleCount;
          renderCommandPalette();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          commandActiveIndex = (commandActiveIndex - 1 + visibleCount) % visibleCount;
          renderCommandPalette();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          executeCommandIndex(commandActiveIndex);
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        toggleCommandPalette(false);
      }
      return;
    }

    if (e.ctrlKey && e.key === 'z' && editMode) {
      e.preventDefault();
      undo();
      return;
    }

    handleCanvasKeyboardNavigation(e);
  });

  // Native File Menu receivers forwarded by preload ContextBridge
  window.electronAPI.onMenuAction((action) => {
    if (action === 'open-workspace') handleSelectWorkspace();
    else if (action === 'export-svg') exportToSVG();
    else if (action === 'export-png') exportToPNG();
  });

  // Load last remembered workspace
  const settings = await window.electronAPI.getSettings();
  if (settings && settings.lastWorkspace) {
    workspaceDir = settings.lastWorkspace;
    els.workspacePath.textContent = workspaceDir;
    await loadData();
  }

  // Bind settings appearance form controls to config updates
  els.settingCardTheme.addEventListener('change', async (e) => {
    appData.config.cardTheme = e.target.value;
    applyTheme();
    if (workspaceDir) await window.electronAPI.saveConfig(workspaceDir, appData.config);
    renderChart();
  });
  
  els.settingLinkStyle.addEventListener('change', async (e) => {
    appData.config.linkStyle = e.target.value;
    if (workspaceDir) await window.electronAPI.saveConfig(workspaceDir, appData.config);
    renderChart();
  });

  els.settingSpacingX.addEventListener('change', async (e) => {
    appData.config.spacingX = parseInt(e.target.value) || 40;
    if (workspaceDir) await window.electronAPI.saveConfig(workspaceDir, appData.config);
    renderChart();
  });

  els.settingSpacingY.addEventListener('change', async (e) => {
    appData.config.spacingY = parseInt(e.target.value) || 80;
    if (workspaceDir) await window.electronAPI.saveConfig(workspaceDir, appData.config);
    renderChart();
  });

  const cpInput = document.getElementById('command-palette-input');
  if (cpInput) {
    cpInput.addEventListener('input', () => {
      commandActiveIndex = 0;
      renderCommandPalette();
    });
  }

  const cpModal = document.getElementById('command-palette');
  if (cpModal) {
    cpModal.addEventListener('click', (e) => {
      if (e.target === cpModal) {
        toggleCommandPalette(false);
      }
    });
  }

  console.log("App ready.");
}

/**
 * Applies the configured card display style CSS theme class (e.g. standard vs. compact) on the body element.
 * @returns {void}
 */
function applyTheme() {
  document.body.className = document.body.className.replace(/theme-\w+/g, '');
  document.body.classList.add(`theme-${appData.config.cardTheme || 'standard'}`);
}

// =========================================================================
// CORE DATA TRANSACTIONS & WORKSPACE HANDLING
// =========================================================================

/**
 * Invokes the system dialogue to let the user select a new folder, records it as preference, and loads data.
 * @returns {Promise<void>}
 */
async function handleSelectWorkspace() {
  const dir = await window.electronAPI.selectDirectory();
  if (dir) {
    workspaceDir = dir;
    els.workspacePath.textContent = dir;
    await window.electronAPI.saveSettings({ lastWorkspace: dir });
    await loadData();
  }
}

/**
 * Scrapes configuration and personnel collections from the filesystem, processes fallbacks,
 * and schedules a fresh rendering.
 * @returns {Promise<void>}
 */
async function loadData() {
  showSaveStatus("Loading...");
  const data = await window.electronAPI.loadData(workspaceDir);
  if (data) {
    appData = data;
    // Set fallback preferences if config is incomplete
    if(!appData.config.customFields) appData.config.customFields = [];
    if(!appData.config.cardTheme) appData.config.cardTheme = 'standard';
    if(!appData.config.linkStyle) appData.config.linkStyle = 'curved';
    if(appData.config.spacingX === undefined) appData.config.spacingX = 40;
    if(appData.config.spacingY === undefined) appData.config.spacingY = 80;
    
    // Initialize positioning anchors/offsets on all loaded labels
    if (appData.config.labels) {
      appData.config.labels.forEach(l => {
        initializeLabelOffsets(l);
      });
    }
    
    applyTheme();
    els.settingCardTheme.value = appData.config.cardTheme;
    els.settingLinkStyle.value = appData.config.linkStyle;
    els.settingSpacingX.value = appData.config.spacingX;
    els.settingSpacingY.value = appData.config.spacingY;

    collapsedNodes.clear();
    renderChart();
    setTimeout(fitToScreen, 100);
  }
}

/**
 * Temporarily flashes a saving/status notification tag in the application header.
 * @param {string} [text="Saving..."] - Status tag message.
 * @returns {void}
 */
function showSaveStatus(text = "Saving...") {
  els.saveStatus.textContent = text;
  els.saveStatus.style.opacity = 1;
  setTimeout(() => { els.saveStatus.style.opacity = 0; }, 2000);
}

/**
 * Triggers a premium glassmorphic toast notification in the top right corner.
 * Supports success, error, warning, and info themes with custom animations.
 * @param {string} message - The text content to display.
 * @param {string} [type='info'] - Theme key ('success' | 'error' | 'warning' | 'info')
 * @returns {void}
 */
function showNotification(message, type = 'info') {
  const container = document.getElementById('notification-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast-notification ${type}`;

  // Elegant SVG icons based on alert type
  let iconSvg = '';
  if (type === 'success') {
    iconSvg = `<svg class="text-success shrink-0" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
  } else if (type === 'error') {
    iconSvg = `<svg class="text-red-500 shrink-0" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
  } else if (type === 'warning') {
    iconSvg = `<svg class="text-amber-500 shrink-0" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`;
  } else {
    iconSvg = `<svg class="text-accent shrink-0" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
  }

  toast.innerHTML = `
    ${iconSvg}
    <div class="text-xs font-semibold leading-relaxed flex-1">${message}</div>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 4000);
}

// =========================================================================
// ACCESSIBILITY: COMMAND PALETTE & KEYBOARD CANVASES
// =========================================================================

let commandPaletteOpen = false;
let commandActiveIndex = 0;
let filteredCommandItems = [];

const COMMANDS = [
  {
    id: 'toggle_edit',
    name: 'Toggle Edit Mode',
    desc: 'Switch between view and administrative modes',
    shortcut: '/edit',
    action: () => toggleEditMode()
  },
  {
    id: 'toggle_theme',
    name: 'Toggle Color Theme',
    desc: 'Switch between light and dark visual aesthetics',
    shortcut: '/theme',
    action: () => {
      document.body.classList.toggle('light-mode');
      renderChart();
    }
  },
  {
    id: 'open_settings',
    name: 'Open Settings',
    desc: 'Configure cards, links, custom fields, and departments',
    shortcut: '/settings',
    action: () => {
      els.settingsModal.classList.remove('hidden');
      renderSettings();
    }
  },
  {
    id: 'export_pdf',
    name: 'Export as PDF',
    desc: 'Download printable vector landscape PDF of organization structure',
    shortcut: '/pdf',
    action: async () => {
      const success = await window.electronAPI.exportPDF();
      if (success) showNotification("PDF exported successfully!", "success");
    }
  },
  {
    id: 'export_png',
    name: 'Export as PNG',
    desc: 'Download high-resolution raster image of organization structure',
    shortcut: '/png',
    action: () => exportToPNG()
  },
  {
    id: 'export_svg',
    name: 'Export as SVG',
    desc: 'Download scalable vector graphic source element',
    shortcut: '/svg',
    action: () => exportToSVG()
  },
  {
    id: 'fit_screen',
    name: 'Fit to Screen',
    desc: 'Auto-scale and center the viewport camera onto cards',
    shortcut: '/fit',
    action: () => fitToScreen()
  },
  {
    id: 'expand_all',
    name: 'Expand All Subtrees',
    desc: 'Recursively expand all hidden subordinate hierarchies',
    shortcut: '/expand',
    action: () => {
      pushToHistory();
      collapsedNodes.clear();
      renderChart();
      showNotification("All branches expanded", "success");
    }
  },
  {
    id: 'collapse_all',
    name: 'Collapse All Subtrees',
    desc: 'Collapse all sub-hierarchies under the primary root manager',
    shortcut: '/collapse',
    action: () => {
      pushToHistory();
      const rootNode = buildHierarchy();
      if (rootNode) {
        collapsedNodes.clear();
        rootNode.descendants().forEach(n => {
          if (n.parent && n.parent.id !== 'synthetic_root') {
            collapsedNodes.add(n.id);
          }
        });
        renderChart();
        showNotification("Branches collapsed", "success");
      }
    }
  }
];

function toggleCommandPalette(forceState) {
  const palette = document.getElementById('command-palette');
  const input = document.getElementById('command-palette-input');
  if (!palette || !input) return;

  commandPaletteOpen = (forceState !== undefined) ? forceState : !commandPaletteOpen;

  if (commandPaletteOpen) {
    palette.classList.remove('hidden');
    input.value = '';
    commandActiveIndex = 0;
    renderCommandPalette();
    setTimeout(() => input.focus(), 50);
  } else {
    palette.classList.add('hidden');
    input.blur();
  }
}

function renderCommandPalette() {
  const input = document.getElementById('command-palette-input');
  const resultsContainer = document.getElementById('command-palette-results');
  if (!input || !resultsContainer) return;

  const query = input.value.toLowerCase().trim();
  filteredCommandItems = [];

  if (query.startsWith('/')) {
    const cmdQuery = query.slice(1);
    COMMANDS.forEach(cmd => {
      if (cmd.name.toLowerCase().includes(cmdQuery) || cmd.shortcut.toLowerCase().includes(query)) {
        filteredCommandItems.push({ type: 'command', data: cmd });
      }
    });
  } else {
    COMMANDS.forEach(cmd => {
      if (cmd.name.toLowerCase().includes(query) || cmd.desc.toLowerCase().includes(query) || cmd.shortcut.toLowerCase().includes(query)) {
        filteredCommandItems.push({ type: 'command', data: cmd });
      }
    });

    if (workspaceDir && appData.people.length > 0) {
      appData.people.forEach(p => {
        const matchesName = p.name?.toLowerCase().includes(query);
        const matchesTitle = p.title?.toLowerCase().includes(query);
        const dept = appData.departments.find(d => d.id === p.department_id);
        const matchesDept = dept?.name?.toLowerCase().includes(query);
        
        if (matchesName || matchesTitle || matchesDept) {
          filteredCommandItems.push({ type: 'person', data: p });
        }
      });
    }
  }

  resultsContainer.innerHTML = '';
  if (filteredCommandItems.length === 0) {
    resultsContainer.innerHTML = `
      <div class="px-4 py-6 text-center text-xs text-[var(--color-text-secondary)]">
        No results found for "${query}"
      </div>
    `;
    return;
  }

  const visibleItems = filteredCommandItems.slice(0, 15);

  visibleItems.forEach((item, idx) => {
    const isActive = idx === commandActiveIndex;
    const div = document.createElement('div');
    div.className = `command-item ${isActive ? 'active' : ''}`;
    
    if (item.type === 'command') {
      const cmd = item.data;
      div.innerHTML = `
        <div class="flex items-center gap-3">
          <div class="w-8 h-8 rounded-md bg-[var(--color-button-bg)] flex items-center justify-center border border-[var(--color-border-subtle)] text-[var(--color-accent)]">
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>
          </div>
          <div class="flex flex-col">
            <span class="text-xs font-semibold text-[var(--color-text-primary)]">${cmd.name}</span>
            <span class="text-[10px] text-[var(--color-text-secondary)]">${cmd.desc}</span>
          </div>
        </div>
        <kbd class="px-1.5 py-0.5 text-[9px] font-mono rounded bg-[var(--color-button-bg)] border border-[var(--color-border-strong)] text-[var(--color-text-secondary)]">${cmd.shortcut}</kbd>
      `;
    } else {
      const p = item.data;
      const dept = appData.departments.find(d => d.id === p.department_id);
      const deptName = dept ? dept.name : 'No Department';
      const deptColor = getDeptColor(p.department_id);
      
      const avatarHtml = p.photo 
        ? `<img src="${p.photo}" class="w-8 h-8 rounded-full object-cover border border-[var(--color-border-subtle)]">`
        : `<div class="w-8 h-8 rounded-full bg-[var(--color-button-bg)] flex items-center justify-center border border-[var(--color-border-subtle)]"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="text-[var(--color-text-secondary)]"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg></div>`;
        
      div.innerHTML = `
        <div class="flex items-center gap-3">
          ${avatarHtml}
          <div class="flex flex-col">
            <span class="text-xs font-semibold text-[var(--color-text-primary)]">${p.name || 'Unnamed'}</span>
            <span class="text-[10px] text-[var(--color-text-secondary)] leading-tight">${p.title || 'No Title'} • <span class="font-medium" style="color: ${deptColor}">${deptName}</span></span>
          </div>
        </div>
        <span class="text-[9px] font-medium uppercase tracking-wider text-[var(--color-text-secondary)] bg-[var(--color-button-bg)] border border-[var(--color-border-subtle)] px-1.5 py-0.5 rounded">PERSONNEL</span>
      `;
    }

    div.addEventListener('click', (e) => {
      e.stopPropagation();
      executeCommandIndex(idx);
    });

    resultsContainer.appendChild(div);
  });
}

function executeCommandIndex(index) {
  const item = filteredCommandItems[index];
  if (!item) return;

  toggleCommandPalette(false);

  if (item.type === 'command') {
    item.data.action();
  } else {
    const p = item.data;
    selectedNodeIds.clear();
    selectedNodeIds.add(p.id);
    selectedLabelId = null;
    openDrawer(p);
    centerOnNode(p.id);
  }
}

function centerOnNode(nodeId) {
  const rootNode = buildHierarchy();
  if (!rootNode) return;
  const target = rootNode.descendants().find(n => n.id === nodeId);
  if (!target) return;

  let parent = target.parent;
  let expandedAny = false;
  while (parent) {
    if (collapsedNodes.has(parent.id)) {
      collapsedNodes.delete(parent.id);
      expandedAny = true;
    }
    parent = parent.parent;
  }
  if (expandedAny) {
    renderChart();
  }

  const fullWidth = svg.node().clientWidth;
  const fullHeight = svg.node().clientHeight;
  const targetX = target.x;
  const targetY = target.y;
  
  const scale = 1.0;
  const translate = [fullWidth / 2 - scale * targetX, fullHeight / 2 - scale * targetY];
  
  svg.transition()
    .duration(750)
    .ease(d3.easeCubicInOut)
    .call(zoom.transform, d3.zoomIdentity.translate(translate[0], translate[1]).scale(scale));
}

function handleCanvasKeyboardNavigation(e) {
  if (selectedNodeIds.size !== 1 || selectedLabelId) return;
  
  const activeEl = document.activeElement;
  const isInputActive = activeEl && (
    activeEl.tagName === 'INPUT' || 
    activeEl.tagName === 'TEXTAREA' || 
    activeEl.tagName === 'SELECT' || 
    activeEl.isContentEditable
  );
  if (isInputActive) return;

  const currentId = Array.from(selectedNodeIds)[0];
  const rootNode = buildHierarchy();
  if (!rootNode) return;

  const current = rootNode.descendants().find(n => n.id === currentId);
  if (!current) return;

  let targetToSelect = null;

  if (e.key === 'ArrowUp') {
    if (current.parent && !current.parent.data.synthetic) {
      targetToSelect = current.parent;
    }
  } else if (e.key === 'ArrowDown') {
    if (collapsedNodes.has(current.id)) {
      collapsedNodes.delete(current.id);
      renderChart();
    }
    
    const rootAfterExpand = buildHierarchy();
    const currentUpdated = rootAfterExpand.descendants().find(n => n.id === currentId);
    
    if (currentUpdated && currentUpdated.children && currentUpdated.children.length > 0) {
      targetToSelect = currentUpdated.children[0];
    }
  } else if (e.key === 'ArrowLeft') {
    if (current.parent) {
      const siblings = current.parent.children;
      const idx = siblings.indexOf(current);
      if (idx > 0) {
        targetToSelect = siblings[idx - 1];
      } else if (siblings.length > 1) {
        targetToSelect = siblings[siblings.length - 1];
      }
    }
  } else if (e.key === 'ArrowRight') {
    if (current.parent) {
      const siblings = current.parent.children;
      const idx = siblings.indexOf(current);
      if (idx < siblings.length - 1) {
        targetToSelect = siblings[idx + 1];
      } else if (siblings.length > 1) {
        targetToSelect = siblings[0];
      }
    }
  } else if (e.key === 'Enter') {
    openDrawer(current.data);
    e.preventDefault();
    return;
  } else if (e.key === 'Escape') {
    closeDrawer();
    e.preventDefault();
    return;
  }

  if (targetToSelect) {
    selectedNodeIds.clear();
    selectedNodeIds.add(targetToSelect.id);
    
    openDrawer(targetToSelect.data);
    centerOnNode(targetToSelect.id);
    renderChart();
    
    e.preventDefault();
  }
}

/**
 * Transitions the view state between read-only navigation and full drag-and-drop orchestration.
 * Registers and clears multi-selection caches and action containers.
 * @returns {void}
 */
function toggleEditMode() {
  editMode = !editMode;
  document.body.classList.toggle('edit-mode-active', editMode);
  
  if (editMode) {
    els.modeView.className = "px-3 py-1 rounded text-xs font-medium text-text-secondary hover:text-text-primary transition-colors";
    els.modeEdit.className = "px-3 py-1 rounded text-xs font-medium bg-border-strong text-text-primary transition-colors";
    els.editActions.classList.remove('hidden');
    els.drawerFooter.classList.remove('hidden');
    if (!els.profileDrawer.classList.contains('closed')) renderDrawer();
  } else {
    els.modeView.className = "px-3 py-1 rounded text-xs font-medium bg-border-strong text-text-primary transition-colors";
    els.modeEdit.className = "px-3 py-1 rounded text-xs font-medium text-text-secondary hover:text-text-primary transition-colors flex items-center gap-1";
    els.editActions.classList.add('hidden');
    els.drawerFooter.classList.add('hidden');
    if (!els.profileDrawer.classList.contains('closed')) renderDrawer(); 
    historyStack = [];
    selectedNodeIds.clear(); // Clear multi-select on exit edit mode
  }
  updateUndoButtonVisibility();
  renderChart();
}

/**
 * HISTORY & PERSISTENCE
 */

/**
 * Pushes a snapshot of the current global application state (`appData`) onto the local undo history stack.
 * Caps the history depth to a maximum of 20 steps to prevent unbounded memory usage.
 * Utilizes JSON deep-cloning to decouple the historic snapshot from active in-memory object references.
 * Synchronizes the visibility status of the visual Undo trigger button in the main control panel.
 * @returns {void}
 */
function pushToHistory() {
  if (historyStack.length >= 20) historyStack.shift();
  historyStack.push(JSON.parse(JSON.stringify(appData)));
  updateUndoButtonVisibility();
}

/**
 * Reverts the application state to the most recently recorded history snapshot (Ctrl+Z).
 * Persists the reverted database state back to the workspace flat JSON files to ensure stability,
 * updates the active settings panel, schedules a full D3 canvas redraw, and synchronizedly re-renders
 * the profile drawer if a selection is active.
 * @returns {Promise<void>}
 */
async function undo() {
  if (historyStack.length === 0) return;
  showSaveStatus("Undoing...");
  const prevState = historyStack.pop();
  appData = prevState;
  await saveAllData(); 
  renderChart();
  renderSettings();
  if (selectedNodeIds.size > 0 || selectedLabelId) renderDrawer();
  updateUndoButtonVisibility();
}

/**
 * Synchronizes the visibility of the visual Undo trigger button in the main control panel.
 * The undo control is displayed only in administrative Edit Mode when at least one historic state snapshot exists.
 * @returns {void}
 */
function updateUndoButtonVisibility() {
  if (editMode && historyStack.length > 0) els.btnUndo.classList.remove('hidden');
  else els.btnUndo.classList.add('hidden');
}

/**
 * Persists the entire global database state (configuration, department registry, and personnel records)
 * back to the respective local workspace flat JSON files.
 * Flashes a temporary save status tag in the main header upon invocation.
 * @returns {Promise<void>}
 */
async function saveAllData() {
  if (!workspaceDir) return;
  showSaveStatus();
  await window.electronAPI.saveConfig(workspaceDir, appData.config);
  await window.electronAPI.saveDepartment(workspaceDir, appData.departments);
  for (const person of appData.people) {
    await window.electronAPI.savePerson(workspaceDir, person);
  }
}

/**
 * RENDERING: SETTINGS
 */

/**
 * Renders the global settings modal panel contents, including the custom fields list
 * and department theme tables.
 * Dynamically binds CRUD event handlers to newly generated inputs, color-pickers, and edit buttons.
 * Automatically triggers reactive profile drawer updates to maintain styling/attribute alignment.
 * @returns {void}
 */
function renderSettings() {
  // 1. Render Custom Fields
  els.customFieldsList.innerHTML = '';
  appData.config.customFields.forEach((f, index) => {
    const div = document.createElement('div');
    div.className = 'flex justify-between items-center bg-[var(--color-panel-bg)] p-2 rounded border border-[var(--color-border-subtle)] group';
    div.innerHTML = `
      <div class="flex flex-col">
        <span class="text-sm font-medium text-[var(--color-text-primary)]">${f.label}</span>
        <span class="text-xs text-[var(--color-text-secondary)]">${f.type}</span>
      </div>
      <div class="flex gap-2 opacity-0 group-hover:opacity-100 transition">
        <button class="p-1 hover:text-[var(--color-accent)] btn-edit-field cursor-pointer" data-index="${index}">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
        </button>
        <button class="p-1 hover:text-red-400 btn-delete-field cursor-pointer" data-index="${index}">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>
      </div>
    `;
    els.customFieldsList.appendChild(div);
  });

  // 2. Render Departments
  const deptsList = document.getElementById('departments-list');
  deptsList.innerHTML = '';
  appData.departments.forEach((d, index) => {
    const div = document.createElement('div');
    div.className = 'flex justify-between items-center bg-[var(--color-panel-bg)] p-2 rounded border border-[var(--color-border-subtle)] group';
    div.innerHTML = `
      <div class="flex items-center gap-3">
        <input type="color" class="w-6 h-6 p-0 border-0 rounded cursor-pointer dept-color-picker" data-id="${d.id}" value="${getDeptColor(d.id)}">
        <span class="text-sm font-medium text-[var(--color-text-primary)]">${d.name}</span>
      </div>
      <div class="flex gap-2 opacity-0 group-hover:opacity-100 transition">
        <button class="p-1 hover:text-[var(--color-accent)] btn-edit-dept cursor-pointer" data-id="${d.id}">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
        </button>
        <button class="p-1 hover:text-red-400 btn-delete-dept cursor-pointer" data-id="${d.id}">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
        </button>
      </div>
    `;
    deptsList.appendChild(div);
  });

  // Attach event listeners
  document.querySelectorAll('.dept-color-picker').forEach(picker => {
    picker.addEventListener('change', async (e) => {
      pushToHistory();
      const dept = appData.departments.find(dp => dp.id === e.target.dataset.id);
      if (dept) {
        dept.color = e.target.value;
        await window.electronAPI.saveDepartment(workspaceDir, appData.departments);
        renderChart();
        if(selectedNodeIds.size > 0 || !els.profileDrawer.classList.contains('closed')) renderDrawer();
      }
    });
  });

  document.querySelectorAll('.btn-edit-dept').forEach(btn => {
    btn.onclick = async () => {
      const dept = appData.departments.find(d => d.id === btn.dataset.id);
      const newName = await customPrompt("Edit department name:", dept.name);
      if (newName) {
        pushToHistory();
        dept.name = newName;
        await window.electronAPI.saveDepartment(workspaceDir, appData.departments);
        renderSettings();
        renderChart();
        if(selectedNodeIds.size > 0 || !els.profileDrawer.classList.contains('closed')) renderDrawer();
      }
    };
  });

  document.querySelectorAll('.btn-delete-dept').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm("Delete this department? People in this department will remain but without a department assigned.")) return;
      pushToHistory();
      appData.departments = appData.departments.filter(d => d.id !== btn.dataset.id);
      appData.people.forEach(p => {
        if (p.department_id === btn.dataset.id) p.department_id = "";
      });
      await window.electronAPI.saveDepartment(workspaceDir, appData.departments);
      for (const p of appData.people) await window.electronAPI.savePerson(workspaceDir, p);
      renderSettings();
      renderChart();
      if(selectedNodeIds.size > 0 || !els.profileDrawer.classList.contains('closed')) renderDrawer();
    };
  });

  document.querySelectorAll('.btn-edit-field').forEach(btn => {
    btn.onclick = async () => {
      const field = appData.config.customFields[btn.dataset.index];
      const newLabel = await customPrompt("Edit field label:", field.label);
      if (newLabel) {
        pushToHistory();
        field.label = newLabel;
        window.electronAPI.saveConfig(workspaceDir, appData.config);
        renderSettings();
        if (selectedNodeIds.size > 0 || !els.profileDrawer.classList.contains('closed')) renderDrawer();
      }
    };
  });

  document.querySelectorAll('.btn-delete-field').forEach(btn => {
    btn.onclick = () => {
      if (!confirm("Delete this field definition? Personnel data for this field is preserved but hidden.")) return;
      pushToHistory();
      appData.config.customFields.splice(btn.dataset.index, 1);
      window.electronAPI.saveConfig(workspaceDir, appData.config);
      renderSettings();
      if (selectedNodeIds.size > 0 || !els.profileDrawer.classList.contains('closed')) renderDrawer();
    };
  });
}

/**
 * Creates and registers a new custom attribute field inside global config.json.
 * Triggers a real-time settings and drawer panel refresh to prevent visual desyncs.
 * @returns {Promise<void>}
 */
async function handleAddField() {
  const labelInput = document.getElementById('new-field-label');
  const typeInput = document.getElementById('new-field-type');
  const label = labelInput.value.trim();
  if (!label) return;
  
  pushToHistory();
  const key = label.toLowerCase().replace(/[^a-z0-9]/g, '_');
  appData.config.customFields.push({ key, label, type: typeInput.value });
  if (workspaceDir) await window.electronAPI.saveConfig(workspaceDir, appData.config);
  labelInput.value = '';
  renderSettings();
  if (selectedNodeIds.size > 0 || !els.profileDrawer.classList.contains('closed')) renderDrawer();
}

/**
 * RENDERING: CHART
 */

/**
 * Calculates absolute rendering coordinates and visibility for a label.
 * If the label is attached to a card, returns card coordinates plus relative offset.
 * If the attached card is collapsed or not visible in the hierarchy, visible is false.
 * @param {Object} d - The label data record.
 * @param {d3.HierarchyNode} [rootNode] - Optional active hierarchy tree root.
 * @returns {{x: number, y: number, visible: boolean}}
 */
/**
 * Computes cardinal base offsets relative to the card's center (0, 0)
 * based on current card width and height.
 * @param {string} direction - The cardinal anchor preset (top, bottom, left, right, center)
 * @param {number} cardWidth - The card display width
 * @param {number} cardHeight - The card display height
 * @returns {{x: number, y: number}} Offset coordinates relative to the card center.
 */
function getCardinalBaseOffset(direction, cardWidth, cardHeight) {
  const w = cardWidth;
  const h = cardHeight;
  switch (direction) {
    case 'top':
      return { x: 0, y: -(h / 2 + 20) };
    case 'bottom':
      return { x: 0, y: (h / 2 + 20) };
    case 'left':
      return { x: -(w / 2 + 30), y: 0 };
    case 'right':
      return { x: (w / 2 + 30), y: 0 };
    case 'center':
    default:
      return { x: 0, y: 0 };
  }
}

/**
 * Automatically initializes dynamic anchor and adjustment attributes on older labels.
 * Snaps pre-existing relative offsets to the closest cardinal directions.
 * @param {Object} d - The label data record.
 * @returns {void}
 */
function initializeLabelOffsets(d) {
  if (d.attachedNodeId && d.attachedDirection === undefined) {
    const { width, height } = getCardDimensions();
    const directions = ['center', 'top', 'bottom', 'left', 'right'];
    let minDistance = Infinity;
    let bestDirection = 'center';
    let bestBase = { x: 0, y: 0 };
    
    // Fallback if x or y are missing
    if (d.x === undefined) d.x = 0;
    if (d.y === undefined) d.y = -60;

    directions.forEach(dir => {
      const base = getCardinalBaseOffset(dir, width, height);
      const dx = d.x - base.x;
      const dy = d.y - base.y;
      const dist = Math.sqrt(dx*dx + dy*dy);
      if (dist < minDistance) {
        minDistance = dist;
        bestDirection = dir;
        bestBase = base;
      }
    });
    
    d.attachedDirection = bestDirection;
    d.adjustX = d.x - bestBase.x;
    d.adjustY = d.y - bestBase.y;
    
    // Clamp values to valid slider bounds
    d.adjustX = Math.max(-200, Math.min(200, d.adjustX));
    d.adjustY = Math.max(-200, Math.min(200, d.adjustY));
  }
}

/**
 * Calculates absolute rendering coordinates and visibility for a label.
 * If the label is attached to a card, returns card coordinates plus relative offset.
 * If the attached card is collapsed or not visible in the hierarchy, visible is false.
 * @param {Object} d - The label data record.
 * @param {d3.HierarchyNode} [rootNode] - Optional active hierarchy tree root.
 * @returns {{x: number, y: number, visible: boolean}}
 */
function getLabelCoordinates(d, rootNode) {
  if (d.attachedNodeId) {
    if (!rootNode) rootNode = buildHierarchy();
    if (rootNode) {
      const targetNode = rootNode.descendants().find(n => n.id === d.attachedNodeId);
      if (targetNode) {
        const { width, height } = getCardDimensions();
        const base = getCardinalBaseOffset(d.attachedDirection || 'center', width, height);
        const relX = base.x + (d.adjustX || 0);
        const relY = base.y + (d.adjustY || 0);
        return { x: targetNode.x + relX, y: targetNode.y + relY, visible: true };
      }
    }
    return { x: 0, y: 0, visible: false }; // Card collapsed or deleted
  }
  return { x: d.x, y: d.y, visible: true }; // Free floating
}

/**
 * Constructs a single-rooted hierarchical D3 tree layout from the flat personnel collection.
 * Intelligently handles multi-root scenarios (e.g. multiple loose nodes without manager references)
 * by injecting a virtual/synthetic root node (`synthetic_root`) to satisfy D3's stratification requirements.
 * This handles the flat-file database schema's support for loose/managerless nodes without breaking D3.
 * Respects collapsed subtree states by caching child collections inside `_children`.
 * @returns {d3.HierarchyNode<Object>|null} Stratified hierarchy root node or null on processing errors.
 */
function buildHierarchy() {
  if (appData.people.length === 0) return null;
  const idSet = new Set(appData.people.map(d => d.id));
  const roots = appData.people.filter(d => !d.reports_to || !idSet.has(d.reports_to));
  const rootId = 'synthetic_root';
  let treeData = [...appData.people];
  
  if (roots.length !== 1) {
    treeData.push({ id: rootId, name: 'Organization', synthetic: true });
    treeData = treeData.map(d => {
      if (d.id !== rootId && (!d.reports_to || !idSet.has(d.reports_to))) return { ...d, reports_to: rootId };
      return d;
    });
  }
  
  try {
    const root = d3.stratify().id(d => d.id).parentId(d => d.reports_to)(treeData);
    
    // Process Collapsed Nodes
    root.each(d => {
      if (collapsedNodes.has(d.id) && d.children) {
        d._children = d.children;
        d.children = null;
      }
    });
    
    return root;
  } catch (e) {
    console.error("D3 Stratify Error", e);
    return null;
  }
}

// Stores the previous coordinates for smooth D3 transitions
let oldPositions = new Map();

/**
 * Orchestrates the core D3 visualization lifecycle.
 * Performs layout computations, tree construction, and coordinate transformation mapping.
 * Connects link generators dynamically based on active settings configuration (curved vs. orthogonal bracket),
 * applies smooth transition animations during coordinate shifts, manages search query highlight opacities,
 * and redraws nodes and floating canvas text labels.
 * @returns {void}
 */
function renderChart() {
  const rootNode = buildHierarchy();
  if (!rootNode) {
    g.selectAll("*").remove();
    return;
  }

  const { width: cardWidth, height: cardHeight } = getCardDimensions();
  const isCompact = appData.config.cardTheme === 'compact';
  const spacingX = appData.config.spacingX || 40;
  const spacingY = appData.config.spacingY || 80;

  const treeLayout = d3.tree().nodeSize([cardWidth + spacingX, cardHeight + spacingY]);
  treeLayout(rootNode);

  // If a synthetic root exists, shift all nodes up by one level
  if (rootNode.id === 'synthetic_root') {
    rootNode.each(d => { d.y -= (cardHeight + spacingY); });
  }

  // Smooth Transitions Setup with Premium Elastic Easing
  const transition = d3.transition()
    .duration(850)
    .ease(d3.easeElasticOut.amplitude(1.0).period(0.6));

  // --- LINKS ---

  /**
   * Primary vertical curved path interpolator from D3.
   * Used as the default link generator when config is set to 'curved'.
   */
  const linkGenerator = d3.linkVertical()
    .x(d => d.x)
    .y(d => d.y);

  /**
   * Generates SVG path coordinates for drawing hierarchical links.
   * Supports smooth standard curves (d3.linkVertical) or square orthogonal bracket lines.
   * @param {Object} source - Beginning coordinate pair {x, y}.
   * @param {Object} target - Termination coordinate pair {x, y}.
   * @returns {string} SVG Path markup string.
   */
  function getLinkPath(source, target) {
    if (appData.config.linkStyle === 'orthogonal') {
      const midY = (source.y + target.y) / 2;
      return `M${source.x},${source.y} L${source.x},${midY} L${target.x},${midY} L${target.x},${target.y}`;
    }
    return linkGenerator({ source, target });
  }

  const linkData = rootNode.links();
  const linkGroup = g.selectAll(".link").data(linkData, d => d.target.id);
  
  const linkEnter = linkGroup.enter().insert("path", "g")
    .attr("class", "link")
    .style("display", d => d.source.data.synthetic ? "none" : "block")
    .attr("d", d => {
      const parentOld = oldPositions.get(d.source.id) || { x: d.source.x, y: d.source.y };
      const source = { x: parentOld.x, y: parentOld.y + cardHeight/2 };
      const target = { x: parentOld.x, y: parentOld.y + cardHeight/2 };
      return getLinkPath(source, target);
    });

  linkGroup.merge(linkEnter)
    .transition(transition)
    .style("display", d => d.source.data.synthetic ? "none" : "block")
    .attr("d", d => {
       const source = { x: d.source.x, y: d.source.y + cardHeight/2 };
       const target = { x: d.target.x, y: d.target.y - cardHeight/2 - 4 }; // Offset slightly so arrow sits perfectly
       return getLinkPath(source, target);
    })
    .attr("opacity", d => {
      if (!searchTerm) return 1;
      const sMatches = d.source.data.name?.toLowerCase().includes(searchTerm) || d.source.data.email?.toLowerCase().includes(searchTerm);
      const tMatches = d.target.data.name?.toLowerCase().includes(searchTerm) || d.target.data.email?.toLowerCase().includes(searchTerm);
      return (sMatches || tMatches) ? 1 : 0.2;
    })
    .attr("marker-end", "url(#arrow-marker)")
    .style("stroke-dasharray", d => d.target.data.dottedLine ? "6,4" : "none");

  linkGroup.exit().transition(transition)
    .attr("opacity", 0)
    .attr("d", d => {
      const parent = rootNode.descendants().find(n => n.id === d.source.id);
      if (parent) {
        const source = { x: parent.x, y: parent.y + cardHeight/2 };
        return getLinkPath(source, source);
      }
      return "";
    }).remove();


  // --- NODES ---
  const nodeData = rootNode.descendants();
  const nodeGroup = g.selectAll(".node").data(nodeData, d => d.id);

  const nodeEnter = nodeGroup.enter().append("g")
    .attr("class", "node")
    .attr("transform", d => {
      const old = oldPositions.get(d.parent?.id) || { x: d.x, y: d.y };
      return `translate(${old.x},${old.y})`;
    })
    .attr("opacity", 0);

  // Update existing and new nodes
  const nodeUpdate = nodeGroup.merge(nodeEnter);
  
  nodeUpdate.transition(transition)
    .attr("transform", d => `translate(${d.x},${d.y})`)
    .attr("opacity", d => {
      if (d.data.synthetic) return 1;
      if (!searchTerm) return 1;
      const matches = d.data.name?.toLowerCase().includes(searchTerm) || d.data.email?.toLowerCase().includes(searchTerm);
      return matches ? 1 : 0.2;
    });

  nodeGroup.exit().transition(transition)
    .attr("transform", d => {
      const parent = rootNode.descendants().find(n => n.id === d.parent?.id);
      if (parent) return `translate(${parent.x},${parent.y})`;
      return `translate(${d.x},${d.y})`;
    })
    .attr("opacity", 0)
    .remove();

  // Save positions for next render
  oldPositions.clear();
  nodeData.forEach(d => oldPositions.set(d.id, { x: d.x, y: d.y }));

  // Re-build node contents
  nodeUpdate.selectAll("*").remove();

  // --- FLOATING LABELS ---
  const rawLabels = appData.config.labels || [];
  const labelsData = rawLabels.map(d => {
    const coords = getLabelCoordinates(d, rootNode);
    return { ...d, renderX: coords.x, renderY: coords.y, visible: coords.visible };
  }).filter(d => d.visible);

  const labelGroup = g.selectAll(".floating-label").data(labelsData, d => d.id);
  
  const labelEnter = labelGroup.enter().append("g")
    .attr("class", "floating-label")
    .attr("transform", d => `translate(${d.renderX},${d.renderY})`)
    .style("cursor", editMode ? "grab" : "default")
    .on("click", (event, d) => {
       if (!editMode) return;
       event.stopPropagation();
       selectedNodeIds.clear();
       selectedLabelId = d.id;
       openDrawerForLabel(d);
       renderChart();
    });

  // Invisible rect to provide a solid hitbox for grabbing labels
  labelEnter.append("rect")
    .attr("x", -150)
    .attr("y", -30)
    .attr("width", 300)
    .attr("height", 60)
    .attr("fill", "transparent")
    .style("pointer-events", "all");

  labelEnter.append("text")
    .attr("text-anchor", "middle")
    .attr("dominant-baseline", "middle")
    .attr("fill", d => d.color || "var(--color-text-primary)")
    .attr("font-weight", "bold")
    .attr("font-size", d => (d.fontSize || 24) + "px")
    .style("pointer-events", "none") // Handled by invisible rect above
    .text(d => d.text);

  labelGroup.merge(labelEnter)
    .transition(transition)
    .attr("transform", d => `translate(${d.renderX},${d.renderY})`)
    .style("cursor", editMode ? "grab" : "default")
    .select("text")
    .attr("fill", d => d.color || "var(--color-text-primary)")
    .attr("font-size", d => (d.fontSize || 24) + "px")
    .text(d => d.text);

  labelGroup.exit().remove();

  if (editMode) {
    g.selectAll(".floating-label").call(d3.drag().on("start", labelDragStarted).on("drag", labelDragged).on("end", labelDragEnded));
  }


  // Setup Image Clip Path
  let defs = g.select("defs");
  if (defs.empty()) {
    defs = g.append("defs");
  }
  let clip = defs.select("#avatar-clip");
  if (clip.empty()) {
    clip = defs.append("clipPath").attr("id", "avatar-clip");
    clip.append("rect");
  }
  clip.select("rect")
     .attr("x", cardWidth / 2 - 52)
     .attr("y", -cardHeight / 2 + 20)
     .attr("width", 40)
     .attr("height", 40)
     .attr("rx", 20);

  nodeUpdate.each(function(d) {
    const nodeEl = d3.select(this);
    if (d.data.synthetic) { return; } 

    // Register delayed hover popover listeners
    nodeEl.on("mouseenter", (event) => handleNodeMouseEnter(event, d))
          .on("mouseleave", handleNodeMouseLeave); 
    
    const dept = appData.departments.find(dp => dp.id === d.data.department_id);
    const deptName = dept ? dept.name : "No Dept";
    const deptColor = getDeptColor(d.data.department_id);
    const isSelected = selectedNodeIds.has(d.id);
    const isGhost = d.data.is_open_role === true;

    // Card BG
    nodeEl.append("rect").attr("x", -cardWidth/2).attr("y", -cardHeight/2).attr("width", cardWidth).attr("height", cardHeight).attr("rx", 8)
      .attr("class", `card ${isSelected ? 'card-selected' : ''} ${isGhost ? 'card-ghost' : ''}`).attr("fill", "var(--color-card-bg)")
      .attr("stroke", isSelected ? "var(--color-accent)" : "var(--color-card-border)").attr("stroke-width", isSelected ? 2 : 1)
      .style("cursor", editMode ? "grab" : "pointer")
      .on("click", (event) => { 
         if(editMode) return; // In Edit Mode, selection is natively handled by dragended to prevent DOM conflicts
         if(event.defaultPrevented) return; 
         
         if (event.shiftKey) {
           if (selectedNodeIds.has(d.id)) selectedNodeIds.delete(d.id);
           else selectedNodeIds.add(d.id);
         } else {
           selectedNodeIds.clear();
           selectedNodeIds.add(d.id);
         }
         openDrawer(d.data); 
         renderChart(); 
      });

    // Top Dept Color Bar
    nodeEl.append("path")
      .attr("d", `M${-cardWidth/2+8},${-cardHeight/2} h${cardWidth-16} a8,8 0 0 1 8,8 v-4 h${-cardWidth} v4 a8,8 0 0 1 8,-8 z`)
      .attr("fill", deptColor)
      .style("pointer-events", "none");

    const displayName = isGhost ? (d.data.name || "VACANT ROLE") : (d.data.name || "Unnamed");

    if (isCompact) {
      // COMPACT THEME RENDER
      const textX = -cardWidth/2 + 16;
      nodeEl.append("text").attr("x", textX).attr("y", -cardHeight/2 + 25).attr("fill", "var(--color-text-primary)").attr("font-weight", "600").text(displayName);
      nodeEl.append("text").attr("x", textX).attr("y", -cardHeight/2 + 45).attr("fill", "var(--color-text-secondary)").attr("font-size", "11px").text(d.data.title || (isGhost ? "Open Requisition" : "No Title"));
      
      nodeEl.append("rect").attr("x", cardWidth/2 - 16 - deptName.length * 7).attr("y", -cardHeight/2 + 12).attr("width", deptName.length * 7 + 8).attr("height", 16).attr("rx", 4).attr("fill", "#333").style("pointer-events", "none");
      nodeEl.append("text").attr("x", cardWidth/2 - 12 - deptName.length * 7).attr("y", -cardHeight/2 + 23).attr("fill", "#ccc").attr("font-size", "9px").text(deptName);

    } else {
      // STANDARD THEME RENDER
      const textX = -cardWidth / 2 + 16;
      
      if (d.data.photo && !isGhost) {
        nodeEl.append("image")
          .attr("x", cardWidth / 2 - 52).attr("y", -cardHeight / 2 + 20).attr("width", 40).attr("height", 40)
          .attr("preserveAspectRatio", "xMidYMid slice").attr("clip-path", "url(#avatar-clip)")
          .attr("href", d.data.photo)
          .style("pointer-events", "none");
      }

      nodeEl.append("text").attr("x", textX).attr("y", -cardHeight/2 + 30).attr("fill", "var(--color-text-primary)").attr("font-weight", "600").text(displayName);
      nodeEl.append("text").attr("x", textX).attr("y", -cardHeight/2 + 46).attr("fill", "var(--color-text-primary)").attr("font-size", "11px").attr("opacity", 0.9).text(d.data.title || (isGhost ? "Open Requisition" : "No Title"));
      
      if (!isGhost) {
        nodeEl.append("text").attr("x", textX).attr("y", -cardHeight/2 + 60).attr("fill", "var(--color-text-secondary)").attr("font-size", "11px").text(d.data.email || "");
      } else {
        nodeEl.append("rect").attr("x", textX).attr("y", -cardHeight/2 + 50).attr("width", 50).attr("height", 14).attr("rx", 3).attr("fill", "var(--color-text-secondary)").attr("opacity", 0.2).style("pointer-events", "none");
        nodeEl.append("text").attr("x", textX + 6).attr("y", -cardHeight/2 + 61).attr("fill", "var(--color-text-secondary)").attr("font-size", "9px").attr("font-weight", "bold").text("HIRING");
      }
      
      nodeEl.append("rect").attr("x", textX).attr("y", -cardHeight/2 + 68).attr("width", Math.min(cardWidth-textX-16, deptName.length * 7 + 16)).attr("height", 18).attr("rx", 9).attr("fill", "#333").style("pointer-events", "none");
      nodeEl.append("text").attr("x", textX + 8).attr("y", -cardHeight/2 + 81).attr("fill", "#ccc").attr("font-size", "10px").text(deptName);
    }

    // Expand/Collapse Button Indicator
    const hasChildren = !!d.children;
    const hasHiddenChildren = !!d._children;
    if (hasChildren || hasHiddenChildren) {
      const isCollapsed = collapsedNodes.has(d.id);
      const btn = nodeEl.append("g")
        .attr("class", "collapse-btn")
        .attr("transform", `translate(0, ${cardHeight/2})`)
        .style("cursor", "pointer")
        .on("click", (event) => {
           event.stopPropagation();
           if (isCollapsed) collapsedNodes.delete(d.id);
           else collapsedNodes.add(d.id);
           renderChart();
        });
      
      btn.append("circle")
         .attr("r", 10)
         .attr("fill", isCollapsed ? "var(--color-success)" : "var(--color-card-bg)")
         .attr("stroke", isCollapsed ? "var(--color-success)" : "var(--color-card-border)");
      btn.append("text")
         .attr("y", 4)
         .attr("text-anchor", "middle")
         .attr("fill", isCollapsed ? "#fff" : "var(--color-text-primary)")
         .attr("font-size", "12px")
         .attr("font-weight", "bold")
         .style("pointer-events", "none")
         .text(isCollapsed ? "+" : "-");
    }
  });

  if (editMode) {
    const dragBehavior = d3.drag()
      .filter(event => {
        return !event.ctrlKey && !event.button && !event.target.closest('.collapse-btn');
      })
      .on("start", dragstarted)
      .on("drag", dragged)
      .on("end", dragended);

    nodeUpdate.filter(d => !d.data.synthetic).call(dragBehavior);
  }
}

// =========================================================================
// DRAG AND DROP COORDINATION LIFECYCLES
// =========================================================================

// Label Drag Logic
let draggedLabelNode = null;
let hasDraggedLabel = false;

/**
 * D3 drag gesture initializer for floating labels.
 * Resets the gesture motion tracker flag and applies grabbing cursor aesthetics.
 * @param {DragEvent} event - The D3 drag event.
 * @param {Object} d - The associated D3 datum containing label properties.
 * @returns {void}
 */
function labelDragStarted(event, d) {
  hasDraggedLabel = false;
  d3.select(this).style("cursor", "grabbing");
  draggedLabelNode = d;
}

/**
 * D3 drag active translation handler for floating labels.
 * Incrementally mutates the label's X/Y coordinates and translates its SVG representation.
 * Sets the motion tracker to true to distinguish from click events.
 * @param {DragEvent} event - The active D3 drag translation event.
 * @param {Object} d - The label datum.
 * @returns {void}
 */
function labelDragged(event, d) {
  hasDraggedLabel = true;
  
  if (d.attachedNodeId) {
    if (d.adjustX === undefined) d.adjustX = 0;
    if (d.adjustY === undefined) d.adjustY = 0;
    
    d.adjustX += event.dx;
    d.adjustY += event.dy;
    
    // Clamp to valid slider range
    d.adjustX = Math.max(-200, Math.min(200, d.adjustX));
    d.adjustY = Math.max(-200, Math.min(200, d.adjustY));
    
    // If the label drawer is open for this label, sync the sliders and number fields in real time
    if (selectedLabelId === d.id) {
      const sliderX = document.getElementById('edit_label_adjust_x');
      const numberX = document.getElementById('edit_label_adjust_x_num');
      const sliderY = document.getElementById('edit_label_adjust_y');
      const numberY = document.getElementById('edit_label_adjust_y_num');
      
      if (sliderX) sliderX.value = Math.round(d.adjustX);
      if (numberX) numberX.value = Math.round(d.adjustX);
      if (sliderY) sliderY.value = Math.round(d.adjustY);
      if (numberY) numberY.value = Math.round(d.adjustY);
    }
  } else {
    d.x += event.dx;
    d.y += event.dy;
  }
  
  const coords = getLabelCoordinates(d);
  d3.select(this).attr("transform", `translate(${coords.x},${coords.y})`);
}

/**
 * D3 drag gesture finalizer for floating labels.
 * Restores visual grab states.
 * 
 * CRITICAL WORKAROUND:
 * If no physical translational displacement was detected (hasDraggedLabel === false),
 * the event is interpreted as a standard click gesture. This clears multi-node selections,
 * focuses the label within the drawer context, and triggers a chart render cycle.
 * Otherwise, records an undo snapshot and persists updated label placement to the config.json.
 * 
 * @param {DragEvent} event - The terminating D3 drag event.
 * @param {Object} d - The label datum.
 * @returns {Promise<void>}
 */
async function labelDragEnded(event, d) {
  d3.select(this).style("cursor", "grab");
  
  if (!hasDraggedLabel) {
    selectedNodeIds.clear();
    selectedLabelId = d.id;
    openDrawerForLabel(d);
    renderChart();
    return;
  }
  
  // Calculate standard x and y for backward compatibility
  if (d.attachedNodeId) {
    const { width, height } = getCardDimensions();
    const base = getCardinalBaseOffset(d.attachedDirection || 'center', width, height);
    d.x = base.x + (d.adjustX || 0);
    d.y = base.y + (d.adjustY || 0);
  }
  
  pushToHistory();
  if (workspaceDir) {
    await window.electronAPI.saveConfig(workspaceDir, appData.config);
  }
}

// Node Drag Logic
let draggedNode = null;
let dropTarget = null;
let hasDragged = false;

/**
 * D3 drag gesture initializer for personnel cards.
 * Resets displacement flags, applies grabbing classes, and enforces active node selection.
 * Clears prior selections unless the Shift modifier is actively held.
 * @param {DragEvent} event - The initiating drag event.
 * @param {d3.HierarchyNode} d - The D3 hierarchical node datum.
 * @returns {void}
 */
function dragstarted(event, d) {
  handleNodeMouseLeave(); // Clear popover on drag start!
  hasDragged = false;
  dropTarget = null;
  d3.select(this).select("rect.card").style("cursor", "grabbing");
  draggedNode = d;
  
  // If we start dragging a node not in selection, clear and select it
  if (!selectedNodeIds.has(d.id)) {
    if (!event.sourceEvent.shiftKey) selectedNodeIds.clear();
    selectedNodeIds.add(d.id);
    renderChart();
  }
}

/**
 * D3 drag gesture active translation handler for personnel cards.
 * Provides real-time feedback by translating the primary dragged element.
 * Scans the D3 canvas layout for valid parent card drop targets using radial distance metrics.
 * Highlights valid candidates with visual success classes and rejects invalid selections (self/descendants).
 * @param {DragEvent} event - The active translation event.
 * @param {d3.HierarchyNode} d - The node datum being translated.
 * @returns {void}
 */
function dragged(event, d) {
  hasDragged = true;
  dropTarget = null; // Reset drop target at start of tick

  // Move visually just the dragged node for feedback
  d3.select(this).attr("transform", `translate(${event.x},${event.y})`);
  
  g.selectAll(".node rect.card").attr("stroke", targetData => {
    if (selectedNodeIds.has(targetData.id)) return "var(--color-accent)"; // Self / Selected
    const dx = targetData.x - event.x, dy = targetData.y - event.y;
    const dist = Math.sqrt(dx*dx + dy*dy);
    
    // Cannot drop on self or other selected nodes
    if(dist < 100 && !selectedNodeIds.has(targetData.id) && !targetData.data.synthetic) { 
      dropTarget = targetData; 
      return "var(--color-success)"; // Valid Drop Target
    }
    return "var(--color-card-border)"; // Default
  });

  // Render visual holographic ghost drop-zone previews
  updateDragPreview(d, event);
}

/**
 * D3 drag gesture finalizer for personnel cards.
 * Restores node cursor indicators and evaluates movement thresholds.
 * 
 * CRITICAL WORKAROUND (D3 Drag vs. Click Conflict):
 * If no physical translational displacement was detected (hasDragged === false),
 * the event is interpreted as a standard click gesture. It updates single or multi-selection caches,
 * opens the profile drawer, and schedules a chart refresh.
 * 
 * Hierarchy Re-parenting:
 * If a valid drop target is active, re-parents all selected nodes to the drop target (avoiding loops).
 * If dropped on the empty background canvas, detaches all selected nodes to root status (reports_to = null).
 * Writes changes atomically to flat JSON personnel records.
 * 
 * @param {DragEvent} event - The terminating drag event.
 * @param {d3.HierarchyNode} d - The dragged node datum.
 * @returns {Promise<void>}
 */
async function dragended(event, d) {
  d3.select(this).select("rect.card").style("cursor", "grab");
  
  // Fully clean up visual preview overlays
  updateDragPreview(null);

  // If click without moving
  if (!hasDragged) {
    dropTarget = null; draggedNode = null;
    selectedLabelId = null;
    if (event.sourceEvent.shiftKey) {
      if (selectedNodeIds.has(d.id)) selectedNodeIds.delete(d.id);
      else selectedNodeIds.add(d.id);
    } else {
      selectedNodeIds.clear();
      selectedNodeIds.add(d.id);
    }
    openDrawer(d.data); 
    renderChart();
    return;
  }

  // Handle valid drop for ALL selected nodes
  if (dropTarget) {
    pushToHistory();
    let anyCircular = false;
    let movedCount = 0;
    for (const sId of selectedNodeIds) {
      // Prevent circular loops on drop target
      const sNode = g.selectAll(".node").data().find(n => n.id === sId);
      if (sNode) {
        if (sId === dropTarget.id) {
          continue; // Dragging onto self is ignored
        }
        if (isDescendant(sNode, dropTarget)) {
          anyCircular = true;
          continue;
        }
        const person = appData.people.find(p => p.id === sId);
        if (person) {
          person.reports_to = dropTarget.id;
          if (workspaceDir) await window.electronAPI.savePerson(workspaceDir, person); 
          movedCount++;
        }
      }
    }
    if (anyCircular) {
      showNotification("Circular Reference Blocked: Cannot make a manager report to one of their own reports!", "error");
    }
    if (movedCount > 0) {
      showSaveStatus("Bulk Move Saved");
    }
  } else {
    // Dropped onto empty space: Detach all selected nodes to root level
    pushToHistory();
    for (const sId of selectedNodeIds) {
      const person = appData.people.find(p => p.id === sId);
      if (person && person.reports_to !== null) {
        person.reports_to = null;
        if (workspaceDir) await window.electronAPI.savePerson(workspaceDir, person);
      }
    }
    showSaveStatus("Detached Selected");
  }
  
  dropTarget = null; 
  draggedNode = null; 
  renderChart();
}

/**
 * Checks if a target node is a direct or deep hierarchical descendant of a prospective parent node.
 * Prevents recursive circular loop references during drag-and-drop tree re-parenting.
 * @param {d3.HierarchyNode} parent - The prospective ancestor node.
 * @param {d3.HierarchyNode} child - The node whose ancestry is being validated.
 * @returns {boolean} True if the child is a descendant of the parent.
 */
function isDescendant(parent, child) {
  let curr = child;
  while(curr.parent) { if(curr.parent.id === parent.id) return true; curr = curr.parent; }
  return false;
}

/**
 * Rescales and translates the main SVG container viewport to perfectly frame all rendered elements.
 * Automatically computes bounding boxes, applies safe margins, and executes a smooth animated zoom transition.
 * @returns {void}
 */
function fitToScreen() {
  if (g.node().getBBox().width === 0) return;
  const bounds = g.node().getBBox(), fullWidth = svg.node().clientWidth, fullHeight = svg.node().clientHeight;
  const midX = bounds.x + bounds.width / 2, midY = bounds.y + bounds.height / 2;
  const scale = 0.85 / Math.max(bounds.width / fullWidth, bounds.height / fullHeight);
  const translate = [fullWidth / 2 - scale * midX, fullHeight / 2 - scale * midY];
  svg.transition().duration(500).call(zoom.transform, d3.zoomIdentity.translate(translate[0], translate[1]).scale(scale));
}

/**
 * DRAWER & PROFILE MANAGEMENT
 */

/**
 * Opens the slide-out drawer panel contextually configured to edit floating canvas text labels.
 * Triggers opacity transitions and initializes sub-rendering processes.
 * @param {Object} labelData - The floating label data record.
 * @returns {void}
 */
function openDrawerForLabel(labelData) {
  els.drawerOverlay.classList.remove('hidden');
  els.profileDrawer.classList.remove('closed'); 
  setTimeout(() => els.drawerOverlay.classList.replace('opacity-0', 'opacity-100'), 10);
  renderLabelDrawer(labelData);
}

/**
 * Populates the slide-out drawer's interior DOM nodes with form controls corresponding to label properties.
 * Displays edit fields if administrative Edit Mode is active; shows read-only guidelines otherwise.
 * @param {Object} labelData - The floating label data record.
 * @returns {void}
 */
function renderLabelDrawer(labelData) {
  document.getElementById('drawer-title').textContent = "Edit Label";
  document.getElementById('btn-delete-profile').textContent = "Delete Label";
  
  if (editMode) {
    const personOptions = appData.people.map(p => `
      <option value="${p.id}" ${labelData.attachedNodeId === p.id ? 'selected' : ''}>
        ${p.name || 'Unnamed'} (${p.title || 'No Title'})
      </option>
    `).join('');

    const isAttached = !!labelData.attachedNodeId;

    let attachmentControlsHtml = '';
    if (isAttached) {
      const dir = labelData.attachedDirection || 'center';
      const adjX = Math.round(labelData.adjustX || 0);
      const adjY = Math.round(labelData.adjustY || 0);

      attachmentControlsHtml = `
        <div class="mb-3">
          <label class="block text-xs text-[var(--color-text-secondary)] mb-1">Cardinal Direction</label>
          <select id="edit_label_direction" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]">
            <option value="center" ${dir === 'center' ? 'selected' : ''}>Center</option>
            <option value="top" ${dir === 'top' ? 'selected' : ''}>Top</option>
            <option value="bottom" ${dir === 'bottom' ? 'selected' : ''}>Bottom</option>
            <option value="left" ${dir === 'left' ? 'selected' : ''}>Left</option>
            <option value="right" ${dir === 'right' ? 'selected' : ''}>Right</option>
          </select>
        </div>
        <div class="mb-3">
          <div class="flex justify-between items-center mb-1">
            <label class="text-xs text-[var(--color-text-secondary)]">Horizontal Adjustment</label>
            <input type="number" id="edit_label_adjust_x_num" min="-200" max="200" value="${adjX}" class="w-16 bg-[var(--color-input-bg)] text-right text-xs text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-1.5 py-0.5 focus:outline-none focus:border-[var(--color-accent)]">
          </div>
          <input type="range" id="edit_label_adjust_x" min="-200" max="200" value="${adjX}" class="w-full h-1 bg-[var(--color-border-strong)] rounded-lg appearance-none cursor-pointer accent-[var(--color-accent)]">
        </div>
        <div class="mb-3">
          <div class="flex justify-between items-center mb-1">
            <label class="text-xs text-[var(--color-text-secondary)]">Vertical Adjustment</label>
            <input type="number" id="edit_label_adjust_y_num" min="-200" max="200" value="${adjY}" class="w-16 bg-[var(--color-input-bg)] text-right text-xs text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-1.5 py-0.5 focus:outline-none focus:border-[var(--color-accent)]">
          </div>
          <input type="range" id="edit_label_adjust_y" min="-200" max="200" value="${adjY}" class="w-full h-1 bg-[var(--color-border-strong)] rounded-lg appearance-none cursor-pointer accent-[var(--color-accent)]">
        </div>
      `;
    }

    els.drawerContent.innerHTML = `
      <div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">Text</label><input type="text" id="edit_label_text" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]" value="${labelData.text}"></div>
      <div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">Font Size</label><input type="number" id="edit_label_size" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]" value="${labelData.fontSize || 24}"></div>
      <div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">Color</label><input type="color" id="edit_label_color" class="w-full h-10 p-0 border-0 rounded cursor-pointer" value="${labelData.color || '#E0E0E0'}"></div>
      <div class="mb-3">
        <label class="block text-xs text-[var(--color-text-secondary)] mb-1">Position Attachment</label>
        <select id="edit_label_attachment" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]">
          <option value="" ${!labelData.attachedNodeId ? 'selected' : ''}>Free Floating (Absolute)</option>
          ${personOptions}
        </select>
      </div>
      <div id="label_attachment_settings">
        ${attachmentControlsHtml}
      </div>
    `;

    // Attachment dropdown live listener
    const attachmentSelect = document.getElementById('edit_label_attachment');
    if (attachmentSelect) {
      attachmentSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        const prevAttachedId = labelData.attachedNodeId || "";
        
        if (val !== prevAttachedId) {
          // Calculate absolute coordinates first
          let absX = labelData.x;
          let absY = labelData.y;
          
          const rootNode = buildHierarchy();
          if (prevAttachedId && rootNode) {
            const prevNode = rootNode.descendants().find(n => n.id === prevAttachedId);
            if (prevNode) {
              const { width, height } = getCardDimensions();
              const base = getCardinalBaseOffset(labelData.attachedDirection || 'center', width, height);
              absX = prevNode.x + base.x + (labelData.adjustX || 0);
              absY = prevNode.y + base.y + (labelData.adjustY || 0);
            }
          }
          
          if (val) {
            // Target node
            if (rootNode) {
              const newNode = rootNode.descendants().find(n => n.id === val);
              if (newNode) {
                labelData.attachedNodeId = val;
                labelData.attachedDirection = labelData.attachedDirection || 'top';
                const { width, height } = getCardDimensions();
                const base = getCardinalBaseOffset(labelData.attachedDirection, width, height);
                labelData.adjustX = absX - newNode.x - base.x;
                labelData.adjustY = absY - newNode.y - base.y;
                
                // Clamp adjust X and Y
                labelData.adjustX = Math.max(-200, Math.min(200, labelData.adjustX));
                labelData.adjustY = Math.max(-200, Math.min(200, labelData.adjustY));
              } else {
                labelData.attachedNodeId = val;
                labelData.attachedDirection = 'top';
                labelData.adjustX = 0;
                labelData.adjustY = 0;
              }
            } else {
              labelData.attachedNodeId = val;
              labelData.attachedDirection = 'top';
              labelData.adjustX = 0;
              labelData.adjustY = 0;
            }
          } else {
            // Convert to free floating
            labelData.x = absX;
            labelData.y = absY;
            labelData.attachedNodeId = null;
            delete labelData.attachedDirection;
            delete labelData.adjustX;
            delete labelData.adjustY;
          }
        }
        
        // Rerender drawer to sync visibility of dynamic selectors/sliders
        renderLabelDrawer(labelData);
        renderChart();
      });
    }

    const directionSelect = document.getElementById('edit_label_direction');
    if (directionSelect) {
      directionSelect.addEventListener('change', (e) => {
        labelData.attachedDirection = e.target.value;
        renderChart();
      });
    }

    // Connect slider + number fields for X and Y adjustment
    const setupAdjustListeners = (sliderId, numId, fieldKey) => {
      const slider = document.getElementById(sliderId);
      const num = document.getElementById(numId);
      if (slider && num) {
        const updateVal = (val) => {
          labelData[fieldKey] = parseInt(val) || 0;
          renderChart();
        };
        slider.addEventListener('input', (e) => {
          num.value = e.target.value;
          updateVal(e.target.value);
        });
        num.addEventListener('input', (e) => {
          slider.value = e.target.value;
          updateVal(e.target.value);
        });
      }
    };

    setupAdjustListeners('edit_label_adjust_x', 'edit_label_adjust_x_num', 'adjustX');
    setupAdjustListeners('edit_label_adjust_y', 'edit_label_adjust_y_num', 'adjustY');

    // Live update listeners for core inputs
    const textInput = document.getElementById('edit_label_text');
    if (textInput) {
      textInput.addEventListener('input', (e) => {
        labelData.text = e.target.value;
        renderChart();
      });
    }
    const sizeInput = document.getElementById('edit_label_size');
    if (sizeInput) {
      sizeInput.addEventListener('input', (e) => {
        labelData.fontSize = parseInt(e.target.value) || 24;
        renderChart();
      });
    }
    const colorInput = document.getElementById('edit_label_color');
    if (colorInput) {
      colorInput.addEventListener('input', (e) => {
        labelData.color = e.target.value;
        renderChart();
      });
    }

    // Auto focus the primary text input on edit
    setTimeout(() => {
      if (textInput) {
        textInput.focus();
        textInput.select();
      }
    }, 50);

    bindDrawerShortcutListeners();

  } else {
    els.drawerContent.innerHTML = `
      <div class="flex items-center justify-center h-full text-[var(--color-text-secondary)] text-sm">
        Toggle Edit Mode to modify this label.
      </div>
    `;
  }
}

/**
 * Opens the slide-out drawer panel contextually configured to manage personnel records.
 * Triggers entering opacity overlay transitions and triggers drawer panel rendering.
 * @param {Object} personData - The target person flat data record.
 * @returns {void}
 */
function openDrawer(personData) { 
  els.drawerOverlay.classList.remove('hidden');
  els.profileDrawer.classList.remove('closed'); 
  setTimeout(() => els.drawerOverlay.classList.replace('opacity-0', 'opacity-100'), 10);
  renderDrawer(personData); 
}

/**
 * Closes the slide-out drawer, plays smooth exit transitions, resets selection sets,
 * and schedules a fresh chart rendering update.
 * @returns {void}
 */
function closeDrawer() { 
  els.profileDrawer.classList.add('closed'); 
  els.drawerOverlay.classList.replace('opacity-100', 'opacity-0');
  setTimeout(() => els.drawerOverlay.classList.add('hidden'), 300);
  selectedNodeIds.clear(); 
  selectedLabelId = null;
  renderChart(); 
}

/**
 * Binds keydown event listeners to all input/select elements within the drawer content
 * to automatically trigger save on 'Enter' and close on 'Escape'.
 */
function bindDrawerShortcutListeners() {
  if (!editMode) return;
  const inputs = els.drawerContent.querySelectorAll('input, select, textarea');
  inputs.forEach(input => {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSaveProfileClick();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeDrawer();
      }
    });
  });
}

/**
 * Renders drawer content. Handles single selection and bulk multi-selection.
 * @param {Object|null} [personData=null] - Optional person record. Falls back to active selection set if omitted.
 * @returns {void}
 */
function renderDrawer(personData = null) {
  if (selectedLabelId) {
    const labelData = appData.config.labels.find(l => l.id === selectedLabelId);
    if (labelData) return renderLabelDrawer(labelData);
  }

  if (selectedNodeIds.size === 0) return;

  document.getElementById('btn-delete-profile').textContent = "Delete Person";

  // Bulk Edit Mode
  if (selectedNodeIds.size > 1) {
    els.drawerTitle = document.getElementById('drawer-title');
    els.drawerTitle.textContent = `Bulk Edit (${selectedNodeIds.size} Selected)`;
    const deptOptions = appData.departments.map(d => `<option value="${d.id}">${d.name}</option>`).join('');
    
    if (editMode) {
      els.drawerContent.innerHTML = `
        <div class="p-3 mb-4 bg-[var(--color-button-bg)] rounded border border-[var(--color-border-strong)] text-[var(--color-text-secondary)] text-xs">
          You are editing multiple profiles. Leave fields blank to keep their existing values.
        </div>
        <div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">Assign Department</label><select id="edit_bulk_dept" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]"><option value="">-- No Change --</option><option value="CLEAR">None (Remove Dept)</option>${deptOptions}</select></div>
      `;
      bindDrawerShortcutListeners();
    } else {
      els.drawerContent.innerHTML = `
        <div class="flex items-center justify-center h-full text-[var(--color-text-secondary)] text-sm">
          ${selectedNodeIds.size} Profiles Selected. Toggle Edit Mode to perform bulk updates.
        </div>
      `;
    }
    return;
  }

  // Single Edit Mode
  document.getElementById('drawer-title').textContent = "Profile Details";
  if (!personData) personData = appData.people.find(p => p.id === Array.from(selectedNodeIds)[0]);
  if (!personData) return;

  const deptOptions = appData.departments.map(d => `<option value="${d.id}" ${d.id === personData.department_id ? 'selected' : ''}>${d.name}</option>`).join('');
  
  const customHtml = appData.config.customFields.map(f => {
    const val = (personData.custom_fields && personData.custom_fields[f.key]) || '';
    if (editMode) return `<div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">${f.label}</label><input type="${f.type === 'date' ? 'date' : 'text'}" id="custom_${f.key}" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]" value="${val}"></div>`;
    return `<div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">${f.label}</label><div class="text-sm text-[var(--color-text-primary)]">${val || '-'}</div></div>`;
  }).join('');

  if (editMode) {
    els.drawerContent.innerHTML = `
      <div class="mb-3 flex items-center justify-between">
        <label class="block text-xs text-[var(--color-text-secondary)] font-medium">Open Role (Vacant)</label>
        <input type="checkbox" id="edit_is_open_role" class="cursor-pointer h-4 w-4 rounded border-border-strong text-accent focus:ring-accent" ${personData.is_open_role ? 'checked' : ''}>
      </div>
      <div class="mb-3 flex items-center justify-between">
        <label class="block text-xs text-[var(--color-text-secondary)] font-medium">Dotted Line / Contract Link</label>
        <input type="checkbox" id="edit_dotted_line" class="cursor-pointer h-4 w-4 rounded border-border-strong text-accent focus:ring-accent" ${personData.dottedLine ? 'checked' : ''}>
      </div>
      <div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">Name</label><input type="text" id="edit_name" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]" value="${personData.name || ''}"></div>
      <div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">Job Title</label><input type="text" id="edit_title" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]" value="${personData.title || ''}"></div>
      <div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">Email</label><input type="email" id="edit_email" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]" value="${personData.email || ''}"></div>
      <div class="mb-3">
        <label class="block text-xs text-[var(--color-text-secondary)] mb-1">Photo</label>
        <div class="flex gap-2">
          <button id="btn-upload-photo" class="px-3 py-1.5 bg-[var(--color-button-bg)] hover:bg-[var(--color-button-hover)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded text-xs cursor-pointer transition">Upload Local</button>
          <input type="url" id="edit_photo" placeholder="or paste URL..." class="flex-1 w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]" value="${personData.photo || ''}">
        </div>
      </div>
      <div class="mb-3"><label class="block text-xs text-[var(--color-text-secondary)] mb-1">Department</label><select id="edit_dept" class="w-full bg-[var(--color-input-bg)] text-[var(--color-text-primary)] border border-[var(--color-border-strong)] rounded px-3 py-1.5 focus:outline-none focus:border-[var(--color-accent)]"><option value="">None</option>${deptOptions}</select></div>
      <div class="mt-4 pt-4 border-t border-[var(--color-border-subtle)]"><h3 class="text-xs font-semibold mb-3 text-[var(--color-text-primary)]">Custom Fields</h3>${customHtml}</div>
    `;

    document.getElementById('btn-upload-photo').addEventListener('click', async () => {
      if (!workspaceDir) return;
      const photoPath = await window.electronAPI.selectAndCopyImage(workspaceDir, personData.id);
      if (photoPath) {
        document.getElementById('edit_photo').value = photoPath;
      }
    });

    // Auto focus the primary Name input on edit (or first bulk edit control)
    setTimeout(() => {
      const firstInput = document.getElementById('edit_name') || document.getElementById('edit_bulk_dept');
      if (firstInput) {
        firstInput.focus();
        if (firstInput.select) firstInput.select();
      }
    }, 50);

    bindDrawerShortcutListeners();

  } else {
    els.drawerContent.innerHTML = `
      <div class="mb-4 flex gap-4 items-center">
        ${personData.photo ? `<img src="${personData.photo}" class="w-16 h-16 rounded-full object-cover border border-[var(--color-border-subtle)]">` : ''}
        <div>
          <h1 class="text-xl font-semibold text-[var(--color-text-primary)]">${personData.name || 'Unnamed'}</h1>
          <div class="text-sm font-medium text-[var(--color-text-primary)] opacity-90">${personData.title || ''}</div>
          <div class="text-[var(--color-text-secondary)] mt-1">${personData.email || 'No email'}</div>
        </div>
      </div>
      <div class="mb-4 p-3 bg-[var(--color-panel-bg)] rounded border border-[var(--color-border-subtle)] border-l-4" style="border-left-color: ${getDeptColor(personData.department_id)}">
        <div class="text-xs text-[var(--color-text-secondary)] mb-1">Department</div>
        <div class="font-medium text-[var(--color-text-primary)]">${appData.departments.find(d => d.id === personData.department_id)?.name || 'None'}</div>
      </div>
      ${personData.dottedLine ? `
      <div class="mb-4 p-3 bg-[var(--color-panel-bg)] rounded border border-[var(--color-border-subtle)] border-l-4 border-l-amber-500">
        <div class="text-xs text-[var(--color-text-secondary)] mb-1">Relationship Type</div>
        <div class="font-medium text-[var(--color-text-primary)] flex items-center gap-1.5">
          <svg class="text-amber-500 shrink-0" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
          Contract / Dotted Line Link
        </div>
      </div>
      ` : ''}
      <div class="mt-6 pt-4 border-t border-[var(--color-border-subtle)]"><h3 class="text-xs font-semibold text-[var(--color-text-secondary)] mb-3 uppercase tracking-wider">Custom Fields</h3>${customHtml}</div>
    `;
  }
}

/**
 * Persists the drawer's active modifications back to the local database structure.
 * Handles three distinct editing contexts:
 * 1. Floating Text Labels (modifies configuration properties).
 * 2. Multi-Select Node Bulk Editing (batch updates department values).
 * 3. Single Personnel Profile Editing (extracts input text and open-requisition states).
 * 
 * CRITICAL PROCESS:
 * If a person's name changes, triggers `electronAPI.renamePersonFiles` to safely rename the underlying
 * JSON and image assets on disk, and cascades updates to subordinate child node pointer records.
 * 
 * @returns {Promise<void>}
 */
async function handleSaveProfileClick() {
  try {
    pushToHistory();

    if (selectedLabelId) {
       const labelData = appData.config.labels.find(l => l.id === selectedLabelId);
       if (labelData) {
         labelData.text = document.getElementById('edit_label_text').value;
         labelData.fontSize = parseInt(document.getElementById('edit_label_size').value) || 24;
         labelData.color = document.getElementById('edit_label_color').value;
         
         const selectAttachment = document.getElementById('edit_label_attachment');
         const newAttachedId = selectAttachment ? selectAttachment.value : "";
         const prevAttachedId = labelData.attachedNodeId || "";
         
         if (newAttachedId) {
           labelData.attachedNodeId = newAttachedId;
           labelData.attachedDirection = document.getElementById('edit_label_direction')?.value || labelData.attachedDirection || 'top';
           labelData.adjustX = parseInt(document.getElementById('edit_label_adjust_x_num')?.value) || 0;
           labelData.adjustY = parseInt(document.getElementById('edit_label_adjust_y_num')?.value) || 0;
           
           // For backward-compatibility, write standard x and y
           const { width, height } = getCardDimensions();
           const base = getCardinalBaseOffset(labelData.attachedDirection, width, height);
           labelData.x = base.x + labelData.adjustX;
           labelData.y = base.y + labelData.adjustY;
         } else {
           // Transitioning to free floating
           if (prevAttachedId) {
             const rootNode = buildHierarchy();
             if (rootNode) {
               const prevNode = rootNode.descendants().find(n => n.id === prevAttachedId);
               if (prevNode) {
                 const { width, height } = getCardDimensions();
                 const base = getCardinalBaseOffset(labelData.attachedDirection || 'center', width, height);
                 labelData.x = prevNode.x + base.x + (labelData.adjustX || 0);
                 labelData.y = prevNode.y + base.y + (labelData.adjustY || 0);
               }
             }
           }
           labelData.attachedNodeId = null;
           delete labelData.attachedDirection;
           delete labelData.adjustX;
           delete labelData.adjustY;
         }
         
         if (workspaceDir) await window.electronAPI.saveConfig(workspaceDir, appData.config);
         showSaveStatus("Label Saved!");
         closeDrawer();
       }
       return;
    }

    // BULK SAVE
    if (selectedNodeIds.size > 1) {
       const newDept = document.getElementById('edit_bulk_dept').value;
       if (newDept !== "") {
         for (const sId of selectedNodeIds) {
           const personData = appData.people.find(p => p.id === sId);
           if (personData) {
             personData.department_id = (newDept === "CLEAR") ? "" : newDept;
             if (workspaceDir) await window.electronAPI.savePerson(workspaceDir, personData);
           }
         }
         showSaveStatus("Bulk Save Complete!");
         closeDrawer();
       }
       return;
    }

    // SINGLE SAVE
    const personData = appData.people.find(p => p.id === Array.from(selectedNodeIds)[0]);
    if (!personData) return;
    
    const newName = document.getElementById('edit_name').value.trim();
    let finalId = personData.id;

    // Handle Name Change -> ID change -> File rename
    if (newName !== personData.name && newName.length > 0) {
      const sanitized = newName.replace(/[^a-zA-Z0-9]/g, '_');
      finalId = `${sanitized}_${Date.now()}`;
      
      if (workspaceDir) {
        await window.electronAPI.renamePersonFiles(workspaceDir, personData.id, finalId);
      }
      
      // Update subordinates to point to new ID
      appData.people.forEach(p => {
        if (p.reports_to === personData.id) p.reports_to = finalId;
      });
      
      personData.id = finalId;
      selectedNodeIds.clear();
      selectedNodeIds.add(finalId);
    }

    personData.name = newName;
    personData.is_open_role = document.getElementById('edit_is_open_role') ? document.getElementById('edit_is_open_role').checked : false;
    personData.dottedLine = document.getElementById('edit_dotted_line') ? document.getElementById('edit_dotted_line').checked : false;
    personData.title = document.getElementById('edit_title').value;
    personData.email = document.getElementById('edit_email').value;
    personData.photo = document.getElementById('edit_photo').value;
    personData.department_id = document.getElementById('edit_dept').value;
    if (!personData.custom_fields) personData.custom_fields = {};
    
    appData.config.customFields.forEach(f => {
      const fieldEl = document.getElementById(`custom_${f.key}`);
      if (fieldEl) personData.custom_fields[f.key] = fieldEl.value;
    });
    
    if (workspaceDir) { await window.electronAPI.savePerson(workspaceDir, personData); showSaveStatus("Saved!"); }
    closeDrawer();
  } catch(e) {
    showSaveStatus("Error saving");
    console.error("Save error:", e);
  }
}

/**
 * Handles deleting active visual selections.
 * Contextually deletes active text canvas labels or selected personnel files.
 * Cascades subordinate manager reporting relationships during card deletion to maintain layout continuity.
 * @returns {Promise<void>}
 */
async function handleDeleteProfileClick() {
  if (selectedLabelId) {
    if(!confirm(`Delete this label?`)) return;
    pushToHistory();
    appData.config.labels = appData.config.labels.filter(l => l.id !== selectedLabelId);
    if (workspaceDir) await window.electronAPI.saveConfig(workspaceDir, appData.config);
    closeDrawer();
    return;
  }

  if (selectedNodeIds.size === 0) return;
  const count = selectedNodeIds.size;
  if(!confirm(`Delete ${count} selected profile(s)?`)) return;
  
  pushToHistory();
  if (workspaceDir) {
    showSaveStatus("Deleting...");
    const rootNode = buildHierarchy();
    
    for (const sId of selectedNodeIds) {
      const personData = appData.people.find(p => p.id === sId);
      if (personData) {
        await window.electronAPI.removePerson(workspaceDir, personData.id);
        
        // Detach any labels attached to this person and convert them to free floating
        if (appData.config.labels) {
          appData.config.labels.forEach(l => {
            if (l.attachedNodeId === personData.id) {
              if (rootNode) {
                const node = rootNode.descendants().find(n => n.id === personData.id);
                if (node) {
                  l.x = node.x + l.x;
                  l.y = node.y + l.y;
                }
              }
              l.attachedNodeId = null;
            }
          });
        }

        for (const p of appData.people) {
           if(p.reports_to === personData.id) {
             p.reports_to = personData.reports_to;
             await window.electronAPI.savePerson(workspaceDir, p);
           }
        }
        appData.people = appData.people.filter(p => p.id !== personData.id);
      }
    }
    
    // Save updated config with cleaned up labels
    await window.electronAPI.saveConfig(workspaceDir, appData.config);
    closeDrawer();
  }
}

/**
 * ACTIONS
 */

/**
 * Orchestrates creating a new person record.
 * Displays custom HTML prompt, initializes data payload, persists the record,
 * selects the newly created card, and focuses it in the side drawer.
 * @returns {Promise<void>}
 */
async function handleAddPerson() {
  if (!workspaceDir) return alert("Select a workspace from the File menu first!");
  const name = await customPrompt("Enter Name for new person:");
  if (!name) return;
  pushToHistory();
  const sanitized = name.trim().replace(/[^a-zA-Z0-9]/g, '_');
  const id = `${sanitized}_${Date.now()}`;
  const person = { id, name: name.trim(), title: "", email: "", photo: "", reports_to: null, department_id: "", custom_fields: {} };
  appData.people.push(person);
  await window.electronAPI.savePerson(workspaceDir, person);
  showSaveStatus();
  renderChart();
  
  setTimeout(() => { 
    selectedNodeIds.clear();
    selectedNodeIds.add(id); 
    openDrawer(person); 
    renderChart(); 
  }, 100);
}

/**
 * Orchestrates creating a new organizational department record.
 * Generates unique timestamp IDs, auto-assigns themed background color codes,
 * and triggers settings view reactive updates.
 * @returns {Promise<void>}
 */
async function handleAddDept() {
  if (!workspaceDir) return alert("Select a workspace from the File menu first!");
  const name = await customPrompt("Department Name:");
  if (name) {
    pushToHistory();
    const id = 'dept_' + Date.now();
    appData.departments.push({ id, name, description: "", color: getDeptColor(id) });
    await window.electronAPI.saveDepartment(workspaceDir, appData.departments);
    showSaveStatus();
    if(selectedNodeIds.size > 0 || !els.profileDrawer.classList.contains('closed')) renderDrawer();
  }
}

/**
 * Orchestrates creating a new floating canvas label.
 * Computes exact viewport midpoint offsets to drop labels accurately regardless of active zoom metrics.
 * Focuses newly created label text in drawer inputs.
 * @returns {Promise<void>}
 */
async function handleAddFloatingLabel() {
  if (!workspaceDir) return alert("Select a workspace from the File menu first!");
  const text = await customPrompt("Enter Label Text:");
  if (!text) return;
  pushToHistory();
  
  if (!appData.config.labels) appData.config.labels = [];

  // Calculate viewport center
  const svgNode = svg.node();
  const vpX = (-currentTransform.x + svgNode.clientWidth / 2) / currentTransform.k;
  const vpY = (-currentTransform.y + svgNode.clientHeight / 2) / currentTransform.k;

  const id = `lbl_${Date.now()}`;
  const label = { id, text, x: vpX, y: vpY, fontSize: 24, color: "#E0E0E0" };
  appData.config.labels.push(label);
  
  if (workspaceDir) await window.electronAPI.saveConfig(workspaceDir, appData.config);
  showSaveStatus();
  renderChart();
  
  setTimeout(() => { 
    selectedNodeIds.clear();
    selectedLabelId = id; 
    openDrawerForLabel(label); 
    renderChart(); 
  }, 100);
}

/**
 * EXPORT SVG & PNG
 */

/**
 * Serializes the active D3 SVG canvas tree structure to an XML text representation.
 * Momentarily resets scaling transformations to capture layout boundaries perfectly,
 * and appends necessary semantic namespaces.
 * @returns {string} XML serialized string.
 */
function getCanvasXML() {
  // Reset zoom temporarily to get clean export bounds
  const origTransform = currentTransform;
  svg.call(zoom.transform, d3.zoomIdentity);
  
  const svgNode = document.getElementById("org-canvas");
  const serializer = new XMLSerializer();
  let source = serializer.serializeToString(svgNode);

  // Add name spaces
  if(!source.match(/^<svg[^>]+xmlns="http\:\/\/www\.w3\.org\/2000\/svg"/)){
      source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if(!source.match(/^<svg[^>]+"http\:\/\/www\.w3\.org\/1999\/xlink"/)){
      source = source.replace(/^<svg/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  }

  // Restore zoom
  svg.call(zoom.transform, origTransform);

  return '<?xml version="1.0" standalone="no"?>\r\n' + source;
}

/**
 * Generates an high-resolution standalone SVG file from current canvas hierarchy
 * and triggers a client download request.
 * @returns {void}
 */
function exportToSVG() {
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(getCanvasXML());
  const link = document.createElement("a");
  link.href = url;
  link.download = "OrgChart.svg";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Generates a high-resolution PNG file by drawing serialized SVG paths
 * onto HTML5 canvas surfaces. Contextually adapts color-coding schemes to match theme models.
 * @returns {void}
 */
function exportToPNG() {
  const xml = getCanvasXML();
  const img = new Image();
  const svgBlob = new Blob([xml], {type: 'image/svg+xml;charset=utf-8'});
  const url = URL.createObjectURL(svgBlob);

  img.onload = function() {
    const canvas = document.createElement('canvas');
    // Set high resolution based on bounding box
    const bounds = g.node().getBBox();
    const pad = 100;
    canvas.width = bounds.width + pad * 2;
    canvas.height = bounds.height + pad * 2;
    const ctx = canvas.getContext('2d');
    
    // Draw background
    ctx.fillStyle = appData.config.cardTheme === 'compact' ? (document.body.classList.contains('light-mode') ? '#f9fafb' : '#111111') : (document.body.classList.contains('light-mode') ? '#f9fafb' : '#111111');
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // Shift image draw based on bounds to center it
    ctx.drawImage(img, -bounds.x + pad, -bounds.y + pad);
    URL.revokeObjectURL(url);
    
    const pngUrl = canvas.toDataURL('image/png');
    const link = document.createElement("a");
    link.download = "OrgChart.png";
    link.href = pngUrl;
    link.click();
  };
  img.src = url;
}

// Start app execution
document.addEventListener('DOMContentLoaded', init);