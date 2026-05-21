/**
 * @file main.js
 * @description Electron Main Process.
 * Handles the application lifecycle, safe file-system transactions (using temp-write-and-rename paradigms),
 * native dialogue integrations, application menus, and secure inter-process communication (IPC).
 */

const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs').promises;

/**
 * Path to the local JSON configuration file storing global user preferences.
 * Located in the OS-specific application data directory.
 * @type {string}
 */
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');

/**
 * Retrieves the persistent global user preferences.
 * Falls back to an empty structure if the file does not yet exist.
 * @returns {Promise<{lastWorkspace: string|null}>}
 */
async function handleGetSettings() {
  try {
    const data = await fs.readFile(SETTINGS_FILE, 'utf8');
    return JSON.parse(data);
  } catch {
    return { lastWorkspace: null };
  }
}

/**
 * Persists updated global user preferences to disk.
 * @param {Electron.IpcMainInvokeEvent} event - The source IPC event.
 * @param {Object} settings - Preferences object.
 * @returns {Promise<boolean>} Resolves to true upon successful write.
 */
async function handleSaveSettings(event, settings) {
  await fs.writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
  return true;
}

/**
 * Reference to the active browser window instance.
 * @type {Electron.BrowserWindow|null}
 */
let mainWindow;

/**
 * Ensures that a target directory path exists. Creates it recursively if missing.
 * @param {string} dirPath - Absolute path to verify.
 * @returns {Promise<void>}
 */
async function ensureDir(dirPath) {
  try {
    await fs.access(dirPath);
  } catch {
    await fs.mkdir(dirPath, { recursive: true });
  }
}

/**
 * Displays a native Electron directory selection dialog.
 * @returns {Promise<string|null>} The chosen directory's path, or null if cancelled.
 */
async function handleSelectDirectory() {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  if (canceled) {
    return null;
  } else {
    return filePaths[0];
  }
}

/**
 * Scans, verifies, and reads flat-file database collections inside a workspace.
 * Automatically bootstraps required subdirectories (e.g. `/people`) if not present.
 * Uses selective try/catch blocks to fail-gracefully on missing optional files (config, departments).
 * @param {Electron.IpcMainInvokeEvent} event
 * @param {string} rootDir - Absolute path to the user's workspace directory.
 * @returns {Promise<{config: Object, departments: Array<Object>, people: Array<Object>}|null>}
 */
async function handleLoadData(event, rootDir) {
  if (!rootDir) return null;
  
  await ensureDir(rootDir);
  const peopleDir = path.join(rootDir, 'people');
  await ensureDir(peopleDir);

  // Load config.json
  const configPath = path.join(rootDir, 'config.json');
  let config = { customFields: [] };
  try {
    const configData = await fs.readFile(configPath, 'utf8');
    config = JSON.parse(configData);
  } catch (e) { /* Default back to empty config */ }

  // Load departments.json
  const deptsPath = path.join(rootDir, 'departments.json');
  let departments = [];
  try {
    const deptsData = await fs.readFile(deptsPath, 'utf8');
    departments = JSON.parse(deptsData);
  } catch (e) { /* Default back to empty array */ }

  // Scrape all individual personnel JSON files under /people/
  const people = [];
  try {
    const files = await fs.readdir(peopleDir);
    for (const file of files) {
      if (file.endsWith('.json')) {
        const filePath = path.join(peopleDir, file);
        const fileData = await fs.readFile(filePath, 'utf8');
        people.push(JSON.parse(fileData));
      }
    }
  } catch (e) { /* Fail-safe for missing people structures */ }

  return { config, departments, people };
}

/**
 * Saves personnel record JSON.
 * Highly robust filesystem operation utilizing a temporary-file write followed by an atomic rename.
 * This guarantees that files do not become corrupted or half-written in the event of an unexpected crash.
 * @param {Electron.IpcMainInvokeEvent} event
 * @param {string} rootDir - Workspace directory path.
 * @param {Object} person - Personnel data structure.
 * @returns {Promise<boolean>}
 */
