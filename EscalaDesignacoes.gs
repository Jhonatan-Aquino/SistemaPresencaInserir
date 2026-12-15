/**
 * ============================================================================
 *  ESCALA DE DESIGNAÇÕES — Mídia / Indicadores / Volantes        (versão 2.0)
 * ============================================================================
 *  Este arquivo SUBSTITUI o script antigo inteiro (cole no lugar dele).
 *  Os botões continuam apontando para as mesmas funções:
 *      designarHomens, irParaAba, irParaAba2, verificarVersao
 *  e o gatilho onSelectionChange continua destacando o nome clicado em E8:E…
 *
 *  COMO A NOVA LÓGICA FUNCIONA (o motor está na seção "MOTOR", sem planilha)
 *  ---------------------------------------------------------------------------
 *  1. PESO     Cada "X" ao lado do nome vira um peso: peso = 1 / (1 + nº de X).
 *              0 X → 1,00 | 1 X → 0,50 | 2 X → 0,33 | 3 X → 0,25 ...
 *              O X vale por função (cada lista tem sua coluna de X); o peso
 *              total da pessoa é a média dos pesos das funções dela.
 *  2. COTAS    Antes de montar qualquer dia, calcula-se QUANTAS vezes cada
 *              pessoa deve aparecer em cada função, proporcional ao peso.
 *              A carga é global: quem faz 3 funções divide a cota entre elas
 *              e é puxado a passar por todas, em vez de ficar só na primeira.
 *  3. CALENDÁRIO Dia a dia, resolve-se uma atribuição ótima (algoritmo
 *              húngaro) entre as vagas do dia e as pessoas, priorizando quem
 *              está "atrasado" em relação ao seu ritmo ideal. Nenhuma vaga
 *              fica vazia se existir solução.
 *  4. REFINO   Trocas aleatórias (têmpera simulada) melhoram o resultado:
 *              respeitam as cotas, evitam repetir a pessoa na mesma função
 *              nas reuniões seguintes, espaçam as aparições e equilibram as
 *              colunas dentro de cada função.
 *  5. RELATÓRIO A aba "RELATÓRIO" mostra X, peso, meta e realizado de cada
 *              pessoa e lista qualquer regra que precisou ser relaxada.
 *
 *  Ajustes rápidos: veja CONFIG_ESCALA logo abaixo.
 * ============================================================================
 */

// ============================================================================
//  CONFIGURAÇÃO
// ============================================================================

const NOME_ABA_DESIGNAR = "DESIGNAR";
const NOME_ABA_BASE = "BASE DE DADOS";
const NOME_ABA_RELATORIO = "RELATÓRIO";

// Ordem das funções na matriz (da esquerda para a direita, a partir da coluna I).
//  celulaColunas: célula com o nº de pessoas por dia | faixaBase: nome + marcação "X"
const PAPEIS = [
  { nome: "Mídia",       celulaColunas: "C19", faixaBase: "B5:C28", sombrear: false },
  { nome: "Indicadores", celulaColunas: "C20", faixaBase: "D5:E28", sombrear: true  },
  { nome: "Volantes",    celulaColunas: "C21", faixaBase: "F5:G28", sombrear: false },
];

const CONFIG_ESCALA = {
  // Quanto cada X reduz a aparição. Troque a fórmula para ficar mais forte/suave.
  //   1/(1+x)  → 1, 0.50, 0.33, 0.25 …   |   Math.pow(0.7, x) → 1, 0.70, 0.49, 0.34 …
  pesoX: function (x) { return 1 / (1 + x); },

  // Mínimo de aparições por pessoa (se houver vagas suficientes). 0 = pode ficar de fora.
  minAparicoes: 1,

  // Reuniões de folga na mesma função (2 = não repetir nas 2 reuniões anteriores).
  folgaMesmaFuncao: 2,

  // Tempo máximo do refino, em milissegundos.
  tempoMaxMs: 10000,

  // Gera/atualiza a aba RELATÓRIO a cada execução.
  gerarRelatorio: true,

  // Semente fixa (número) para reproduzir sempre a mesma escala; null = sorteio novo.
  semente: null,
};

const COL_INICIO_MATRIZ = 9;       // coluna I
const LINHA_TITULOS = 3;
const LINHA_INICIO_MATRIZ = 4;
const LINHA_INICIO_FREQUENCIA = 8; // E8:F…
const COR_SOMBRA = "#F0F4F8";
const COR_DESTAQUE_FUNDO = "#B7E1CD";
const COR_DESTAQUE_TEXTO = "#006400";

// ============================================================================
//  PLANILHA — ponto de entrada
// ============================================================================

