/**
 * Message catalogue lookup (00 §13: every UI string goes through a catalogue; keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>`). `en` is the only locale.
 * The ICU formatting library is not chosen yet; these strings need no arguments.
 */
import en from '../../messages/en/shell.json';

export type MessageKey = keyof typeof en;

export function t(key: MessageKey): string {
  return en[key];
}
