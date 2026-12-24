// Simuladores em memória, sem chamadas externas.
export class MockSource {
  constructor(events = []) { this.events = events; }
  fail = false;
  async fetch() {
    if (this.fail) throw new Error('source_unavailable');
    return structuredClone(this.events);
  }
}

export class MockSheet {
  rows = new Map();
  fail = false;
  async upsert(window, rows) {
    if (this.fail) throw new Error('sheet_unavailable');
    // Substituição atômica da janela no mock; remove dados antigos da mesma
    // janela que foram retirados da origem. Fora dela, preserva as linhas.
    const next = new Map(this.rows);
    for (const [key, row] of next) {
      if (row.day >= window.start && row.day < window.end) next.delete(key);
    }
    for (const row of rows) next.set(row.day + ':' + row.id, structuredClone(row));
    this.rows = next;
  }
}

export class MockNotifier {
  messages = new Map();
  fail = null;
  async sendOnce(key, text) {
    if (this.messages.has(key)) return 'already_sent';
    if (this.fail === 'before') throw new Error('notification_unavailable');
    this.messages.set(key, text);
    if (this.fail === 'after') throw new Error('notification_response_lost');
    return 'sent';
  }
}