function designarHomens() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(NOME_ABA_DESIGNAR) || ss.getActiveSheet();
  const base = ss.getSheetByName(NOME_ABA_BASE);
  const inicio = Date.now();

  try {
    if (!base) throw new Error('Não encontrei a aba "' + NOME_ABA_BASE + '".');
    progresso_(sheet, 5);

    // 1) Lê tudo ANTES de apagar: se algo estiver errado, a escala atual é preservada.
    const dataInicio = sheet.getRange("B4").getValue();
    const dataFim = sheet.getRange("C4").getValue();
    if (!(dataInicio instanceof Date) || !(dataFim instanceof Date)) {
      throw new Error("Preencha a data inicial (B4) e a data final (C4).");
    }
    const datas = listarDatasSelecionadas_(sheet, dataInicio, dataFim);
    if (datas.length === 0) {
      throw new Error("Nenhuma data encontrada no período. Confira B4, C4, C25, C26 e as datas excluídas.");
    }

    const colunas = lerColunasPorFuncao_(sheet);
    const layout = calcularLayout_(colunas);
    if (layout.total === 0) throw new Error("Informe o nº de pessoas por dia em C19, C20 ou C21.");

    const papeis = PAPEIS.map(function (p, i) {
      return { nome: p.nome, colunas: colunas[i], pessoas: lerPessoas_(base, p.faixaBase) };
    });
    progresso_(sheet, 15);

    // 2) Gera a escala (motor puro).
    const resultado = gerarEscala_(
      {
        dias: datas.length,
        papeis: papeis,
        rotulos: datas.map(function (d) { return d.rotulo.trim(); }),
      },
      {
        pesoX: CONFIG_ESCALA.pesoX,
        minAparicoes: CONFIG_ESCALA.minAparicoes,
        folgaMesmaFuncao: CONFIG_ESCALA.folgaMesmaFuncao,
        tempoMaxMs: CONFIG_ESCALA.tempoMaxMs,
        semente: CONFIG_ESCALA.semente,
      }
    );
    progresso_(sheet, 70);

    // 3) Escreve o resultado.
    limparAreaResultado_(sheet);
    sheet.getRange("E4").setValue(datas.length);
    sheet.getRange(LINHA_INICIO_MATRIZ, COL_INICIO_MATRIZ, datas.length, layout.total).setValues(resultado.grade);
    corrigirTitulos_(sheet, layout);
    formatarCoresMatriz_(sheet, layout, datas.length);
    formatarAlinhamentoMatriz_(sheet, layout, datas.length);
    exibirDatas_(sheet, datas);
    escreverFrequencia_(sheet, resultado);
    progresso_(sheet, 90);
    if (CONFIG_ESCALA.gerarRelatorio) escreverRelatorio_(ss, resultado);

    progresso_(sheet, 100);
    progresso_(sheet, 0);

    const seg = ((Date.now() - inicio) / 1000).toFixed(1);
    const n = resultado.avisos.length;
    ss.toast(
      n === 0
        ? "Escala gerada em " + seg + "s. Todas as regras foram cumpridas."
        : "Escala gerada em " + seg + "s com " + n + " aviso(s)." +
          (CONFIG_ESCALA.gerarRelatorio ? ' Veja a aba "' + NOME_ABA_RELATORIO + '".' : ""),
      "Designações",
      8
    );
    resultado.avisos.forEach(function (a) { Logger.log("AVISO: " + a); });
  } catch (erro) {
    try { progresso_(sheet, 0); } catch (e2) { /* ignora */ }
    Logger.log("Erro em designarHomens: " + (erro && erro.stack ? erro.stack : erro));
    ss.toast(String(erro && erro.message ? erro.message : erro), "Não foi possível gerar a escala", 15);
  }
}

function progresso_(sheet, valor) {
  sheet.getRange("C29").setValue(valor);
  SpreadsheetApp.flush();
}

// ----------------------------------------------------------------------------
//  Leitura da planilha
// ----------------------------------------------------------------------------

function lerColunasPorFuncao_(sheet) {
  // C19, C20 e C21 são contíguas: uma única leitura.
  return sheet.getRange("C19:C21").getValues().map(function (l) {
    return Math.max(0, parseInt(l[0], 10) || 0);
  });
}

function lerPessoas_(base, faixa) {
  return base.getRange(faixa).getValues()
    .filter(function (l) { return String(l[0]).trim() !== ""; })
    .map(function (l) { return { nome: String(l[0]).trim(), x: contarX_(l[1]) }; });
}

function contarX_(valor) {
  const m = String(valor === null || valor === undefined ? "" : valor).match(/x/gi);
  return m ? m.length : 0;
}

function calcularLayout_(colunasPorFuncao) {
  let col = COL_INICIO_MATRIZ;
  const blocos = PAPEIS.map(function (p, i) {
    const bloco = { nome: p.nome, inicio: col, colunas: colunasPorFuncao[i], sombrear: p.sombrear };
    col += colunasPorFuncao[i];
    return bloco;
  });
  return { blocos: blocos, total: col - COL_INICIO_MATRIZ };
}

// ----------------------------------------------------------------------------
//  Datas
//  ATENÇÃO: a regra abaixo foi mantida IDÊNTICA à do script antigo.
//  Os dias da semana usam um deslocamento de 1 dia (Segunda = 0 ... Domingo = 6)
//  e a data exibida é "dia da iteração + 1". Isso compensa a diferença de fuso
//  entre a planilha e o script; se um dia mudar o fuso, revise estas funções.
// ----------------------------------------------------------------------------

function listarDatasSelecionadas_(sheet, dataInicio, dataFim) {
  const excluidas = getDatasExcluidas(sheet);
  const primeiroDia = sheet.getRange("C25").getValue();
  const segundoDia = sheet.getRange("C26").getValue();
  const diasPermitidos = new Set([
    converterDiaParaNumero(primeiroDia),
    converterDiaParaNumero(segundoDia),
  ]);

  const datas = [];
  const dataAtual = new Date(dataInicio);
  while (dataAtual <= dataFim) {
    const diaSemana = dataAtual.getDay();
    if (diasPermitidos.has(diaSemana) && !excluidas.has(dataAtual.getTime())) {
      const dataExibida = new Date(dataAtual);
      dataExibida.setDate(dataExibida.getDate() + 1);
      const diaFormatado = Utilities.formatDate(dataExibida, "America/Sao_Paulo", "dd/MM");
      datas.push({ rotulo: obterNomeDiaSemana(diaSemana) + " - " + diaFormatado + "  " });
    }
    dataAtual.setDate(dataAtual.getDate() + 1);
  }
  return datas;
}

function getDatasExcluidas(sheet) {
  const excluidas = new Set();
  sheet.getRange("B10:B15").getValues().forEach(function (l) {
    if (l[0]) excluidas.add(new Date(l[0]).getTime());
  });
  return excluidas;
}

function converterDiaParaNumero(nomeDia) {
  const dias = {
    "Domingo": 6,
    "Segunda-Feira": 0,
    "Terça-Feira": 1,
    "Quarta-Feira": 2,
    "Quinta-Feira": 3,
    "Sexta-Feira": 4,
    "Sábado": 5,
  };
  return dias[nomeDia] !== undefined ? dias[nomeDia] : -1;
}

function obterNomeDiaSemana(numeroDia) {
  const nomes = [
    "Segunda-Feira", "Terça-Feira",
    "Quarta-Feira", "Quinta-Feira", "Sexta-Feira", "Sábado", "Domingo",
  ];
  return nomes[numeroDia] || "Desconhecido";
}

// ----------------------------------------------------------------------------
//  Escrita e formatação
// ----------------------------------------------------------------------------

// Apaga tudo à direita da coluna G, da linha 4 para baixo (matriz + datas).
function limparAreaResultado_(sheet) {
  const linhas = Math.max(1, sheet.getMaxRows() - 29);
  const colunas = Math.max(1, sheet.getMaxColumns() - 7);
  sheet.getRange(LINHA_INICIO_MATRIZ, 8, linhas, colunas).clearContent();
}

