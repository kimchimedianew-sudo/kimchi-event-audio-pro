import { isMac } from './api';

const CODE_NAMES: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Escape', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Period: 'Period', Comma: 'Comma',
  Slash: 'Slash', Minus: 'Minus', Equal: 'Equal', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Pause: 'Pause',
  Insert: 'Insert', BracketLeft: 'BracketLeft', BracketRight: 'BracketRight', Semicolon: 'Semicolon', Quote: 'Quote', Backquote: 'Backquote',
};

/** Layout-independent key combo string, e.g. "Mod+Shift+F", "F5", "Space", "Numpad1". */
export function comboFromEvent(e: KeyboardEvent): string | null {
  const c = e.code;
  let key: string | null = null;
  if (/^F\d{1,2}$/.test(c)) key = c;
  else if (/^Key[A-Z]$/.test(c)) key = c.slice(3);
  else if (/^Digit\d$/.test(c)) key = c.slice(5);
  else if (/^Numpad\d$/.test(c)) key = c;
  else if (CODE_NAMES[c]) key = CODE_NAMES[c];
  if (!key) return null;
  const mod = isMac() ? e.metaKey : e.ctrlKey;
  const parts: string[] = [];
  if (mod) parts.push('Mod');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  parts.push(key);
  return parts.join('+');
}

export function displayCombo(c: string) {
  if (!c) return '';
  const mac = isMac();
  return c
    .replace('Mod', mac ? '⌘' : 'Ctrl')
    .replace('Shift', mac ? '⇧' : 'Shift')
    .replace('Alt', mac ? '⌥' : 'Alt')
    .replace('ArrowRight', '→').replace('ArrowLeft', '←').replace('ArrowUp', '↑').replace('ArrowDown', '↓')
    .replace('Period', '.').replace('Escape', 'Esc');
}

export function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['checkbox', 'radio', 'range', 'button', 'color'].includes(type);
  }
  return false;
}
