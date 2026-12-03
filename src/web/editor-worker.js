// Worker unico do Monaco (AMD): o proprio workerMain carrega o modulo de linguagem pedido. Mesma origem; sem rede.
self.MonacoEnvironment = { baseUrl: '/vendor/monaco/' };
importScripts('/vendor/monaco/vs/base/worker/workerMain.js');
