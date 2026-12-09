# Trem Mexicano

Aplicativo de mesa para contar as bolinhas das peças restantes e acompanhar o placar do Trem Mexicano. Feito com Electron, Vite, TypeScript, React e OpenCV.js.

## Executar

Com Node.js 24 e npm, rode:

```sh
npm ci
npm run dev
```

Para rodar a compilação local, use `npm run build` e depois `npm start`.

No Windows, use `npm run dist:win` para gerar o instalador de 64 bits em `release/`.

## Usar na mesa

1. Adicione os jogadores antes de fechar a primeira rodada.
2. Digite o total de bolinhas restantes de cada jogador, ou use o botão de câmera ao lado do nome. Quem ficou sem peças marca zero.
3. Para contar com a câmera, coloque as peças com a face para cima e separadas em uma superfície lisa. Aponte a câmera de cima, use luz uniforme e clique em **Contar pontos**. O app preenche o total. Confira as marcações e ajuste o valor se precisar antes de aplicar.
4. Feche a rodada para manter os pontos daquela rodada na tabela. O menor total fica em primeiro. Quando faltam lançamentos, a tabela sinaliza o total parcial.
5. Use **Mostrar gráfico** para comparar os pontos dos jogadores em cada rodada. A rodada em andamento aparece no gráfico quando todos os jogadores ativos têm pontos lançados.

A análise da imagem roda no computador. A partida atual é salva localmente, inclusive os lançamentos da rodada em andamento. Em **Nova partida**, escolha se quer manter ou apagar os jogadores. As duas opções zeram os pontos e voltam à primeira rodada.
