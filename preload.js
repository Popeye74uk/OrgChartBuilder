/**
 * @file preload.js
 * @description Electron Preload Script.
 * Defines a secure, isolated IPC context bridge exposing node/Electron capabilities to the frontend.
 * By using contextIsolation and disabling nodeIntegration in the main window, we protect the application
 * from cross-site scripting vulnerabilities while maintaining granular file system and window control access.
 */

const { contextBridge, ipcRenderer } = require('electron');

// Expose secure API channels to the frontend window execution context
contextBridge.exposeInMainWorld('electronAPI', {
  /**
   * Retrieves persistent user preferences (such as last-opened workspace).
   * @returns {Promise<{lastWorkspace: string|null}>}
   */
  getSettings: () => ipcRenderer.invoke('settings:get'),

  /**
   * Persists user settings/preferences.
   * @param {Object} settings
   * @returns {Promise<boolean>}
   */
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),

  /**
   * Prompts the user with a native folder picker dialog to select their workspace.
   * @returns {Promise<string|null>} Selected absolute folder path, or null if canceled.
   */
  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),

  /**
   * Scans and loads configuration, departments, and personnel files from the workspace folder.
   * @param {string} rootDir - Absolute path of the selected workspace.
   * @returns {Promise<{config: Object, departments: Array, people: Array}|null>} Flat-file records.
   */
  loadData: (rootDir) => ipcRenderer.invoke('data:load', rootDir),

  /**
   * Saves or updates an individual person's JSON file in the workspace.
   * @param {string} rootDir - Absolute path of the workspace.
   * @param {Object} person - Personnel data record.
   * @returns {Promise<boolean>}
   */
  savePerson: (rootDir, person) => ipcRenderer.invoke('data:savePerson', rootDir, person),

  /**
   * Deletes an individual person's JSON file and associated local image.
   * @param {string} rootDir - Absolute path of the workspace.
   * @param {string} personId - The ID of the person to remove.
   * @returns {Promise<boolean>}
   */
  removePerson: (rootDir, personId) => ipcRenderer.invoke('data:removePerson', rootDir, personId),

  /**
   * Saves the collection of department objects inside departments.json.
   * @param {string} rootDir - Absolute path of the workspace.
   * @param {Array<Object>} departments - List of departments.
   * @returns {Promise<boolean>}
   */
  saveDepartment: (rootDir, departments) => ipcRenderer.invoke('data:saveDepartment', rootDir, departments),

  /**
   * Saves general chart preferences, labels, and spacing variables inside config.json.
   * @param {string} rootDir - Absolute path of the workspace.
   * @param {Object} config - Config payload.
   * @returns {Promise<boolean>}
   */
  saveConfig: (rootDir, config) => ipcRenderer.invoke('data:saveConfig', rootDir, config),

  /**
   * Displays an image file-picker, copies the chosen image into the local workspace, and returns its file URI.
   * @param {string} rootDir - Absolute path of the workspace.
   * @param {string} personId - ID of the target person to tie the image to.
   * @returns {Promise<string|null>} Cache-busted absolute file:// URI or null.
   */
  selectAndCopyImage: (rootDir, personId) => ipcRenderer.invoke('data:selectAndCopyImage', rootDir, personId),

  /**
   * Safely renames the primary person JSON file and related photos when their identifier changes.
   * @param {string} rootDir - Absolute path of the workspace.
   * @param {string} oldId - The former record identifier.
   * @param {string} newId - The newly generated name-based identifier.
   * @returns {Promise<boolean>}
   */
  renamePersonFiles: (rootDir, oldId, newId) => ipcRenderer.invoke('data:renamePersonFiles', rootDir, oldId, newId),

  /**
   * Prompts to save the current chart as a PDF.
   * @returns {Promise<boolean>}
   */
  exportPDF: () => ipcRenderer.invoke('export:pdf'),

  /**
   * Attaches a callback receiver to standard system menu events (e.g. workspace opening, exports).
   * @param {function(string): void} callback - The receiver function in the renderer.
   */
  onMenuAction: (callback) => ipcRenderer.on('menu:action', (_event, value) => callback(value))
});