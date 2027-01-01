// Seeing your screen, and using other apps for you. The system asks for its own permission on top of the boss's yes.
import { desktopCapturer, screen, shell, systemPreferences } from 'electron';
import { execFile } from 'node:child_process';

const mac = process.platform === 'darwin';
const win = process.platform === 'win32';
const PANES = { screen: 'Privacy_ScreenCapture', control: 'Privacy_Accessibility' };

export function allowed(what) {
  if (!mac) return true;
  return what === 'screen' ? systemPreferences.getMediaAccessStatus('screen') === 'granted' : systemPreferences.isTrustedAccessibilityClient(false);
}
export const openPane = (what) => mac && PANES[what] && shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${PANES[what]}`);
/** Says so when the system does not allow it yet. */
export const need = (what) => {
  if (!allowed(what)) throw new Error(`macOS does not let Krampus ${what === 'screen' ? 'see the screen' : 'use the mouse and keyboard'} yet. The boss can allow it under Settings, Tools.`);
};

let scale = 1; // from positions in the last picture to points on the screen
/** The whole screen, or one window whose title contains some words. */
export async function picture(title) {
  if (mac && systemPreferences.getMediaAccessStatus('screen') === 'not-determined') await desktopCapturer.getSources({ types: ['screen'] }).catch(() => {}); // makes macOS ask
  need('screen');
  const { size } = screen.getPrimaryDisplay();
  const fit = Math.min(1, 1512 / Math.max(size.width, size.height));
  const thumbnailSize = { width: Math.round(size.width * fit), height: Math.round(size.height * fit) };
  const sources = await desktopCapturer.getSources({ types: [title ? 'window' : 'screen'], thumbnailSize });
  const source = title ? sources.find((s) => s.name.toLowerCase().includes(title.toLowerCase())) : sources.find((s) => s.display_id === String(screen.getPrimaryDisplay().id)) ?? sources[0];
  if (!source) throw new Error(title ? `No window like that is open. Open windows: ${sources.map((s) => s.name).filter(Boolean).slice(0, 40).join('; ')}` : 'The screen could not be captured.');
  if (source.thumbnail.isEmpty()) throw new Error('The picture came back empty. The boss may need to allow screen recording for Krampus.');
  const { width, height } = source.thumbnail.getSize();
  if (!title) scale = size.width / width;
  return {
    text: title ? `The window “${source.name}”.` : `The whole screen, ${width} by ${height}. Give click positions in this picture.`,
    images: [{ media: 'image/jpeg', data: source.thumbnail.toJPEG(80).toString('base64') }],
  };
}

const exec = (file, args, env) => new Promise((done, fail) => {
  execFile(file, args, { timeout: 20_000, windowsHide: true, env: { ...process.env, ...env } }, (err, _out, said) => (err ? fail(new Error(err.code === 'ENOENT' ? `${file} is needed for this and is not on this computer.` : said.trim().split('\n').at(-1) || err.message)) : done()));
});
// Values travel as arguments or environment variables, never pasted into a script.
const jxa = (script, ...args) => exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...args]);
const powershell = (script, env) => exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], env);

export function openApp(name) {
  if (/^[-.]|[/\\]|\.(exe|bat|cmd|sh|ps1|command)$/i.test(name)) throw new Error('Give the name of an app, not a file or path.');
  return mac ? exec('/usr/bin/open', ['-a', name]) : win ? powershell('Start-Process $env:KRAMPUS_APP', { KRAMPUS_APP: name }) : exec('gtk-launch', [name]);
}

/** Opens a page or file for the boss in the app they normally use, or points to it in its folder. */
export async function show(target, { inFolder = false } = {}) {
  if (/^https?:/.test(target)) return shell.openExternal(target);
  if (inFolder) return shell.showItemInFolder(target);
  const wrong = await shell.openPath(target);
  if (wrong) throw new Error(wrong);
}

export function click(x, y, twice) {
  need('control');
  const at = [Math.round(x * scale), Math.round(y * scale)];
  if (mac) {
    return jxa(`ObjC.import('CoreGraphics');
      function run([x, y, n]) {
        const p = $.CGPointMake(Number(x), Number(y));
        const send = (type, count) => { const e = $.CGEventCreateMouseEvent(null, type, p, 0); $.CGEventSetIntegerValueField(e, 1, count); $.CGEventPost(0, e); delay(0.05); };
        send(5, 0);
        for (let i = 1; i <= Number(n); i++) { send(1, i); send(2, i); }
      }`, ...at.map(String), twice ? '2' : '1');
  }
  if (win) {
    const [px, py] = at.map((v) => String(Math.round(v * screen.getPrimaryDisplay().scaleFactor)));
    return powershell(`Add-Type -Namespace W -Name M -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, int e);'
      [void][W.M]::SetProcessDPIAware(); [void][W.M]::SetCursorPos([int]$env:PX, [int]$env:PY)
      1..[int]$env:TIMES | ForEach-Object { [W.M]::mouse_event(2, 0, 0, 0, 0); [W.M]::mouse_event(4, 0, 0, 0, 0) }`, { PX: px, PY: py, TIMES: twice ? '2' : '1' });
  }
  return exec('xdotool', ['mousemove', String(at[0]), String(at[1]), 'click', ...(twice ? ['--repeat', '2'] : []), '1']);
}

export function type(text) {
  need('control');
  if (mac) return jxa(`function run([t]) { Application('System Events').keystroke(t); }`, text);
  if (win) return powershell('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait($env:TEXT)', { TEXT: text.replace(/[+^%~(){}[\]]/g, '{$&}').replace(/\n/g, '{ENTER}') });
  return exec('xdotool', ['type', '--', text]);
}

//             macOS code, Windows SendKeys, xdotool
const KEYS = {
  enter: [36, '{ENTER}', 'Return'], tab: [48, '{TAB}', 'Tab'], escape: [53, '{ESC}', 'Escape'], delete: [51, '{BACKSPACE}', 'BackSpace'], space: [49, ' ', 'space'],
  left: [123, '{LEFT}', 'Left'], right: [124, '{RIGHT}', 'Right'], down: [125, '{DOWN}', 'Down'], up: [126, '{UP}', 'Up'], pageup: [116, '{PGUP}', 'Prior'], pagedown: [121, '{PGDN}', 'Next'], home: [115, '{HOME}', 'Home'], end: [119, '{END}', 'End'],
};
const HELD = { cmd: ['command down', '^', 'super'], ctrl: ['control down', '^', 'ctrl'], alt: ['option down', '%', 'alt'], shift: ['shift down', '+', 'shift'] };
/** "cmd+s", "enter", "ctrl+shift+t" */
export function press(combo) {
  need('control');
  const parts = combo.toLowerCase().split('+').map((s) => s.trim());
  const key = parts.pop();
  const held = parts.map((p) => HELD[p]);
  if (held.includes(undefined) || !(KEYS[key] || /^[a-z0-9]$/.test(key))) throw new Error(`Use a letter, a digit or one of ${Object.keys(KEYS).join(', ')}, with ${Object.keys(HELD).join(', ')} in front, such as cmd+s.`);
  if (mac) return jxa(`function run([key, code, held]) { const s = Application('System Events'); const using = JSON.parse(held); if (code) s.keyCode(Number(code), { using }); else s.keystroke(key, { using }); }`, key, String(KEYS[key]?.[0] ?? ''), JSON.stringify(held.map((h) => h[0])));
  if (win) return powershell('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait($env:KEYS)', { KEYS: held.map((h) => h[1]).join('') + (KEYS[key]?.[1] ?? key) });
  return exec('xdotool', ['key', [...held.map((h) => h[2]), KEYS[key]?.[2] ?? key].join('+')]);
}