async function handleSavePerson(event, rootDir, person) {
  const peopleDir = path.join(rootDir, 'people');
  await ensureDir(peopleDir);
  const filePath = path.join(peopleDir, `${person.id}.json`);
  const tempPath = filePath + '.tmp';
  
  await fs.writeFile(tempPath, JSON.stringify(person, null, 2), 'utf8');
  await fs.rename(tempPath, filePath); 
  return true;
}

/**
 * Deletes a personnel JSON record from disk.
 * @param {Electron.IpcMainInvokeEvent} event
 * @param {string} rootDir - Workspace directory path.
 * @param {string} personId - The ID/filename of the target record.
 * @returns {Promise<boolean>} True if successfully unlinked.
 */
async function handleRemovePerson(event, rootDir, personId) {
  const peopleDir = path.join(rootDir, 'people');
  const filePath = path.join(peopleDir, `${personId}.json`);
  
  // 1. Delete the JSON record
  try {
    await fs.unlink(filePath);
  } catch (e) {
    console.error("Failed to delete person file", e);
  }

  // 2. Scan and delete any associated photo files (e.g. John_Doe_photo.jpg, John_Doe_photo.png)
  try {
    const files = await fs.readdir(peopleDir);
    for (const file of files) {
      if (file.startsWith(personId + '_photo')) {
        const photoPath = path.join(peopleDir, file);
        await fs.unlink(photoPath);
        console.log(`Deleted associated photo file: ${file}`);
      }
    }
  } catch (e) {
    console.error("Failed to check or delete associated photos:", e);
  }

  return true;
}

/**
 * Saves the compiled array of department definitions.
 * Utilizes safe write-and-rename strategy.
 * @param {Electron.IpcMainInvokeEvent} event
 * @param {string} rootDir - Workspace directory path.
 * @param {Array<Object>} departments - Collection of department records.
 * @returns {Promise<boolean>}
 */
async function handleSaveDepartment(event, rootDir, departments) {
  const filePath = path.join(rootDir, 'departments.json');
  const tempPath = filePath + '.tmp';
  
  await fs.writeFile(tempPath, JSON.stringify(departments, null, 2), 'utf8');
  await fs.rename(tempPath, filePath);
  return true;
}

/**
 * Saves global configuration, spacing structures, and active canvas label coordinates.
 * Utilizes safe write-and-rename strategy.
 * @param {Electron.IpcMainInvokeEvent} event
 * @param {string} rootDir - Workspace directory path.
 * @param {Object} config - Config schema payload.
 * @returns {Promise<boolean>}
 */
async function handleSaveConfig(event, rootDir, config) {
  const filePath = path.join(rootDir, 'config.json');
  const tempPath = filePath + '.tmp';
  
  await fs.writeFile(tempPath, JSON.stringify(config, null, 2), 'utf8');
  await fs.rename(tempPath, filePath);
  return true;
}

/**
 * Prompts user to select an image from local storage and copies it into the workspace database.
 * Formulates a unique filename bound to the person ID and returns a cache-busted file URL.
 * @param {Electron.IpcMainInvokeEvent} event
 * @param {string} rootDir - Workspace directory path.
 * @param {string} personId - ID of target employee.
 * @returns {Promise<string|null>} Cache-busted absolute file:// URL, or null if cancelled.
 */
async function handleSelectAndCopyImage(event, rootDir, personId) {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['jpg', 'png', 'jpeg', 'webp'] }]
  });
  
  if (canceled || filePaths.length === 0) return null;
  
  const sourcePath = filePaths[0];
  const ext = path.extname(sourcePath);
  const destName = `${personId}_photo${ext}`;
  const peopleDir = path.join(rootDir, 'people');
  await ensureDir(peopleDir);
  const destPath = path.join(peopleDir, destName);
  
  await fs.copyFile(sourcePath, destPath);
  
  // Format character-safe file URLs for D3 image ingestion (converting windows backslashes)
  return `file:///${destPath.replace(/\\/g, '/')}?t=${Date.now()}`;
}

