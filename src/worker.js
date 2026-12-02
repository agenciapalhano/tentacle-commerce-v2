// Worker duravel: processo separado do servidor HTTP. Estado vive no banco; reiniciar nunca perde tarefas.
// SIGTERM/SIGINT: para de pegar trabalho novo, espera o passo atual (ate a tolerancia) e sai com codigo 0.
// SIGKILL/queda: o lease da tarefa expira e outro worker a retoma (ver Engine.recover).
export async function runWorker({ engine, pollMs = 500, graceMs = 8000, log = () => {} }) {
  let stopping = false; let current = null;
  const stop = (sig) => { if (!stopping) { stopping = true; log(`recebido ${sig}: encerrando apos o passo atual`); } };
  process.once('SIGTERM', () => stop('SIGTERM')); process.once('SIGINT', () => stop('SIGINT'));
  log('worker iniciado');
  while (!stopping) {
    try {
      current = engine.runUntilIdle({ maxSteps: 25 });
      await current;
    } catch (e) { log(`erro no ciclo: ${e.code ?? e.name}`); }
    current = null;
    if (!stopping) await new Promise((r) => setTimeout(r, pollMs));
  }
  const t0 = Date.now();
  while (current && Date.now() - t0 < graceMs) await new Promise((r) => setTimeout(r, 50));
  log('worker encerrado');
  return 0;
}
