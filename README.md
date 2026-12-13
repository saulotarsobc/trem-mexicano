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

1. Adicione os jogadores antes de fechar a primeira rodada. Para renomear um jogador a qualquer momento, clique no nome e escolha **Salvar**. Os pontos são mantidos.
2. Digite o total de bolinhas restantes de cada jogador, ou use o botão de câmera ao lado do nome. Quem ficou sem peças marca zero.
3. Para contar com a câmera, coloque as peças com a face para cima e separadas em uma superfície lisa. Aponte a câmera de cima, use luz uniforme e clique em **Contar pontos**. O app preenche o total. Confira as marcações e ajuste o valor se precisar antes de aplicar.
4. Feche a rodada para manter os pontos daquela rodada na tabela. O menor total fica em primeiro. Quando faltam lançamentos, a tabela sinaliza o total parcial.
5. Use **Mostrar gráfico** para comparar os pontos dos jogadores em cada rodada. A rodada em andamento aparece no gráfico quando todos os jogadores ativos têm pontos lançados.

A análise da imagem roda no computador. A partida atual é salva localmente, inclusive os lançamentos da rodada em andamento. Em **Nova partida**, escolha se quer manter ou apagar os jogadores. As duas opções zeram os pontos e voltam à primeira rodada.

## Controlar a partida pelo celular

1. Coloque o computador e o celular na mesma rede local. Abra **Conectar celular** no placar e escolha o endereço dessa rede caso haja mais de um adaptador.
2. Leia o QR Code com a câmera e abra o link no navegador do celular. O QR Code sai da tela assim que o celular consulta a partida. O computador pode ficar exibindo o placar na TV.
3. Em **Rodada**, cadastre os jogadores e toque no nome de quem vai pontuar. Fotografe as peças ou escolha uma imagem da galeria. O navegador prepara a imagem e envia um JPEG de até 1280 pixels no lado maior para o OpenCV do computador.
4. Confira as marcações e, se preciso, edite o total. **Confirmar e próximo** lança os pontos e seleciona o próximo jogador pendente. Também é possível digitar ou zerar os pontos. Em **Contar**, a contagem avulsa permite testar fotos sem alterar o placar.
5. Em **Rodada**, feche ou reabra a última rodada e inicie uma nova partida. Em **Placar**, consulte a classificação e o histórico, controle o gráfico do computador e registre desistências ou reativações. Toque no nome para renomear um jogador.
6. No computador, abra **Celular ativo** para rever a última foto, exibir o QR Code ou **Encerrar conexão**. Fechar o aplicativo ou trocar de rede no seletor também invalida o link anterior.

O servidor HTTP usa uma porta temporária e só escuta no endereço selecionado. Não precisa de internet. Use uma rede de confiança, pois o tráfego não é criptografado e quem tiver o link poderá alterar ou reiniciar a partida. As fotos ficam em memória durante a sessão. O placar salva apenas os dados do jogo. Se o celular não conectar, confira o endereço escolhido, a permissão do aplicativo no firewall da rede privada e se o Wi-Fi permite comunicação entre dispositivos.

O computador mantém o estado da partida. O celular recebe o placar atualizado na resposta de cada comando e o consulta a cada dois segundos enquanto a página está visível. Se o placar mudar durante uma edição, confira a rodada e abra o jogador novamente para evitar sobrescrever o novo valor.

### Se o Chrome interromper a captura no Android

No Wi-Fi com HTTP, **Tirar foto** abre a câmera do Android. Se o navegador recarregar durante a captura, a página tenta recuperar o jogador, o total digitado e o modo de contagem da mesma aba. Nenhuma pontuação é enviada automaticamente. Se o Android não entregar a imagem, tire a foto antes pelo aplicativo Câmera e use **Escolher da galeria**.

Em **Somente este PC**, o navegador pode abrir a câmera dentro da página, mediante permissão. Para testar isso no Android conectado por USB com ADB autorizado, use `adb reverse tcp:PORTA tcp:PORTA` com a porta do link copiado e abra o link completo no Chrome do aparelho, inclusive o trecho após `#`. Remova o encaminhamento com `adb reverse --remove tcp:PORTA` ao terminar.

### Testar sem celular

Selecione **Somente este PC** em **Conectar celular**, copie o link e abra-o no navegador do computador. Em **Contar**, selecione **Contagem avulsa** se houver jogadores. Use **Escolher da galeria** com [a imagem de teste](tests/fixtures/48-pontos.jpg). A leitura esperada é de três peças com 14, 16 e 18 pontos, somando 48.

O comando `npm run dev` gera a página do celular antes de abrir o Electron. Ao editar `src/phone`, rode `npm run build:phone`, encerre a conexão e abra uma nova sessão para servir a versão atualizada.

## Conferir a leitura da câmera

O modo normal procura peças de face clara, corrige a perspectiva e conta os pontos dentro de cada metade. Se a borda se confundir com a mesa, o app usa a barra central e a distribuição das bolinhas para estimar o contorno, inclusive em peças isoladas.

Confira se cada peça ganhou um contorno e se o número no centro corresponde à soma dos dois lados. O amarelo indica uma borda estimada ou uma dúvida sobre o formato ou a distribuição dos pontos. O verde indica que essas verificações passaram.

Clique em uma bolinha para adicionar ou remover a marca. A pontuação da peça e o total são atualizados juntos. Marcas manuais fora dos contornos entram apenas no total. Se faltarem peças, tente deixar um pequeno espaço entre elas e use **Recontar**.

Use **Peças sobrepostas** quando os contornos estiverem escondidos. Esse modo conta pontos visíveis na imagem inteira, sem atribuir pontuação a peças individuais.

Para rodar os testes de visão, servidor HTTP e regras da partida, use `npm test`.