function exibirDatas_(sheet, datas) {
  sheet.getRange("H3:H").clearContent();
  sheet.getRange(LINHA_INICIO_MATRIZ, 8, datas.length, 1)
    .setValues(datas.map(function (d) { return [d.rotulo]; }));
}

function escreverFrequencia_(sheet, resultado) {
  sheet.getRange("E8:F").clearContent();
  const linhas = resultado.resumo.pessoas
    .map(function (p) { return [p.nome, p.realizado]; })
    .sort(function (a, b) { return b[1] - a[1] || String(a[0]).localeCompare(String(b[0])); });
  if (linhas.length) sheet.getRange(LINHA_INICIO_FREQUENCIA, 5, linhas.length, 2).setValues(linhas);
}

function corrigirTitulos_(sheet, layout) {
  const larguraLimpa = Math.max(13, layout.total);
  sheet.getRange(LINHA_TITULOS, COL_INICIO_MATRIZ, 1, larguraLimpa).clearContent().breakApart();
  layout.blocos.forEach(function (b) {
    if (b.colunas <= 0) return;
    if (b.colunas > 1) sheet.getRange(LINHA_TITULOS, b.inicio, 1, b.colunas).merge();
    sheet.getRange(LINHA_TITULOS, b.inicio).setValue(b.nome);
  });
}

function formatarCoresMatriz_(sheet, layout, linhas) {
  sheet.getRange(LINHA_INICIO_MATRIZ, COL_INICIO_MATRIZ, linhas + 2, layout.total)
    .setBackground("#FFFFFF").setFontColor("#000");
  layout.blocos.forEach(function (b) {
    if (b.sombrear && b.colunas > 0) {
      sheet.getRange(LINHA_INICIO_MATRIZ, b.inicio, linhas + 1, b.colunas).setBackground(COR_SOMBRA);
    }
  });
}

function formatarAlinhamentoMatriz_(sheet, layout, linhas) {
  sheet.getRange(LINHA_TITULOS, COL_INICIO_MATRIZ, linhas + 2, layout.total).setHorizontalAlignment("center");
  layout.blocos.forEach(function (b) {
    if (b.colunas > 1) {
      // Primeira coluna à direita e última à esquerda: os nomes ficam "colados" ao centro.
      sheet.getRange(LINHA_INICIO_MATRIZ, b.inicio, linhas, 1).setHorizontalAlignment("right");
      sheet.getRange(LINHA_INICIO_MATRIZ, b.inicio + b.colunas - 1, linhas, 1).setHorizontalAlignment("left");
    }
  });
}

function escreverRelatorio_(ss, resultado) {
  const ativa = ss.getActiveSheet();
  let aba = ss.getSheetByName(NOME_ABA_RELATORIO);
  if (!aba) aba = ss.insertSheet(NOME_ABA_RELATORIO, ss.getNumSheets());
  aba.clear();

  const papeis = resultado.resumo.papeis;
  const R = papeis.length;
  const cabecalho = ["Nome"]
    .concat(papeis.map(function (p) { return "X " + p; }))
    .concat(["Peso", "Meta ideal", "Cota planejada", "Realizado"])
    .concat(papeis);
  const tabela = resultado.resumo.pessoas.map(function (p) {
    return [p.nome]
      .concat(p.x.map(function (v) { return v === null ? "" : v; }))
      .concat([p.peso, p.metaIdeal, p.cota, p.realizado])
      .concat(p.porFuncao);
  });

  let linha = 1;
  aba.getRange(linha, 1)
    .setValue("Relatório da última escala — " + Utilities.formatDate(new Date(), "America/Sao_Paulo", "dd/MM/yyyy HH:mm"))
    .setFontWeight("bold");
  linha += 2;
  aba.getRange(linha, 1).setValue("Avisos").setFontWeight("bold");
  linha++;
  if (resultado.avisos.length === 0) {
    aba.getRange(linha, 1).setValue("Nenhum — todas as regras foram cumpridas.");
    linha++;
  } else {
    aba.getRange(linha, 1, resultado.avisos.length, 1)
      .setValues(resultado.avisos.map(function (a) { return [a]; }));
    linha += resultado.avisos.length;
  }
  linha++;
  aba.getRange(linha, 1, 1, cabecalho.length).setValues([cabecalho])
    .setFontWeight("bold").setBackground(COR_SOMBRA);
  linha++;
  if (tabela.length) {
    aba.getRange(linha, 1, tabela.length, cabecalho.length).setValues(tabela);
    aba.getRange(linha, R + 2, tabela.length, 1).setNumberFormat("0.00");
    aba.getRange(linha, R + 3, tabela.length, 1).setNumberFormat("0.0");
    aba.getRange(linha, 2, tabela.length, cabecalho.length - 1).setHorizontalAlignment("center");
  }
  aba.autoResizeColumn(1);
  ss.setActiveSheet(ativa);
}

// ----------------------------------------------------------------------------
//  Destaque do nome clicado no quadro de frequência (gatilho simples)
// ----------------------------------------------------------------------------

function onSelectionChange(e) {
  try {
    if (!e || !e.range) return;
    const range = e.range;
    // Saída rápida: este gatilho roda a cada clique em qualquer aba.
    if (range.getColumn() !== 5 || range.getRow() < LINHA_INICIO_FREQUENCIA || range.getRow() > 200) return;
    const sheet = range.getSheet();
    if (sheet.getName() === NOME_ABA_BASE || sheet.getName() === NOME_ABA_RELATORIO) return;
    const nome = String(range.getValue()).trim();
    if (!nome) return;
    destacarNome_(sheet, nome);
  } catch (erro) {
    Logger.log("Erro em onSelectionChange: " + erro.toString());
  }
}

