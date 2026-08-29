## Parte 1 - Eventos do sistema

**1. Tipos de evento:**
- **Evento 1:** Medição contínua da Saturação de Oxigênio (SpO2) do paciente.
- **Evento 2:** Medição dos níveis de gases e qualidade do ar (CO2) no ambiente.

**2. Contrato dos eventos:**
- **Evento 1:**
  - **Nome:** `LeituraSpO2`
  - **Produtor:** `oximetro-pulso-wearable-01`
  - **Entidade observada:** `paciente-leito-A`
  - **Tempo do evento:** timestamp (ISO 8601)
  - **Campos:** `saturacao`
  - **Unidade:** Porcentagem (%)
  - **Identificador:** `seq_id` (inteiro incremental)
- **Evento 2:**
  - **Nome:** `LeituraQualidadeAr`
  - **Produtor:** `sensor-gases-parede-02`
  - **Entidade observada:** `quarto-204`
  - **Tempo do evento:** timestamp (ISO 8601)
  - **Campos:** `nivel_co2`
  - **Unidade:** ppm (partes por milhão)
  - **Identificador:** `seq_id` (inteiro incremental)

**3. Exemplos:**
- **Instância do Evento 1:**
```json
{
  "nome": "LeituraSpO2",
  "produtor": "oximetro-pulso-wearable-01",
  "entidade": "paciente-leito-A",
  "tempoEvento": "2026-08-28T23:10:05.000Z",
  "saturacao": 94.5,
  "unidade": "%",
  "seq_id": 4501
}
```
- **Instância do Evento 2:**
```json
{
  "nome": "LeituraQualidadeAr",
  "produtor": "sensor-gases-parede-02",
  "entidade": "quarto-204",
  "tempoEvento": "2026-08-28T23:10:06.000Z",
  "nivel_co2": 850,
  "unidade": "ppm",
  "seq_id": 1120
}
```

**4. Qualidade:**
- **Validação necessária:** Completude (os campos `saturacao` ou `nivel_co2` não podem ser nulos) e validade do valor (o SpO2 deve estar obrigatoriamente entre 0 e 100; CO2 deve ser um valor positivo).
- **Tratamento:** O sistema reconhecerá um evento desatualizado por meio de uma *watermark*. Se a diferença entre o tempo do evento e a *watermark* atual for superior à margem de tolerância de cada tipo de evento, o dado é considerado atrasado. Eventos duplicados serão ignorados ao verificar se o `seq_id` já foi processado na janela atual. Eventos inválidos serão descartados pelo filtro inicial de *schema*.

## Parte 2 - Processamento temporal

**5. Operações:**
- **Fluxo do Evento 1 (SpO2):** Validar (*schema* e limites físicos) -> Filtrar (remover leituras corrompidas) -> Agrupar (por `paciente-leito-A`) -> Agregar (cálculo de média móvel da saturação) -> Detectar (média atingindo um nível crítico) -> Atuar (disparar alerta de enfermagem).
- **Fluxo do Evento 2 (CO2):** Validar (*schema* e limites físicos) -> Filtrar -> Agrupar (por `quarto-204`) -> Agregar (média móvel da qualidade do ar) -> Detectar (ar saturado/viciado) -> Atuar (ligar umidificador/ar-condicionado).

**6. Estado e janela:**
- **Regras:** 
  - Para SpO2: Evitar falsos positivos de quedas bruscas momentâneas. Janela Deslizante (*Sliding Window*) de 30 segundos, avaliada a cada 10 segundos.
  - Para CO2: Avaliar a tendência de piora do ar ambiente. Janela Deslizante (*Sliding Window*) de 5 minutos, avaliada a cada 1 minuto.
- **Estado mantido:** O sistema precisa manter em memória as leituras de saturação dos últimos 30 segundos e as leituras de CO2 dos últimos 5 minutos.

**7. Semântica temporal:**
- **Tempo utilizado:** Tempo do evento (*Event Time*) para ambos.
- **Justificativa:** Em contextos clínicos, a ordem fisiológica da ocorrência do fenômeno (quando o paciente perdeu oxigênio ou quando o ar começou a ficar viciado) é o fator crítico. Usar o tempo de processamento poderia causar diagnósticos tardios ou acionamentos fora de contexto devido a variações na latência da rede.

