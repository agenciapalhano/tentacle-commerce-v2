import fs from 'node:fs';
const D = JSON.parse(fs.readFileSync('docs/conformidade/conformidade.json', 'utf8')); const O = process.argv[2];
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const csv = (h, rows) => '﻿' + [h, ...rows].map((r) => r.map(q).join(',')).join('\n');
fs.writeFileSync(`${O}/TDC-NAV-01-confronto-navegacao-especificado.csv`, csv(['Capacidade','Sistema/capacidade','Família','Entrada especificada','Tela de origem','Caminho especificado (Caderno 18)','Caminho atualmente implementado','Destino correto','Tela de destino','Funcionalidade esperada','Funcionalidade existente','Contexto a preservar','Comportamento de retorno','Divergência','Correção necessária','Base documental'], D.nav.map((r) => [r.cap, r.sistema, r.familia, r.entrada, r.origem, r.caminhoEsp, r.caminhoImpl, r.destinoCorreto, r.telaDestino, r.funcEsperada, r.funcExistente, r.contexto, r.retorno, r.divergencia, r.correcao, r.base])));
fs.writeFileSync(`${O}/TDC-NAV-02-elementos-atuais-da-interface.csv`, csv(['Tipo','Grupo','Menu','Visão','Capacidade','Existe no Caderno 18','Rótulo do controle','Chamadas de API','Destino de navegação','Desabilitado'], D.atual.map((r) => [r.tipo, r.grupo, r.menu, r.visao, r.cap, r.noCaderno18, r.rotulo || '', r.apis, r.gos, r.desabilitado || ''])));
console.log(D.nav.length, D.atual.length);
