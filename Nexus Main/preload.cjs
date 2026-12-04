const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
    window: {
        minimize: () => ipcRenderer.invoke('window:minimize'),
        maximize: () => ipcRenderer.invoke('window:maximize'),
        close: () => ipcRenderer.invoke('window:close'),
    },
    fs: {
        pickDirectory: (suggestedPath) => ipcRenderer.invoke('fs:pickDirectory', suggestedPath),
        activateWorkspace: (p) => ipcRenderer.invoke('fs:activateWorkspace', p),
        releaseWorkspace: () => ipcRenderer.invoke('fs:releaseWorkspace'),
        read: (p) => ipcRenderer.invoke('fs:read', p),
        readDir: (p, recursive = true) => ipcRenderer.invoke('fs:readDir', p, recursive),
        write: (p, c, exclusive = false) => ipcRenderer.invoke('fs:write', p, c, exclusive),
        writeWorkspaceFile: (p, c, revision) => ipcRenderer.invoke('fs:writeWorkspaceFile', p, c, revision),
    },
    notify: (title, body) => ipcRenderer.invoke('notify', title, body),
});