**8. Eventos atrasados:**
- **Comportamento:** SEPARAR e DESCARTAR (da atuação imediata de borda).
- **Justificativa:** Se um evento relativo a uma janela já processada chegar com atraso severo, ele será descartado da regra de atuação imediata (emergência ou climatização dependem do estado *atual* do paciente/quarto). Porém, o evento será separado e enviado no lote assíncrono para a nuvem para que o histórico (prontuário e logs do hospital) fique íntegro e preciso.

**9. Pseudocódigo:**
```text
// REGRA 1: Saturação de Oxigênio (SpO2)
A CADA 10 segundos FAÇA:
    janela_spo2 = FILTRAR eventos de SpO2 DO "paciente-leito-A" 
                  ONDE tempo_evento ESTÁ NOS ÚLTIMOS 30 segundos
    
    SE janela_spo2 TEM DADOS VALIDOS:
        media_saturacao = MEDIA(janela_spo2.saturacao)
        SE media_saturacao < 90%:
            ATUAR(comando="acionar_emergencia", alvo="painel_enfermagem")

// REGRA 2: Qualidade do Ar (CO2)
A CADA 1 minuto FAÇA:
    janela_co2 = FILTRAR eventos de CO2 DO "quarto-204" 
                 ONDE tempo_evento ESTÁ NOS ÚLTIMOS 5 minutos
    
    SE janela_co2 TEM DADOS VALIDOS:
        media_co2 = MEDIA(janela_co2.nivel_co2)
        SE media_co2 > 1000:
            ATUAR(comando="aumentar_exaustao", alvo="ar_condicionado_quarto")
```

## Parte 3 - Distribuição e resiliência

**10. Distribuição de responsabilidades:**
- **Dispositivo:** Oxímetros e Sensores de Parede amostram os dados brutos e enviam ao gateway do quarto.
- **Borda (Gateway / Raspberry Pi):** Valida esquemas, gerencia as duas janelas temporais (30s e 5m), mantém o estado contínuo, avalia as regras e dispara atuações locais (pager médico e controle do ar-condicionado).
- **Nuvem:** Armazena todos os eventos permanentemente (visão global) para relatórios hospitalares, auditorias e treinamento de modelos preditivos.

**11. Justificativas:**
- **Justificativa 1 (Latência e Confiabilidade):** As janelas de avaliação (SpO2 e CO2) e a execução de respostas imediatas residem na **Borda**. Decisões de resgate à vida e controle de infecção/conforto no quarto possuem baixa tolerância a atrasos de internet e não podem falhar caso a conexão externa do hospital caia.
- **Justificativa 2 (Escala e Visão Global):** O armazenamento permanente reside na **Nuvem**, visto que o gateway de borda tem armazenamento finito. O registro histórico centralizado de vários quartos é essencial para o prontuário eletrônico.

**12. Comportamento diante de falhas:**
- **Falha escolhida:** Indisponibilidade de conexão externa com a rede (nuvem inacessível).
- **Comportamento degradado:** O gateway localizado no quarto perceberá a falta de acesso ao servidor central. O processamento das regras e o acionamento local continuarão operando normalmente na borda (acionando alarmes de SpO2 e regulando o CO2 localmente). O serviço apenas degradará a sincronização em tempo real: o gateway armazenará provisoriamente os eventos críticos em *cache* local. Quando a conexão retornar, efetuará o *upload* pendente.

**13. Diagrama (Fluxo, Comunicação e Local):**
```text
[ DISPOSITIVOS PERIFÉRICOS ]
      |-- (Evento 1: SpO2 - via BLE) ----> [ Oxímetro Wearable ]
      |-- (Evento 2: CO2 - via Wi-Fi) ---> [ Sensor de Gases ]
      |
      v
[ BORDA (Gateway Raspberry Pi no Quarto) ]
      |
      |--> Operações: Validar e Filtrar fluxos independentes
      |--> Janelas Temporais: Deslizante SpO2 (30s) e Deslizante CO2 (5 min)
      |--> Estado: Leituras retidas em memória local (RAM)
      |--> Regras: Média SpO2 < 90%  OU  Média CO2 > 1000 ppm
      |
      +----(Atuação Regra 1)----> [ PAINEL / PAGER ENFERMAGEM ] (Risco de vida)
      +----(Atuação Regra 2)----> [ AR-CONDICIONADO / UMIDIFICADOR ] (Limpeza do ar)
      |
      | (Armazenamento Assíncrono - via MQTT)
      v
[ NUVEM (Servidor Central do Hospital) ]
      |--> Banco de Dados (Prontuários e Histórico Ambiental)
```
