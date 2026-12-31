const { contextBridge, ipcRenderer } = require('electron');

const calls = [
  'load', 'save', 'connect', 'disconnect', 'signIn', 'cancelSignIn', 'models', 'configure', 'usage', 'job', 'stop', 'answer',
  'setRules', 'shareFolder', 'changeFolder', 'allow', 'showBrowser', 'addService', 'openService', 'changeService', 'dropService', 'loginService',
  'findSkills', 'pickSkills', 'addSkill', 'writeSkill', 'changeSkill', 'dropSkill', 'readSkill',
  'learn', 'changeDoc', 'forget', 'readDoc', 'reveal', 'microphone',
];
contextBridge.exposeInMainWorld('desk', {
  platform: process.platform,
  ...Object.fromEntries(calls.map((name) => [name, (data) => ipcRenderer.invoke(name, data)])),
  onEvent: (fn) => ipcRenderer.on('event', (_e, event) => fn(event)),
});
