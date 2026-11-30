# Módulo de Machine Learning

```
app/ml/
├── features.py            # carrega histórico (CSV ou vw_daily_sales) + engenharia de features
├── holidays.py             # calendário de datas comerciais (BR) usado pelo Prophet
├── prophet_model.py         # treino/avaliação/previsão futura — série por categoria
├── random_forest_model.py   # RF x HistGradientBoosting — demanda por variante, com intervalo p10–p90
├── restock_policy.py         # ponto de pedido + estoque de segurança, reconciliação Prophet→RF (funções puras)
├── train.py                  # orquestração: treina os dois modelos, avalia, grava no Postgres
└── artifacts/                 # modelos treinados (.json do Prophet, .joblib do RF), gitignored
```

## Fluxo de dados

```
vw_daily_sales (Postgres)  ─┐
                             ├─► features.py ─► prophet_model.py   ─► ml_predictions (category_id)
sales_history.csv (Etapa 6)─┘                └► random_forest_model.py ─► ml_predictions (variant_id)
                                                                    │
                                                                    └─► restock_suggestions (status=pendente)
```

`app/api/v1/endpoints/predictions.py` (Etapa 2) lê dessas mesmas tabelas,
com Redis como cache de leitura. Cada treino grava um **lote novo** (o
histórico fica para auditoria); a API devolve só o lote mais recente de cada
alvo (`generated_at` máximo), e o treino invalida as chaves `prediction:*`
no Redis ao terminar. Sugestões pendentes de uma variante são atualizadas
em vez de duplicadas.

## Por que dois modelos, e não um só

- **Prophet** responde "QUANDO vender mais" — sazonalidade semanal, mensal e
  datas comerciais, por categoria. É a base para decisões de antecipação de
  compra (ex: comprar casacos antes do inverno).
- **Random Forest** responde "O QUE vai vender mais" — dado categoria,
  tamanho, cor e preço de cada variante específica, prevê o volume de demanda
  esperado. É a base para a sugestão de reposição por item.

Um modelo de série temporal (Prophet) não tem como usar atributos categóricos
por item (tamanho/cor) como features; um modelo de regressão tabular (Random
Forest) não modela nativamente sazonalidade de calendário da mesma forma que
o Prophet. Por isso os dois são complementares, e não substituíveis um pelo
outro — exatamente como especificado no projeto de pesquisa do TCC.

## Integração Prophet → reposição

Antes, só o Random Forest gerava sugestões e o Prophet alimentava apenas o
gráfico. Agora a reposição usa os dois (reconciliação **top-down**):

1. O Prophet prevê o total diário de cada categoria; soma-se o horizonte de
   reposição (`ML_RESTOCK_HORIZON_DAYS`, padrão 30 dias).
2. O Random Forest prevê a demanda do mês alvo de cada variante (convertida
   para o mesmo horizonte).
3. O total da categoria é distribuído entre as variantes **na proporção** do
   RF. Assim a sazonalidade do Prophet (inverno, Black Friday, Natal) chega à
   sugestão por SKU, e o RF continua decidindo quais variantes vendem mais.
   Sem previsão do Prophet para a categoria (ou com RF zerado), fica o RF.
4. O campo `notes` da sugestão registra qual previsão foi usada
   (`prophet+rf` com o fator aplicado, `rf` ou `fallback:*`).

Variantes ativas **sem histórico** recebem a mediana da demanda das variantes
da mesma categoria+tamanho (senão da categoria, senão `min_quantity`).

## Política de reposição (ponto de pedido)

Substitui a regra antiga `previsto × 1,3` (`restock_policy.py`):

```
demanda_diaria     = previsão do horizonte / dias do horizonte
estoque_seguranca  = z × sigma_demanda_diaria × √lead_time
ponto_pedido       = max(demanda_diaria × lead_time + estoque_seguranca, min_quantity)
posicao_estoque    = estoque_atual + em_transito − reservado
se posicao_estoque ≤ ponto_pedido → sugerir max_quantity − posicao_estoque (mínimo 1)
```

- `lead_time` (`ML_RESTOCK_LEAD_TIME_DAYS`, padrão 15) e nível de serviço
  (`ML_RESTOCK_SERVICE_LEVEL`, padrão 95% → z ≈ 1,65) vêm de `app/core/config.py`.
- `sigma` vem do intervalo p10–p90 do modelo (percentis das árvores do RF ou
  modelos quantílicos do HistGradientBoosting), escalado pela reconciliação;
  sem intervalo, assume Poisson (`√média`).
- **Em trânsito** (heurística): soma das sugestões `aprovada` da variante
  sem nenhuma movimentação de `entrada` registrada depois da aprovação.
- **Reservado** = 0: o estoque já é baixado na criação do pedido
  (`order_service` → `apply_movement`), então pedidos pendentes não estão em
  `inventory.quantity`.
- Os valores usados (demanda prevista, estoque, em trânsito, estoque de
  segurança, ponto de pedido, dias de cobertura, lead time) ficam gravados
  na própria sugestão e aparecem na tela de sugestões do admin.

A sugestão continua nascendo `pendente`: **o gestor sempre aprova ou
rejeita**, e nenhuma compra/entrada de estoque é automática.

## Ruptura de estoque (demanda censurada)

No modo `--source db`, o saldo diário de cada variante é reconstruído a
partir de `inventory_movements` (andando para trás a partir do saldo atual).
Dias com saldo zero viram `y = NaN` no Prophet quando as variantes zeradas
somam ≥ 30% da demanda da categoria, e meses com ≥
`ML_STOCKOUT_MIN_DAYS_PER_MONTH` dias zerados saem do treino do RF. No modo
`--source csv` não há movimentações, e esse passo é pulado.

## Métricas e critérios de aceitação

Ver [`docs/ml-results.md`](../../../docs/ml-results.md) para os números reais
obtidos, a discussão sobre por que o MAE atende ao critério do TCC e o MAPE
não (piso estatístico de ruído em processos de contagem/Poisson para baixo
volume), e a recomendação de métrica primária para a defesa.

## Rodando o treinamento

```bash
cd backend
.venv/Scripts/activate
python -m app.ml.train --source csv    # offline: só imprime métricas, não toca no banco
python -m app.ml.train --source db     # produção: grava métricas + previsões + sugestões de reposição
```

Testes (sem banco): `pytest` a partir de `backend/`.

Pré-requisito do modo `--source csv`: rodar antes o gerador da Etapa 6
(`database/seed/generate_synthetic_sales.py`), que cria
`database/seed/output/sales_history.csv`.
