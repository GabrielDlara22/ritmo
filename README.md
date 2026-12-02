<div align="center">

<img src="icon.svg" width="80" alt="Ritmo" />

# Ritmo

**Sua senha é o _jeito_ que você digita.**

Biometria comportamental no navegador: o Ritmo aprende o seu ritmo ao teclar e reconhece quando **não é você** digitando, mesmo que a pessoa saiba a frase.

### [⌨️ Experimentar agora](https://gabrieldlara22.github.io/ritmo)

![Zero dependências](https://img.shields.io/badge/depend%C3%AAncias-0-f59e0b)
![EER](https://img.shields.io/badge/EER-~5%25-f43f5e)
![Testes](https://img.shields.io/badge/testes-25%20passando-34d399?logo=node.js&logoColor=fff)
![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue)

<img src="docs/impressoes.jpg" alt="Impressões rítmicas de quatro pessoas digitando a mesma frase" width="920" />
<p><sub>Quatro pessoas digitando <b>a mesma frase</b>. Quatro ritmos, quatro impressões diferentes.</sub></p>

</div>

---

## 🤯 A ideia

Senhas podem ser roubadas, vistas por cima do ombro ou vazadas. **O seu jeito de digitar, não.**

Quando você digita uma frase, existe um padrão que você nem percebe: você segura o `a` um pouco mais que o `t`, faz uma pausa maior entre `b` e `u`, e aperta o `o` antes de soltar o `v`. Esse padrão é tão pessoal quanto uma assinatura. É a chamada **dinâmica de digitação** (*keystroke dynamics*), estudada há décadas e usada por bancos para detectar fraudes.

O Ritmo leva isso para o navegador em três passos:

| 1. Cadastrar | 2. Testar | 3. Sua impressão |
|---|---|---|
| Digite a frase 6 vezes. O Ritmo mede **3n−2 tempos** em milissegundos a cada vez. | Digite de novo, ou chame alguém para tentar se passar por você. 🕵️ | Seu ritmo vira **arte generativa** única e **música**. |

<img src="docs/cadastro.jpg" alt="Cadastro com ritmograma" width="920" />
<p align="center"><sub>O <b>ritmograma</b>: cada faixa é uma tentativa e cada barra é uma tecla, do momento em que foi apertada até ser solta. Repare como as 4 tentativas se parecem.</sub></p>

## 🔍 Ele explica o porquê

Quando barra alguém, o Ritmo mostra **onde** o ritmo não bateu:

<img src="docs/verificacao.jpg" alt="Impostor barrado, com explicação" width="820" />

A faixa verde é o seu normal (média ± variação típica). A linha branca é a tentativa atual. Os pontos vermelhos são as medidas que mais fugiram do seu padrão.

## 🎨 Sua impressão rítmica

<img src="docs/impressao.jpg" alt="Impressão rítmica e estatísticas" width="820" />

- **Cada pétala é uma tecla**: o comprimento vem de quanto tempo você a segura
- **As camadas internas** vêm das pausas entre as teclas
- **Os pontos externos** marcam onde você aperta a próxima tecla antes de soltar a anterior
- **A cor** vem do seu ritmo e da sua velocidade
- 🎵 E dá para **ouvir**: cada tecla vira uma nota numa escala pentatônica, no tempo exato em que você digitou

## 🔬 Como funciona

### O que é medido

Para uma frase de *n* caracteres, cada tentativa vira um vetor de **3n − 2** tempos:

| Medida | Significado | Quantidade |
|---|---|---|
| **H** (*hold*) | tempo com a tecla pressionada | n |
| **DD** (*down-down*) | de apertar uma tecla até apertar a próxima | n − 1 |
| **UD** (*up-down*) | de soltar uma tecla até apertar a próxima (pode ser **negativo**!) | n − 1 |

A captura ([`src/capture.js`](src/capture.js)) lida com os casos do mundo real: *rollover* (apertar a próxima antes de soltar a anterior), Shift para maiúsculas, auto-repetição de tecla segurada, correções com Backspace e teclados virtuais que não informam as teclas.

### Como decide

O detector é a **distância Manhattan escalonada**, um dos melhores do estudo de referência da área ([Killourhy & Maxion, CMU, 2009](https://www.cs.cmu.edu/~keystroke/)):

$$d(x) = \frac{1}{m}\sum_{j=1}^{m} \min\left(3,\ \frac{|x_j - \mu_j|}{\sigma_j}\right)$$

em que μⱼ é a sua média e σⱼ o seu desvio absoluto médio em cada medida.

**Melhoria própria:** o teto de 3 desvios por medida (`min(3, …)`) impede que **uma única hesitação** te reprove. Nos testes, isso **reduziu o erro quase pela metade**, de ~10% para ~5,5%.

### Como calibra o limite

Por **validação cruzada "deixe um de fora"**: treina com 5 das suas 6 amostras, mede a distância da sexta e repete para cada uma. O limite fica em 1,15× a distância média, ou seja, o Ritmo aprende **o quanto você mesmo varia**. Pessoas consistentes ganham um limite mais justo, e as menos consistentes, um mais tolerante.

O modelo também **aprende com o tempo**: tentativas aceitas atualizam suavemente a média.

## 📊 Precisão medida

Como não dá para testar com milhares de voluntários, o projeto inclui um **simulador de digitadores** ([`scripts/typists.js`](scripts/typists.js)): pessoas virtuais com velocidades diferentes, pares de teclas fáceis e difíceis, variação de 12–28% entre tentativas, dias mais lentos e **hesitações ocasionais**. Calibrado, ele reproduz o erro de ~10% que a literatura reporta para o detector original.

```bash
npm run benchmark
```

| Cadastro | EER | Dono rejeitado | Impostor aceito | Imitador* aceito |
|---|---|---|---|---|
| 5 amostras | 5,7% | 5,8% | 6,2% | 20,5% |
| 8 amostras | 4,4% | 9,4% | 2,2% | 9,8% |
| 12 amostras | 3,8% | 16,0% | 1,0% | 4,0% |

<sub>\* **Imitador**: impostor que copia a velocidade geral da vítima. É o ataque mais difícil.<br>
**EER** (*equal error rate*): ponto em que aceitar impostores e rejeitar o dono acontecem na mesma proporção. Quanto menor, melhor.</sub>

Também foi testado **num navegador real**, com digitação automatizada tecla a tecla: o dono foi reconhecido em 4 de 4 tentativas, e outra pessoa simulada foi barrada em 4 de 4.

> ⚠️ **Honestidade científica:** os números acima vêm de digitadores *simulados*. Com pessoas reais, a literatura mostra resultados mais modestos, com EER de 5–15%, dependendo da frase e do número de amostras. Por isso, na prática, a dinâmica de digitação é usada como **segundo fator** junto com a senha, e não sozinha.

## 🏗️ Estrutura

```
src/
├── biometrics.js   # features, treino, detector, calibração, EER, adaptação
├── capture.js      # gravação precisa de teclas (rollover, Shift, repetição…)
├── art.js          # arte generativa a partir do modelo
├── sound.js        # o ritmo vira música (Web Audio)
├── app.js          # interface, ritmograma, gráfico de comparação
└── style.css
scripts/
├── typists.js      # simulador de pessoas digitando
└── benchmark.js    # mede EER, FAR e FRR com 40 digitadores
```

## 🚀 Rodando localmente

Só precisa do [Node.js](https://nodejs.org) 18+.

```bash
npm start           # http://localhost:5173
npm test            # 25 testes
npm run benchmark   # precisão com digitadores simulados
```

> Use um **teclado físico**. Teclados virtuais de celular não informam os tempos de cada tecla.

## 🔒 Privacidade

Nada sai do seu navegador. O "modelo" é só uma lista de médias em milissegundos, guardada no seu aparelho, e o botão **Apagar meu ritmo** remove tudo.

## 📚 Referências

- Killourhy, K. & Maxion, R. (2009). *Comparing Anomaly-Detection Algorithms for Keystroke Dynamics*. IEEE/IFIP DSN
- Monrose, F. & Rubin, A. (2000). *Keystroke dynamics as a biometric for authentication*. Future Generation Computer Systems 16

## 📄 Licença

[MIT](LICENSE)
