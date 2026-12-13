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

O app abre em tela cheia para facilitar a leitura em um monitor ou projetor. Use **F11** ou o botão ao lado da ajuda para alternar entre tela cheia e janela.

1. Adicione os jogadores antes de fechar a primeira rodada.
2. Digite o total de bolinhas restantes de cada jogador, ou use o botão de câmera ao lado do nome. Quem ficou sem peças marca zero.
3. Para contar com a câmera, coloque as peças com a face para cima e separadas em uma superfície lisa. Aponte a câmera de cima, use luz uniforme e clique em **Contar pontos**. O app preenche o total. Confira as marcações e ajuste o valor se precisar antes de aplicar.
4. Feche a rodada para manter os pontos daquela rodada na tabela. O menor total fica em primeiro. Quando faltam lançamentos, a tabela sinaliza o total parcial.
5. Use **Mostrar gráfico** para comparar os pontos dos jogadores em cada rodada. A rodada em andamento aparece no gráfico quando todos os jogadores ativos têm pontos lançados.

A análise da imagem roda no computador. A partida atual é salva localmente, inclusive os lançamentos da rodada em andamento. Em **Nova partida**, escolha se quer manter ou apagar os jogadores. As duas opções zeram os pontos e voltam à primeira rodada.

## Conferir a leitura da câmera

O modo normal procura peças de face clara, corrige a perspectiva e conta os pontos dentro de cada metade. Se a borda se confundir com a mesa, o app usa a barra central e a distribuição das bolinhas para estimar o contorno, inclusive em peças isoladas.

Confira se cada peça ganhou um contorno e se o número no centro corresponde à soma dos dois lados. O amarelo indica uma borda estimada ou uma dúvida sobre o formato ou a distribuição dos pontos. O verde indica que essas verificações passaram.

Clique em uma bolinha para adicionar ou remover a marca. A pontuação da peça e o total são atualizados juntos. Marcas manuais fora dos contornos entram apenas no total. Se faltarem peças, tente deixar um pequeno espaço entre elas e use **Recontar**.

Use **Peças sobrepostas** quando os contornos estiverem escondidos. Esse modo conta pontos visíveis na imagem inteira, sem atribuir pontuação a peças individuais.

Para rodar os testes com imagens sintéticas, use `npm test`.