function destacarNome_(sheet, nome) {
  const layout = calcularLayout_(lerColunasPorFuncao_(sheet));
  const linhas = Number(sheet.getRange("E4").getValue()) || 0;
  if (linhas <= 0 || layout.total <= 0) return;

  const sombreada = [];
  layout.blocos.forEach(function (b) {
    for (let k = 0; k < b.colunas; k++) sombreada.push(b.sombrear);
  });

  const faixa = sheet.getRange(LINHA_INICIO_MATRIZ, COL_INICIO_MATRIZ, linhas, layout.total);
  const valores = faixa.getValues();
  const fundos = [];
  const fontes = [];
  for (let i = 0; i < valores.length; i++) {
    const linhaFundo = [];
    const linhaFonte = [];
    for (let j = 0; j < valores[i].length; j++) {
      const acertou = String(valores[i][j]).trim() === nome;
      linhaFundo.push(acertou ? COR_DESTAQUE_FUNDO : (sombreada[j] ? COR_SOMBRA : "#FFFFFF"));
      linhaFonte.push(acertou ? COR_DESTAQUE_TEXTO : "#000000");
    }
    fundos.push(linhaFundo);
    fontes.push(linhaFonte);
  }
  faixa.setBackgrounds(fundos).setFontColors(fontes);
}

// ----------------------------------------------------------------------------
//  Navegação e versão (mantidas como no script original)
// ----------------------------------------------------------------------------

function irParaAba() {
  var nomeDaAba = "BASE DE DADOS";
  var planilha = SpreadsheetApp.getActiveSpreadsheet();
  var aba = planilha.getSheetByName(nomeDaAba);
  planilha.setActiveSheet(aba);
}

function irParaAba2() {
  var nomeDaAba = "DESIGNAR";
  var planilha = SpreadsheetApp.getActiveSpreadsheet();
  var aba = planilha.getSheetByName(nomeDaAba);
  planilha.setActiveSheet(aba);
}

function verificarVersao() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const versaoAtual = "1,1";
  sheet.getRange("B31:B33").clearContent();
  sheet.getRange("B31").setValue("Versão " + versaoAtual);
  // URL da planilha pública que armazena a versão mais recente
  const urlPlanilhaCSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vQwRp-NpxtZACKTehWnIhGd5M9wwcbxMu6QE2hCDvMl92_wd_JxtIQMI4a2cajaWgniAUstDxMHcUQl/pub?gid=0&single=true&output=csv";

  try {
    const response = UrlFetchApp.fetch(urlPlanilhaCSV);
    const data = response.getContentText().split("\n"); // Divide as linhas do CSV
    const versaoMaisRecente = data[0].split(",")[0].trim(); // Pega o valor da célula A1
    const linkDownload = data[1].split(",")[0].trim(); // Pega o valor da célula A2

    if (versaoAtual <= versaoMaisRecente) { // Comparação de versão
      sheet.getRange("B32").setValue("Atualização disponível!").setFontColor("#A51C01");
      sheet.getRange("B33").setFormula(`=HYPERLINK("${linkDownload}"; "Baixar Nova Versão")`);
    } else {
      sheet.getRange("B32").setValue("Sua planilha está atualizada!").setFontColor("#95BBD0");
      sheet.getRange("B33").setValue("");
    }
  } catch (e) {
    Logger.log("Erro ao buscar versão mais recente: " + e.toString());
  }
}

// ============================================================================
//  MOTOR  (não usa SpreadsheetApp: pode ser testado fora do Apps Script)
// ============================================================================
//
//  Entrada:
//    { dias: N,
//      papeis: [ { nome, colunas, pessoas: [ { nome, x } ] } ... ],
//      rotulos: [ "Quinta-Feira - 12/03", ... ]   // opcional, só para os avisos
//    }
//  Saída:
//    { grade: [ [nome, nome, ...] por dia ],      // colunas = funções ativas, em ordem
//      resumo: { papeis, pessoas: [...] },
//      avisos: [ "texto", ... ] }

const OPCOES_PADRAO = {
  pesoX: function (x) { return 1 / (1 + x); },
  minAparicoes: 1,
  folgaMesmaFuncao: 2,
  tempoMaxMs: 10000,
  iteracoesMax: 150000,
  tentativasMax: 12,
  semente: null,
};

const PROIBIDO_ = 1e6;

function gerarEscala_(entrada, opcoesUsuario) {
  const opcoes = Object.assign({}, OPCOES_PADRAO, opcoesUsuario || {});
  const rng = criarRng_(opcoes.semente);

  const dados = prepararDados_(entrada);
  validarViabilidade_(dados);

  // Roda o pipeline (cotas → calendário → refino) algumas vezes e fica com a melhor
  // tentativa. Para assim que uma delas cumpre todas as regras.
  const inicio = Date.now();
  let melhor = null;
  for (let tentativa = 0; tentativa < opcoes.tentativasMax; tentativa++) {
    const restante = opcoes.tempoMaxMs - (Date.now() - inicio);
    if (tentativa > 0 && restante <= 0) break;
    const oc = Object.assign({}, opcoes, { tempoMaxMs: Math.max(200, Math.min(2500, restante)) });

    const cotas = calcularCotas_(dados, oc, rng);
    let grade = montarCalendario_(dados, cotas, oc, rng);
    grade = refinarCalendario_(dados, cotas, grade, oc, rng);

    const analise = analisarGrade_(dados, grade, opcoes.folgaMesmaFuncao);
    let problemas = analise.repeticoes.length;
    for (let i = 0; i < cotas.q.length; i++) problemas += Math.abs(analise.cnt[i] - cotas.q[i]);
    const pontos = problemas * 1000 + cotas.J;
    if (!melhor || pontos < melhor.pontos) melhor = { cotas: cotas, grade: grade, pontos: pontos };
    if (problemas === 0) break;
  }
  return empacotarResultado_(dados, melhor.cotas, melhor.grade, opcoes, entrada.rotulos);
}

