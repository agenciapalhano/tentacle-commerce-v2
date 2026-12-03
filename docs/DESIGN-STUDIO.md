# Design Studio — estado

15 ambientes (AD06 R02) implementados em `src/design.js`, `src/design/*.js` com testes DS-01..DS-15 + DS-CORE/ASSET/BRAND/REV + DS-12b (PPTX) + DS-09b (GLB).

| Ambiente | Motor real | Verificação independente | Limite honesto |
|---|---|---|---|
| Factory | roteamento/revisão | teste | — |
| Brand / Graphic | SVG, PNG, PDF | leitor XML, pixels, pdftotext | sem IA |
| UI/UX | artboards, contraste WCAG | cálculo | sem Fabric/Penpot |
| Image | operações locais não destrutivas | pixels | sem IA generativa |
| Web Design | HTML saneado | parser | formulários bloqueados (decisão de segurança) |
| Video | EDL, SRT/VTT, ffmpeg | ffprobe | sem Whisper/WebCodecs |
| Motion | keyframes, SVG animado | XML | sem Lottie |
| 3D | glTF/GLB + viewport Three.js (Chromium WebGL) | validação de acessores | Blender só com infraestrutura autorizada |
| Audio | mixagem WAV | python wave | sem Wavesurfer |
| Social / Campaign / Template / Prototype | peças, slots, simulação rotulada | testes | nenhum disparo/publicação |
| Presentation | PPTX OOXML nativo, PDF, HTML | LibreOffice | notas do apresentador: limite declarado |

IA: operações dependentes retornam `AI_UNAVAILABLE` enquanto não houver chave OpenRouter válida (somente modelo gratuito, sem fallback pago); as demais operações funcionam sem IA.