/**
 * Renames JSON data files and associated photos when a person's primary ID changes.
 * This is crucial to avoid orphan files and broken link references during record edits.
 * @param {Electron.IpcMainInvokeEvent} event
 * @param {string} rootDir - Workspace directory path.
 * @param {string} oldId - The former record identifier.
 * @param {string} newId - The new name-derived identifier.
 * @returns {Promise<boolean>}
 */
async function handleRenamePersonFiles(event, rootDir, oldId, newId) {
  const peopleDir = path.join(rootDir, 'people');
  const oldJson = path.join(peopleDir, `${oldId}.json`);
  const newJson = path.join(peopleDir, `${newId}.json`);
  
  try { await fs.rename(oldJson, newJson); } catch (e) { console.error("Rename JSON failed:", e); }
  
  // Scan directory to dynamically locate and rename associated photos with different extensions (e.g. .jpg, .png)
  try {
    const files = await fs.readdir(peopleDir);
    for (const file of files) {
      if (file.startsWith(oldId + '_photo')) {
         const ext = path.extname(file);
         const oldPhoto = path.join(peopleDir, file);
         const newPhoto = path.join(peopleDir, `${newId}_photo${ext}`);
         await fs.rename(oldPhoto, newPhoto);
      }
    }
  } catch(e) { console.error("Rename associated photo assets failed:", e); }
  
  return true;
}

/**
 * Prompts user to select a target path and prints the current main viewport to a PDF document.
 * @returns {Promise<boolean>} Resolves to true upon successful PDF export.
 */
async function exportPDF() {
  if (!mainWindow) return false;
  const { filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export to PDF',
    defaultPath: 'OrgChart.pdf',
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (filePath) {
    try {
      const pdf = await mainWindow.webContents.printToPDF({ printBackground: true, landscape: true });
      await fs.writeFile(filePath, pdf);
      return true;
    } catch (e) {
      console.error("Failed to write PDF file:", e);
      return false;
    }
  }
  return false;
}

/**
 * Configures application viewport variables and renders the main Electron window.
 * Installs system menus with native print, PDF print stream, and image-export action handlers.
 * @returns {void}
 */
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false // CRITICAL: Disabled to display local file:// images correctly in Chromium context
    }
  });

  // Build standard desktop menu layout
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Open Workspace', click: () => mainWindow.webContents.send('menu:action', 'open-workspace') },
        { type: 'separator' },
        { label: 'Print Chart', click: () => mainWindow.webContents.print() },
        { label: 'Export as PDF', click: () => exportPDF() },
        { label: 'Export as High-Res PNG', click: () => mainWindow.webContents.send('menu:action', 'export-png') },
        { label: 'Export as SVG', click: () => mainWindow.webContents.send('menu:action', 'export-svg') },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' }
      ]
    }
  ];
  
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);

  mainWindow.loadFile('index.html');
}

// Lifecycle Events & IPC channel setup
app.whenReady().then(() => {
  ipcMain.handle('settings:get', handleGetSettings);
  ipcMain.handle('settings:save', handleSaveSettings);
  ipcMain.handle('dialog:selectDirectory', handleSelectDirectory);
  ipcMain.handle('data:load', handleLoadData);
  ipcMain.handle('data:savePerson', handleSavePerson);
  ipcMain.handle('data:removePerson', handleRemovePerson);
  ipcMain.handle('data:saveDepartment', handleSaveDepartment);
  ipcMain.handle('data:saveConfig', handleSaveConfig);
  ipcMain.handle('data:selectAndCopyImage', handleSelectAndCopyImage);
  ipcMain.handle('data:renamePersonFiles', handleRenamePersonFiles);
  ipcMain.handle('export:pdf', exportPDF);

  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});