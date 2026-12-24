import { readFile } from 'node:fs/promises';
import { runReport } from './report.js';
import { MockSource, MockSheet, MockNotifier } from './mocks.js';

const events = JSON.parse(await readFile(new URL('../examples/events.json', import.meta.url), 'utf8'));
const context = {
  now: '2026-09-11T13:00:00Z',
  source: new MockSource(events),
  sheet: new MockSheet(),
  notifier: new MockNotifier(),
};
const first = await runReport(context);
const replay = await runReport(context);
console.log(first.summary.text);
console.log('Linhas na planilha simulada:', context.sheet.rows.size);
console.log('Primeira execução:', first.notification);
console.log('Reexecução:', replay.notification);
console.log('Notificações simuladas:', context.notifier.messages.size);