// Gerador pseudoaleatório com semente (mulberry32).
function criarRng_(semente) {
  let a = (semente === null || semente === undefined)
    ? ((Math.random() * 4294967296) >>> 0)
    : (semente >>> 0);
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ----------------------------------------------------------------------------
//  Etapa 0 — normaliza a entrada em vetores simples
//    pessoa p, função r  → índice p*R + r
//    vaga s              → slotRole[s] (função) e slotCol[s] (coluna dentro da função)
// ----------------------------------------------------------------------------
function prepararDados_(entrada) {
  const D = entrada.dias | 0;
  const ativos = entrada.papeis.filter(function (p) { return p.colunas > 0; });
  const R = ativos.length;

  const mapa = new Map();
  const nomes = [];
  const xTemp = [];
  ativos.forEach(function (papel, r) {
    papel.pessoas.forEach(function (pessoa) {
      const nome = String(pessoa.nome).replace(/\s+/g, " ").trim();
      if (!nome) return;
      const chave = nome.toLowerCase();
      let idx = mapa.get(chave);
      if (idx === undefined) {
        idx = nomes.length;
        mapa.set(chave, idx);
        nomes.push(nome);
        xTemp.push(new Array(R).fill(-1));
      }
      // Nome repetido na mesma lista: vale o maior X.
      xTemp[idx][r] = Math.max(xTemp[idx][r], pessoa.x || 0);
    });
  });

  const P = nomes.length;
  const elig = new Uint8Array(P * R);
  const xs = new Int16Array(P * R);
  for (let p = 0; p < P; p++) {
    for (let r = 0; r < R; r++) {
      if (xTemp[p][r] >= 0) { elig[p * R + r] = 1; xs[p * R + r] = xTemp[p][r]; }
    }
  }

  const cols = ativos.map(function (p) { return p.colunas; });
  const slotRole = [];
  const slotCol = [];
  const slotStart = [];
  for (let r = 0; r < R; r++) {
    slotStart.push(slotRole.length);
    for (let c = 0; c < cols[r]; c++) { slotRole.push(r); slotCol.push(c); }
  }

  const listasPorPapel = [];
  for (let r = 0; r < R; r++) {
    const lst = [];
    for (let p = 0; p < P; p++) if (elig[p * R + r]) lst.push(p);
    listasPorPapel.push(lst);
  }

  return {
    D: D, R: R, P: P, S: slotRole.length,
    nomes: nomes, papeis: ativos.map(function (p) { return p.nome; }),
    elig: elig, xs: xs, cols: cols,
    slotRole: slotRole, slotCol: slotCol, slotStart: slotStart,
    listasPorPapel: listasPorPapel,
  };
}

// ----------------------------------------------------------------------------
//  Etapa 1 — confere se a escala é possível (em vez de deixar células vazias)
// ----------------------------------------------------------------------------
function validarViabilidade_(dados) {
  const { D, R, P, cols, elig, papeis, listasPorPapel } = dados;
  if (!(D >= 1)) throw new Error("Nenhuma data válida no período selecionado.");
  if (R === 0) throw new Error("Nenhuma função com vagas (confira C19, C20 e C21).");

  for (let r = 0; r < R; r++) {
    if (listasPorPapel[r].length < cols[r]) {
      throw new Error(
        'A função "' + papeis[r] + '" precisa de ' + cols[r] + ' pessoa(s) por dia, ' +
        "mas só há " + listasPorPapel[r].length + " cadastrada(s)."
      );
    }
  }
  // Condição de Hall: qualquer grupo de funções precisa de gente diferente suficiente por dia.
  for (let mask = 1; mask < (1 << R); mask++) {
    let precisa = 0;
    const nomesGrupo = [];
    for (let r = 0; r < R; r++) if (mask & (1 << r)) { precisa += cols[r]; nomesGrupo.push(papeis[r]); }
    let uniao = 0;
    for (let p = 0; p < P; p++) {
      for (let r = 0; r < R; r++) if ((mask & (1 << r)) && elig[p * R + r]) { uniao++; break; }
    }
    if (uniao < precisa) {
      throw new Error(
        "As funções " + nomesGrupo.join(" + ") + " precisam de " + precisa +
        " pessoas diferentes por dia, mas só há " + uniao + " cadastrada(s) nelas."
      );
    }
  }
}

// ----------------------------------------------------------------------------
//  Etapa 2 — COTAS: quantas vezes cada pessoa aparece em cada função
//
//  Meta ideal da pessoa  E_p = peso_p × L   (L = vagas totais / soma dos pesos),
//  limitada a D (uma vez por dia). O custo mede o desvio em relação a essa meta
//  (proporcional ao peso) + um termo que reparte a cota da pessoa entre as
//  funções dela + penalidades suaves (piso, teto de folga).
// ----------------------------------------------------------------------------
function calcularCotas_(dados, opcoes, rng) {
  const { P, R, D, elig, xs, cols, listasPorPapel } = dados;

  const w = new Float64Array(P * R);   // peso por função
  const W = new Float64Array(P);       // peso da pessoa (média)
  const sh = new Float64Array(P * R);  // fatia ideal de cada função dentro da cota da pessoa
  for (let p = 0; p < P; p++) {
    let soma = 0, n = 0;
    for (let r = 0; r < R; r++) {
      if (elig[p * R + r]) { const v = opcoes.pesoX(xs[p * R + r]); w[p * R + r] = v; soma += v; n++; }
    }
    W[p] = soma / n;
    for (let r = 0; r < R; r++) if (elig[p * R + r]) sh[p * R + r] = w[p * R + r] / soma;
  }

  const vagasPapel = cols.map(function (c) { return D * c; });
  const S = vagasPapel.reduce(function (a, b) { return a + b; }, 0);

  // Meta ideal com teto D (redistribui o excesso de quem estoura).
  const E = new Float64Array(P);
  const fixo = new Uint8Array(P);
  let restante = S;
  for (let it = 0; it <= P; it++) {
    let somaLivre = 0;
    for (let p = 0; p < P; p++) if (!fixo[p]) somaLivre += W[p];
    if (somaLivre <= 0) break;
    const L = restante / somaLivre;
    let mudou = false;
    for (let p = 0; p < P; p++) {
      if (!fixo[p] && W[p] * L > D + 1e-9) { fixo[p] = 1; E[p] = D; restante -= D; mudou = true; }
    }
    if (!mudou) { for (let p = 0; p < P; p++) if (!fixo[p]) E[p] = W[p] * L; break; }
  }

  const MU = 0.5, PISO = 40, COOL = 40, ESTOURO = 1000;
  // Máximo de vezes que alguém cabe numa função respeitando a folga. Se a função
  // tem pouca gente e o teto é impossível, ele é relaxado só o necessário.
  const capFolga = Math.ceil(D / (opcoes.folgaMesmaFuncao + 1));
  const capPapel = listasPorPapel.map(function (lst, r) {
    return Math.max(capFolga, Math.ceil(vagasPapel[r] / lst.length));
  });
  const usarPiso = opcoes.minAparicoes > 0 && S >= P * opcoes.minAparicoes;
  const q = new Int16Array(P * R);
  const T = new Int16Array(P);

  function custoPessoa(p) {
    const t = T[p];
    let c = (t - E[p]) * (t - E[p]) / W[p];
    if (t > D) c += ESTOURO * (t - D) * (t - D);
    if (usarPiso && t < opcoes.minAparicoes) { const f = opcoes.minAparicoes - t; c += PISO * f * f; }
    for (let r = 0; r < R; r++) {
      const i = p * R + r;
      if (!elig[i]) continue;
      const dv = q[i] - t * sh[i];
      c += MU * dv * dv / w[i];
      if (q[i] > capPapel[r]) { const ex = q[i] - capPapel[r]; c += COOL * ex * ex; }
      if (q[i] > D) c += ESTOURO * (q[i] - D) * (q[i] - D);
    }
    return c;
  }

  // Distribuição inicial gulosa: funções mais escassas primeiro; cada vaga vai
  // para quem aumenta menos o custo (desempate aleatório).
  const ordem = [];
  for (let r = 0; r < R; r++) ordem.push(r);
  ordem.sort(function (a, b) {
    return listasPorPapel[a].length / cols[a] - listasPorPapel[b].length / cols[b];
  });
  ordem.forEach(function (r) {
    const lst = listasPorPapel[r];
    for (let u = 0; u < vagasPapel[r]; u++) {
      let melhor = -1, melhorDelta = Infinity;
      for (let k = 0; k < lst.length; k++) {
        const p = lst[k];
        const antes = custoPessoa(p);
        q[p * R + r]++; T[p]++;
        const delta = custoPessoa(p) - antes + rng() * 1e-6;
        q[p * R + r]--; T[p]--;
        if (delta < melhorDelta) { melhorDelta = delta; melhor = p; }
      }
      q[melhor * R + r]++; T[melhor]++;
    }
  });

  // Refino por têmpera simulada: move 1 unidade entre pessoas (mesma função) ou
  // faz uma troca em triângulo que mantém o total de quem faz várias funções.
  const multi = [];
  for (let p = 0; p < P; p++) {
    let n = 0;
    for (let r = 0; r < R; r++) if (elig[p * R + r]) n++;
    if (n >= 2) multi.push(p);
  }
  let J = 0;
  for (let p = 0; p < P; p++) J += custoPessoa(p);
  let melhorJ = J;
  const melhorQ = q.slice();

  const iter = Math.min(80000, 6000 + P * R * 400);
  const T0 = 1.5, Tf = 0.01;
  for (let i = 0; i < iter; i++) {
    const temp = T0 * Math.pow(Tf / T0, i / iter);
    let tipo = rng() < 0.6 ? 1 : 2;
    if (tipo === 2 && multi.length === 0) tipo = 1;

    if (tipo === 1) {
      const r = (rng() * R) | 0;
      const lst = listasPorPapel[r];
      if (lst.length < 2) continue;
      const a = lst[(rng() * lst.length) | 0];
      const b = lst[(rng() * lst.length) | 0];
      if (a === b || q[a * R + r] <= 0) continue;
      const antes = custoPessoa(a) + custoPessoa(b);
      q[a * R + r]--; T[a]--; q[b * R + r]++; T[b]++;
      const delta = custoPessoa(a) + custoPessoa(b) - antes;
      if (delta <= 0 || rng() < Math.exp(-delta / temp)) {
        J += delta;
        if (J < melhorJ - 1e-9) { melhorJ = J; melhorQ.set(q); }
      } else {
        q[a * R + r]++; T[a]++; q[b * R + r]--; T[b]--;
      }
    } else {
      // z entrega 1 vaga de r1 para a e assume 1 vaga de r2 que era de b.
      const z = multi[(rng() * multi.length) | 0];
      const rolesZ = [];
      for (let r = 0; r < R; r++) if (elig[z * R + r]) rolesZ.push(r);
      const r1 = rolesZ[(rng() * rolesZ.length) | 0];
      const r2 = rolesZ[(rng() * rolesZ.length) | 0];
      if (r1 === r2 || q[z * R + r1] <= 0) continue;
      const l1 = listasPorPapel[r1], l2 = listasPorPapel[r2];
      const a = l1[(rng() * l1.length) | 0];
      const b = l2[(rng() * l2.length) | 0];
      if (a === z || b === z || q[b * R + r2] <= 0) continue;
      const antes = custoPessoa(z) + custoPessoa(a) + (b !== a ? custoPessoa(b) : 0);
      q[z * R + r1]--; q[a * R + r1]++; T[a]++;
      q[z * R + r2]++; q[b * R + r2]--; T[b]--;
      const depois = custoPessoa(z) + custoPessoa(a) + (b !== a ? custoPessoa(b) : 0);
      const delta = depois - antes;
      if (delta <= 0 || rng() < Math.exp(-delta / temp)) {
        J += delta;
        if (J < melhorJ - 1e-9) { melhorJ = J; melhorQ.set(q); }
      } else {
        q[z * R + r1]++; q[a * R + r1]--; T[a]--;
        q[z * R + r2]--; q[b * R + r2]++; T[b]++;
      }
    }
  }

  q.set(melhorQ);
  for (let p = 0; p < P; p++) {
    let t = 0;
    for (let r = 0; r < R; r++) t += q[p * R + r];
    T[p] = t;
    if (t > D) {
      throw new Error('Não foi possível distribuir as vagas: "' + dados.nomes[p] + '" ficaria com mais vagas do que dias.');
    }
  }
  return { q: q, T: T, E: E, W: W, w: w, J: melhorJ };
}

// ----------------------------------------------------------------------------
//  Etapa 3 — CALENDÁRIO: dia a dia, atribuição ótima (algoritmo húngaro)
//
//  Custo de colocar a pessoa p na vaga s do dia d (quanto menor, melhor):
//    − "atraso" em relação ao ritmo ideal (cada pessoa tem uma fase aleatória)
//    − preferência pela função em que ainda tem mais cota
//    + penalidade se já cumpriu a cota (função ou total)
//    + penalidade alta se repetir a função dentro da folga
//    + penalidade pequena se aparecer em reuniões consecutivas
// ----------------------------------------------------------------------------
function montarCalendario_(dados, cotas, opcoes, rng) {
  const { P, R, D, S, elig, slotRole } = dados;
  const q = cotas.q, Tp = cotas.T;
  const gap = opcoes.folgaMesmaFuncao;

  const usoPR = new Int16Array(P * R);
  const usoP = new Int16Array(P);
  const ultMesma = new Int16Array(P * R).fill(-100);
  const ultQualquer = new Int16Array(P).fill(-100);
  const fase = new Float64Array(P);
  for (let p = 0; p < P; p++) fase[p] = rng();

  const grade = [];
  for (let d = 0; d < D; d++) {
    const custo = [];
    for (let s = 0; s < S; s++) {
      const r = slotRole[s];
      const linha = new Array(P);
      for (let p = 0; p < P; p++) {
        const pr = p * R + r;
        if (!elig[pr]) { linha[p] = PROIBIDO_; continue; }
        let c = rng() * 0.05;
        const T = Tp[p];
        const restPR = q[pr] - usoPR[pr];
        if (T <= 0 || usoP[p] >= T) {
          c += 16;
        } else if (restPR <= 0) {
          c += 8;
        } else {
          const proxima = (usoP[p] + fase[p]) * D / T;
          let atraso = d - proxima;
          if (atraso > 6) atraso = 6; else if (atraso < -6) atraso = -6;
          c -= atraso;
          c -= restPR / Math.max(1, T - usoP[p]);
        }
        const dm = d - ultMesma[pr];
        if (dm >= 1 && dm <= gap) c += 60;
        if (ultQualquer[p] === d - 1) c += 2;
        linha[p] = c;
      }
      custo.push(linha);
    }

    const atrib = hungaro_(custo, S, P);
    const linhaGrade = new Int16Array(S);
    for (let s = 0; s < S; s++) {
      const p = atrib[s];
      if (p < 0 || !elig[p * R + slotRole[s]]) {
        throw new Error("Não foi possível preencher todas as vagas do dia " + (d + 1) + ".");
      }
      linhaGrade[s] = p;
    }
    for (let s = 0; s < S; s++) {
      const p = linhaGrade[s], r = slotRole[s];
      usoPR[p * R + r]++; usoP[p]++;
      ultMesma[p * R + r] = d; ultQualquer[p] = d;
    }
    grade.push(linhaGrade);
  }
  return grade;
}

// Algoritmo húngaro (custo mínimo) para n linhas ≤ m colunas. Retorna, para cada
// linha, o índice da coluna escolhida.
function hungaro_(custo, n, m) {
  const INF = 1e15;
  const u = new Array(n + 1).fill(0);
  const v = new Array(m + 1).fill(0);
  const p = new Array(m + 1).fill(0);
  const way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(m + 1).fill(INF);
    const usado = new Array(m + 1).fill(false);
    do {
      usado[j0] = true;
      const i0 = p[j0];
      let delta = INF, j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (!usado[j]) {
          const cur = custo[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
      }
      for (let j = 0; j <= m; j++) {
        if (usado[j]) { u[p[j]] += delta; v[j] -= delta; } else { minv[j] -= delta; }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const res = new Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j] !== 0) res[p[j] - 1] = j - 1;
  return res;
}

// ----------------------------------------------------------------------------
//  Etapa 4 — REFINO por trocas (têmpera simulada)
//  Regras duras (nunca violadas): 1 vaga por pessoa por dia; só funções em que
//  a pessoa está cadastrada. O resto entra no custo.
// ----------------------------------------------------------------------------
const PESO_COTA_ = 30;     // por (vaga de diferença)² em cada pessoa/função
const PESO_FOLGA_ = 40;    // repetir a mesma função dentro da folga
const PESO_SEGUIDO_ = 3;   // aparecer em duas reuniões seguidas (qualquer função)
const PESO_ESPACO_ = 0.8;  // intervalo entre aparições diferente do ideal
const PESO_COLUNA_ = 4;    // desequilíbrio entre colunas da mesma função

function criarAvaliador_(dados, cotas, opcoes) {
  const { P, R, D, S, slotRole, cols, slotStart } = dados;
  const q = cotas.q, Tp = cotas.T;
  const gap = opcoes.folgaMesmaFuncao;
  const cnt = new Int16Array(P * R);
  const colCnt = new Int16Array(P * S);
  const ultMesma = new Int16Array(P * R);
  const ultQualquer = new Int16Array(P);
  const intervaloIdeal = new Float64Array(P);
  for (let p = 0; p < P; p++) intervaloIdeal[p] = Tp[p] > 1 ? D / Tp[p] : 0;

  return function avaliar(grade) {
    cnt.fill(0); colCnt.fill(0); ultMesma.fill(-100); ultQualquer.fill(-100);
    let c = 0;
    for (let d = 0; d < D; d++) {
      const linha = grade[d];
      for (let s = 0; s < S; s++) {
        const p = linha[s], pr = p * R + slotRole[s];
        cnt[pr]++; colCnt[p * S + s]++;
        const dm = d - ultMesma[pr];
        if (dm <= gap) c += PESO_FOLGA_ * (gap + 1 - dm);
        const la = ultQualquer[p];
        if (la >= 0) {
          const g = d - la;
          if (g === 1) c += PESO_SEGUIDO_;
          if (intervaloIdeal[p] > 0) { const e = g - intervaloIdeal[p]; c += PESO_ESPACO_ * e * e; }
        }
        ultMesma[pr] = d; ultQualquer[p] = d;
      }
    }
    for (let i = 0; i < P * R; i++) {
      const df = cnt[i] - q[i];
      if (df !== 0) c += PESO_COTA_ * df * df;
    }
    for (let p = 0; p < P; p++) {
      for (let r = 0; r < R; r++) {
        const nCols = cols[r];
        const n = cnt[p * R + r];
        if (nCols < 2 || n < 2) continue;
        let mn = 32767, mx = -1;
        for (let k = 0; k < nCols; k++) {
          const v = colCnt[p * S + slotStart[r] + k];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        const ex = (mx - mn) - (n % nCols === 0 ? 0 : 1);
        if (ex > 0) c += PESO_COLUNA_ * ex * ex;
      }
    }
    return c;
  };
}

function naLinha_(linha, pessoa, ignorar, S) {
  for (let k = 0; k < S; k++) if (k !== ignorar && linha[k] === pessoa) return true;
  return false;
}

function refinarCalendario_(dados, cotas, grade0, opcoes, rng) {
  const { R, D, S, elig, slotRole, listasPorPapel } = dados;
  const avaliar = criarAvaliador_(dados, cotas, opcoes);

  const atual = grade0.map(function (l) { return l.slice(); });
  const melhor = grade0.map(function (l) { return l.slice(); });
  let custoAtual = avaliar(atual);
  let custoMelhor = custoAtual;

  const iterMax = Math.min(opcoes.iteracoesMax, Math.max(20000, D * S * 2000));
  const t0 = Date.now();
  const TEMP_INICIAL = 10, TEMP_FINAL = 0.05;
  let temp = TEMP_INICIAL;

  for (let i = 0; i < iterMax; i++) {
    if ((i & 255) === 0) {
      const prog = Math.max(i / iterMax, (Date.now() - t0) / opcoes.tempoMaxMs);
      if (prog >= 1) break;
      temp = TEMP_INICIAL * Math.pow(TEMP_FINAL / TEMP_INICIAL, prog);
    }

    if (rng() < 0.6) {
      // Troca o conteúdo de duas vagas (mesmo dia ou dias diferentes).
      const d1 = (rng() * D) | 0, s1 = (rng() * S) | 0;
      const d2 = (rng() * D) | 0, s2 = (rng() * S) | 0;
      if (d1 === d2 && s1 === s2) continue;
      const a = atual[d1][s1], b = atual[d2][s2];
      if (a === b) continue;
      if (!elig[a * R + slotRole[s2]] || !elig[b * R + slotRole[s1]]) continue;
      if (d1 !== d2 && (naLinha_(atual[d1], b, s1, S) || naLinha_(atual[d2], a, s2, S))) continue;
      atual[d1][s1] = b; atual[d2][s2] = a;
      const novo = avaliar(atual);
      const delta = novo - custoAtual;
      if (delta <= 0 || rng() < Math.exp(-delta / temp)) {
        custoAtual = novo;
      } else {
        atual[d1][s1] = a; atual[d2][s2] = b;
        continue;
      }
    } else {
      // Troca a pessoa de uma vaga por outra elegível que não esteja no dia.
      const d = (rng() * D) | 0, s = (rng() * S) | 0;
      const a = atual[d][s];
      const lst = listasPorPapel[slotRole[s]];
      const c = lst[(rng() * lst.length) | 0];
      if (c === a || naLinha_(atual[d], c, s, S)) continue;
      atual[d][s] = c;
      const novo = avaliar(atual);
      const delta = novo - custoAtual;
      if (delta <= 0 || rng() < Math.exp(-delta / temp)) {
        custoAtual = novo;
      } else {
        atual[d][s] = a;
        continue;
      }
    }

    if (custoAtual < custoMelhor - 1e-9) {
      custoMelhor = custoAtual;
      for (let d = 0; d < D; d++) melhor[d].set(atual[d]);
    }
  }
  return melhor;
}

// ----------------------------------------------------------------------------
//  Etapa 5 — resultado, resumo por pessoa e avisos
// ----------------------------------------------------------------------------
// Conta aparições por pessoa/função e lista as repetições dentro da folga.
function analisarGrade_(dados, grade, gap) {
  const { P, R, D, S, slotRole } = dados;
  const cnt = new Int16Array(P * R);
  const ultMesma = new Int16Array(P * R).fill(-100);
  const repeticoes = [];
  for (let d = 0; d < D; d++) {
    for (let s = 0; s < S; s++) {
      const p = grade[d][s], pr = p * R + slotRole[s];
      cnt[pr]++;
      if (d - ultMesma[pr] <= gap) repeticoes.push({ p: p, r: slotRole[s], d1: ultMesma[pr], d2: d });
      ultMesma[pr] = d;
    }
  }
  return { cnt: cnt, repeticoes: repeticoes };
}

function empacotarResultado_(dados, cotas, grade, opcoes, rotulos) {
  const { P, R, D, S, nomes, papeis, elig, xs } = dados;
  const rot = function (d) { return (rotulos && rotulos[d]) ? rotulos[d] : "dia " + (d + 1); };
  const analise = analisarGrade_(dados, grade, opcoes.folgaMesmaFuncao);
  const cnt = analise.cnt;
  const repeticoes = analise.repeticoes;

  const avisos = [];
  // Uma linha por pessoa/função (em vez de uma por repetição).
  const agrupado = new Map();
  repeticoes.forEach(function (v) {
    const chave = v.p + "|" + v.r;
    const g = agrupado.get(chave);
    if (g) g.n++; else agrupado.set(chave, { p: v.p, r: v.r, n: 1, d1: v.d1, d2: v.d2 });
  });
  agrupado.forEach(function (g) {
    avisos.push(
      nomes[g.p] + " repete em " + papeis[g.r] + " com pouca folga" +
      (g.n > 1 ? " (" + g.n + " vezes; ex.: " : " (") + rot(g.d1) + " e " + rot(g.d2) + ")."
    );
  });
  const pisoViavel = opcoes.minAparicoes > 0 && S >= P * opcoes.minAparicoes;

  const pessoas = [];
  for (let p = 0; p < P; p++) {
    let realizado = 0;
    const porFuncao = [];
    const x = [];
    for (let r = 0; r < R; r++) {
      realizado += cnt[p * R + r];
      porFuncao.push(cnt[p * R + r]);
      x.push(elig[p * R + r] ? xs[p * R + r] : null);
    }
    if (cotas.T[p] !== realizado) {
      avisos.push(nomes[p] + ": o planejado eram " + cotas.T[p] + " vez(es), mas ficou com " + realizado + ".");
    }
    if (realizado === 0 && pisoViavel) {
      avisos.push(nomes[p] + " não foi escalado(a) nenhuma vez.");
    }
    pessoas.push({
      nome: nomes[p], x: x, peso: cotas.W[p], metaIdeal: cotas.E[p],
      cota: cotas.T[p], realizado: realizado, porFuncao: porFuncao,
    });
  }

  const nomesGrade = [];
  for (let d = 0; d < D; d++) {
    const linha = [];
    for (let s = 0; s < S; s++) linha.push(nomes[grade[d][s]]);
    nomesGrade.push(linha);
  }
  return { grade: nomesGrade, resumo: { papeis: papeis, pessoas: pessoas }, avisos: avisos };
}

// Permite testar o motor no Node (ignorado dentro do Apps Script).
if (typeof module !== "undefined" && module.exports) {
  module.exports = { gerarEscala_: gerarEscala_, hungaro_: hungaro_, criarRng_: criarRng_ };
}
