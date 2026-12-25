'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bfaDesktop', {
  isDesktop: true,
  writeLiveExcel: (base64, fileName) =>
    ipcRenderer.invoke('bfa:write-live-excel', { base64, fileName }),
  openExcelFolder: () => ipcRenderer.invoke('bfa:open-excel-folder'),
  getPlatformInfo: () => ipcRenderer.invoke('bfa:platform-info'),
  getLanInfo: () => ipcRenderer.invoke('bfa:lan-info'),
  openHotspotSettings: () => ipcRenderer.invoke('bfa:open-hotspot-settings'),
  allowFirewallPort: () => ipcRenderer.invoke('bfa:allow-firewall-port'),
  chooseVaultFolder: () => ipcRenderer.invoke('bfa:choose-vault-folder'),
  getVaultFolder: () => ipcRenderer.invoke('bfa:get-vault-folder'),
  writeEncryptedVault: (opts) => ipcRenderer.invoke('bfa:write-encrypted-vault', opts),
  openFolderPath: (targetPath) => ipcRenderer.invoke('bfa:open-folder-path', { targetPath }),
  restartApp: () => ipcRenderer.invoke('bfa:restart-app'),
  minimizeWindow: () => ipcRenderer.invoke('bfa:window-minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('bfa:window-toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('bfa:window-close'),
  isWindowMaximized: () => ipcRenderer.invoke('bfa:window-is-maximized'),
});
