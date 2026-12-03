#!/bin/sh
# Inicio dos componentes que EXECUTAM codigo de usuario (web, worker, homolog).
# 1) instala as ferramentas gratuitas (FFmpeg, Poppler, Python, LibreOffice) quando faltam; falha de rede NAO impede o servico de subir (so registra);
# 2) registra o perfil de seguranca EFETIVO deste processo (seccomp, NoNewPrivs, capabilities, netns, ferramentas) em linhas EXEC|;
# 3) rebaixa para uid/gid 1000 sem NENHUMA capability (bounding set vazio) e executa o comando recebido.
# Chamado como root com cap_add minimo (so para o apt); o servico em si nunca roda como root nem com capabilities.
set -u
SVC="${TDC_SERVICE:-$(hostname)}"
if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v soffice >/dev/null 2>&1 || ! command -v pdftotext >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  ( apt-get update -qq && apt-get install -y -qq --no-install-recommends -o APT::Sandbox::User=root \
      ffmpeg poppler-utils python3 libreoffice-core libreoffice-writer libreoffice-impress libreoffice-draw fonts-dejavu-core fonts-liberation ) >/tmp/apt.log 2>&1
  echo "EXEC|$SVC|apt|rc=$?"
fi
DROP="setpriv --reuid=1000 --regid=1000 --clear-groups --inh-caps=-all --bounding-set=-all"
TDC_SERVICE="$SVC" $DROP node --disable-warning=ExperimentalWarning /app/deploy/vps/exec-check.mjs || echo "EXEC|$SVC|check|falhou"
exec $DROP "$@"
