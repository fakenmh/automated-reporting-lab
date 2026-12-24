export const TIME_ZONE = 'America/Sao_Paulo';

function timestamp(value) {
  // Não aceite timestamp sem fuso: sua interpretação dependeria da máquina.
  if (typeof value !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function localDay(value) {
  const date = timestamp(value);
  if (!date) throw new Error('invalid_timestamp');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = type => parts.find(p => p.type === type).value;
  return get('year') + '-' + get('month') + '-' + get('day');
}

function shiftDay(day, offset) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

// Intervalo de datas civis [início inclusivo, fim exclusivo).
// Por padrão, o dia anterior completo em São Paulo.
export function reportWindow(now, days = 1) {
  if (!Number.isInteger(days) || days < 1 || days > 31) throw new Error('invalid_window');
  const end = localDay(now);
  return { start: shiftDay(end, -days), end };
}

const STAGES = new Set(['entrada', 'triagem', 'proposta', 'conclusao']);

export function buildReport(events, window) {
  const byRecord = new Map();
  for (const event of events) {
    const { id, updatedAt, status, stage } = event;
    if (typeof id !== 'string' || !id || !timestamp(updatedAt) ||
        !['open', 'completed', 'failed'].includes(status) || !STAGES.has(stage)) {
      throw new Error('invalid_source_record');
    }
    const day = localDay(updatedAt);
    if (day < window.start || day >= window.end) continue;
    const row = {
      id, day, updatedAt: timestamp(updatedAt).toISOString(),
      status, stage, stoppedStage: status === 'completed' ? null : stage,
    };
    // Uma linha por registro/dia. Escolhe a atualização mais recente.
    const key = day + ':' + id;
    const previous = byRecord.get(key);
    if (previous?.updatedAt === row.updatedAt && JSON.stringify(previous) !== JSON.stringify(row)) {
      throw new Error('conflicting_source_record');
    }
    if (!previous || row.updatedAt > previous.updatedAt) byRecord.set(key, row);
  }

  const rows = [...byRecord.values()].sort((a, b) =>
    a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
  const totals = { records: rows.length, open: 0, completed: 0, failed: 0 };
  const stoppedByStage = {};
  for (const row of rows) {
    totals[row.status]++;
    if (row.stoppedStage) stoppedByStage[row.stoppedStage] = (stoppedByStage[row.stoppedStage] || 0) + 1;
  }

  const text = [
    'Relatório ' + window.start + ' até ' + window.end + ' (fim exclusivo)',
    'Registros: ' + totals.records,
    'Em aberto: ' + totals.open,
    'Concluídos: ' + totals.completed,
    'Com falha: ' + totals.failed,
    'Pendências por etapa (aberto/falha): ' +
      (Object.entries(stoppedByStage).map(([stage, count]) => stage + '=' + count).join(', ') || 'nenhuma'),
  ].join('\n');
  const summary = { totals, stoppedByStage, text };
  return { rows, summary };
}

export async function runReport({ now, days = 1, source, sheet, notifier }) {
  const window = reportWindow(now, days);
  // O mock fornece todas as linhas. O filtro é aplicado pelo transformador.
  const events = await source.fetch(window);
  if (!Array.isArray(events)) throw new Error('invalid_source_response');
  const report = buildReport(events, window);
  const key = window.start + ':' + window.end;

  // Persistir primeiro; não anunciar um relatório cuja escrita falhou.
  await sheet.upsert(window, report.rows);

  // Uma notificação por janela fixa. A chave é idempotente no mock.
  // Uma reexecução atualiza a planilha, mas não envia um segundo resumo.
  const notification = await notifier.sendOnce(key, report.summary.text);
  return { window, ...report, notification };
}
