import { contextBridge, ipcRenderer } from 'electron';
import { type AppApi, IPC } from '../shared/ipc';

// Puente entre la interfaz y el proceso principal: solo expone lo que está en AppApi.
const api: AppApi = {
  getSystemStatus: () => ipcRenderer.invoke(IPC.systemStatus),
  createContact: (input) => ipcRenderer.invoke(IPC.contactsCreate, input),
  updateContact: (input) => ipcRenderer.invoke(IPC.contactsUpdate, input),
  getContact: (input) => ipcRenderer.invoke(IPC.contactsGet, input),
  listContacts: () => ipcRenderer.invoke(IPC.contactsList),
  changeContactStage: (input) => ipcRenderer.invoke(IPC.contactsChangeStage, input),
  setNextFollowUp: (input) => ipcRenderer.invoke(IPC.followUpsSetNext, input),
  completeFollowUp: (input) => ipcRenderer.invoke(IPC.followUpsComplete, input),
  listFollowUpsForContact: (input) => ipcRenderer.invoke(IPC.followUpsListForContact, input),
  listPendingFollowUps: () => ipcRenderer.invoke(IPC.followUpsListPending),
};

contextBridge.exposeInMainWorld('api', api);
