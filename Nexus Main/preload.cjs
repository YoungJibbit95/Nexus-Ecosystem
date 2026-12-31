const { contextBridge, ipcRenderer } = require('electron');
// Keep the isolated renderer on the broker's finite public error vocabulary.
const cloudErrors = new Set([
    'invalid','unauthorized','forbidden','missing','conflict','expired','full','rate_limited','unavailable',
    'workspace-busy','offline','cancelled','storage','storage-read','keychain','session-damaged','disabled',
    'pending-device','pending-email','pending-role','connection-denied',
]);
contextBridge.exposeInMainWorld('api', {
    ...(process.argv.includes('--nexus-plan-chat') ? {
        planChat: (op, input, receive) => {
            const onChunk = (_event, key, delta) => { if (key === input.key) receive(delta); };
            const stream = op === 'send' && typeof receive === 'function' && typeof input?.key === 'string';
            if (stream) ipcRenderer.on('plan:delta', onChunk);
            return ipcRenderer.invoke('plan:chat', op, input).finally(() => {
                if (stream) ipcRenderer.removeListener('plan:delta', onChunk);
            });
        },
    } : {}),
    ...(process.argv.includes('--nexus-main-hub') ? {
        integratedCloud: true,
    } : {}),
    ...(process.argv.includes('--nexus-cloud-lab') ? {
        cloudAcceptance: Object.fromEntries([
            'authenticate','workspaces','createWorkspace','open','pair','pull','push','disconnect','close','signOut'
        ].map(op => [op, input => ipcRenderer.invoke('cloud:acceptance',op,input)]))
    } : {}),
    ...(process.argv.includes('--nexus-cloud-beta') ? {
        cloudBeta: Object.fromEntries([
            'profile','current','login','authenticate','refresh','workspaces','createWorkspace',
            'open','pair','pull','push','disconnect','close','signOut','devices','connections',
            'createConnection','revokeDevice','revokeConnection'
        ].map(op => [op, async input => {
            const result = await ipcRenderer.invoke('cloud:beta', op, input);
            if (result.error) {
                const code = cloudErrors.has(result.error) ? result.error : 'unavailable';
                const n = result.retryAfterSeconds;
                if (code === 'rate_limited' && Number.isInteger(n) && n >= 1 && n <= 60)
                    throw Object.assign(Error(code), { code, retryAfterSeconds: n });
                throw Object.assign(Error(code), { code });
            }
            return result.value;
        }]))
    } : {}),
    agent: {
        status: () => ipcRenderer.invoke('agent:status'),
        start: home => ipcRenderer.invoke('agent:start', home),
        stop: () => ipcRenderer.invoke('agent:stop'),
        reply: (id, result) => ipcRenderer.invoke('agent:reply', id, result),
        subscribe: callback => {
            const listener = (_event, data) => callback(data);
            ipcRenderer.on('agent:request', listener);
            return () => ipcRenderer.removeListener('agent:request', listener);
        },
    },
    window: {
        minimize: () => ipcRenderer.invoke('window:minimize'),
        maximize: () => ipcRenderer.invoke('window:maximize'),
        close: () => ipcRenderer.invoke('window:close'),
    },
    fs: {
        organizeDocuments: (target, previous, revision) => ipcRenderer.invoke('fs:organizeDocuments', target, previous, revision),
        pickDirectory: (suggestedPath) => ipcRenderer.invoke('fs:pickDirectory', suggestedPath),
        activateWorkspace: (p) => ipcRenderer.invoke('fs:activateWorkspace', p),
        releaseWorkspace: () => ipcRenderer.invoke('fs:releaseWorkspace'),
        read: (p) => ipcRenderer.invoke('fs:read', p),
        readDir: (p, recursive = true, offset = 0) => ipcRenderer.invoke('fs:readDir', p, recursive, offset),
        write: (p, c, exclusive = false) => ipcRenderer.invoke('fs:write', p, c, exclusive),
        writeWorkspaceFile: (p, c, revision) => ipcRenderer.invoke('fs:writeWorkspaceFile', p, c, revision),
    },
    notify: (title, body) => ipcRenderer.invoke('notify', title, body),
});
