import test from 'node:test';
import assert from 'node:assert/strict';
import { localDay, reportWindow, runReport, buildReport } from '../src/report.js';
import { MockSource, MockSheet, MockNotifier } from '../src/mocks.js';

const event = (id, updatedAt, status = 'open', stage = 'entrada') =>
  ({ id, updatedAt, status, stage });
const now = '2026-09-11T12:00:00Z';
const context = (events = []) => ({
  now, source: new MockSource(events), sheet: new MockSheet(), notifier: new MockNotifier(),
});

test('janela anterior em São Paulo, inclusive/exclusive no limite UTC', async () => {
  const ctx = context([
    event('before', '2026-09-10T02:59:59Z'),
    event('start', '2026-09-10T03:00:00Z'),
    event('end-minus', '2026-09-11T02:59:59Z'),
    event('end', '2026-09-11T03:00:00Z'),
  ]);
  const result = await runReport(ctx);
  assert.deepEqual(result.window, { start: '2026-09-10', end: '2026-09-11' });
  assert.deepEqual(result.rows.map(row => row.id), ['end-minus', 'start']);
  assert.equal(localDay('2026-09-11T02:59:59Z'), '2026-09-10');
});

test('data de execução antes da meia-noite local considera dia correto', () => {
  assert.deepEqual(reportWindow('2026-01-01T02:00:00Z'), { start: '2025-12-30', end: '2025-12-31' });
  assert.deepEqual(reportWindow('2026-01-01T03:00:00Z', 2), { start: '2025-12-30', end: '2026-01-01' });
});

test('offset explícito e UTC representam a mesma data local', () => {
  assert.equal(localDay('2026-09-10T23:50:00-03:00'), localDay('2026-09-11T02:50:00Z'));
  assert.throws(() => localDay('2026-09-11T02:50:00'), /invalid_timestamp/);
});

test('status, etapa pendente e último evento por registro/dia', async () => {
  const ctx = context([
    event('a', '2026-09-10T10:00:00Z', 'open', 'triagem'),
    event('a', '2026-09-10T20:00:00Z', 'completed', 'conclusao'),
    event('b', '2026-09-10T19:00:00Z', 'failed', 'proposta'),
    event('c', '2026-09-10T19:00:00Z', 'open', 'triagem'),
  ]);
  const result = await runReport(ctx);
  assert.deepEqual(result.summary.totals, { records: 3, open: 1, completed: 1, failed: 1 });
  assert.equal(result.rows[0].stoppedStage, null);
  assert.deepEqual(result.summary.stoppedByStage, { proposta: 1, triagem: 1 });
});

test('ordem de chegada não muda o relatório', () => {
  const events = [
    event('z', '2026-09-10T05:00:00Z'), event('z', '2026-09-10T06:00:00Z', 'completed', 'conclusao'),
    event('a', '2026-09-10T05:00:00Z'),
  ];
  const window = reportWindow(now);
  assert.deepEqual(buildReport(events, window), buildReport([...events].reverse(), window));
});

test('reexecução atualiza linhas, remove obsoletas, preserva outras datas e não duplica resumo', async () => {
  const ctx = context([event('a', '2026-09-10T10:00:00Z'), event('b', '2026-09-10T11:00:00Z')]);
  ctx.sheet.rows.set('2026-09-09:old', { id: 'old', day: '2026-09-09' });
  const first = await runReport(ctx);
  ctx.source.events = [event('a', '2026-09-10T20:00:00Z', 'completed', 'conclusao')];
  const second = await runReport(ctx);
  assert.equal(first.notification, 'sent');
  assert.equal(second.notification, 'already_sent');
  assert.equal(ctx.sheet.rows.size, 2);
  assert.equal(ctx.sheet.rows.get('2026-09-10:a').status, 'completed');
  assert.equal(ctx.sheet.rows.has('2026-09-10:b'), false);
  assert.equal(ctx.sheet.rows.has('2026-09-09:old'), true);
  assert.equal(ctx.notifier.messages.size, 1);
});

test('falha de origem ou dados inválidos não publica planilha nem mensagem', async () => {
  const ctx = context();
  ctx.source.fail = true;
  await assert.rejects(runReport(ctx), /source_unavailable/);
  ctx.source.fail = false;
  ctx.source.events = [event('a', '2026-09-10T10:00:00Z', 'unknown')];
  await assert.rejects(runReport(ctx), /invalid_source_record/);
  assert.equal(ctx.sheet.rows.size, 0);
  assert.equal(ctx.notifier.messages.size, 0);
});

test('falha de planilha impede notificação; reexecução recupera', async () => {
  const ctx = context([event('a', '2026-09-10T10:00:00Z')]);
  ctx.sheet.fail = true;
  await assert.rejects(runReport(ctx), /sheet_unavailable/);
  assert.equal(ctx.notifier.messages.size, 0);
  ctx.sheet.fail = false;
  assert.equal((await runReport(ctx)).notification, 'sent');
  assert.equal(ctx.sheet.rows.size, 1);
});

test('notificação perdida depois do envio não gera segunda mensagem', async () => {
  const ctx = context([event('a', '2026-09-10T10:00:00Z')]);
  ctx.notifier.fail = 'after';
  await assert.rejects(runReport(ctx), /notification_response_lost/);
  assert.equal(ctx.sheet.rows.size, 1);
  assert.equal(ctx.notifier.messages.size, 1);
  assert.equal((await runReport(ctx)).notification, 'already_sent');
  assert.equal(ctx.notifier.messages.size, 1);
});

test('notificação falha antes do envio e pode ser tentada após upsert', async () => {
  const ctx = context();
  ctx.notifier.fail = 'before';
  await assert.rejects(runReport(ctx), /notification_unavailable/);
  assert.equal(ctx.notifier.messages.size, 0);
  ctx.notifier.fail = null;
  assert.equal((await runReport(ctx)).notification, 'sent');
  assert.equal(ctx.notifier.messages.size, 1);
});

test('janela vazia gera contagens zero e só um resumo', async () => {
  const ctx = context();
  const result = await runReport(ctx);
  assert.deepEqual(result.summary.totals, { records: 0, open: 0, completed: 0, failed: 0 });
  assert.equal((await runReport(ctx)).notification, 'already_sent');
});

test('duas linhas conflitantes no mesmo instante abortam a transformação', async () => {
  const ctx = context([
    event('a', '2026-09-10T10:00:00Z'),
    event('a', '2026-09-10T10:00:00Z', 'completed', 'conclusao'),
  ]);
  await assert.rejects(runReport(ctx), /conflicting_source_record/);
  assert.equal(ctx.notifier.messages.size, 0);
});
