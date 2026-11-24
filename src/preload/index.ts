import { contextBridge, ipcRenderer } from 'electron';
import { type AppApi, IPC } from '../shared/ipc';

// Puente entre la interfaz y el proceso principal: solo expone lo que está en AppApi.
const api: AppApi = {
  getSystemStatus: () => ipcRenderer.invoke(IPC.systemStatus),
};

contextBridge.exposeInMainWorld('api', api);
