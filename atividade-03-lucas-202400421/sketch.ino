#include <Arduino.h>

// Definição de Pinos
const int PINO_SPO2 = 34;    // Potenciômetro simulando Wearable
const int PINO_ALERTA = 2;   // LED vermelho simulando Pager da Enfermagem

// Janela Deslizante (Sliding Window)
const unsigned long INTERVALO_LEITURA = 1000; // 1 segundo
unsigned long ultimoTempo = 0;
const int TAMANHO_JANELA = 30; // Guarda as últimas 30 leituras
int leituras[TAMANHO_JANELA];
int indiceLeitura = 0;
int totalLeituras = 0;

// Máquina de Estados
enum EstadoSistema 
{
  NORMAL,
  CRITICO 
};

EstadoSistema estadoAtual = NORMAL;
unsigned long seqId = 1;

void emitirEventoJSON(String stateStr, int mediaAtual) {
  Serial.println("{");
  Serial.println("  \"eventType\": \"LeituraSpO2\",");
  Serial.println("  \"deviceId\": \"oximetro-pulso-wearable-01\",");
  Serial.println("  \"entityId\": \"paciente-leito-A\",");
  Serial.print("  \"eventTimeMs\": "); Serial.print(millis()); Serial.println(",");
  Serial.print("  \"sequence\": "); Serial.print(seqId++); Serial.println(",");
  Serial.print("  \"value\": "); Serial.print(mediaAtual); Serial.println(",");
  Serial.println("  \"unit\": \"%\",");
  Serial.print("  \"state\": \""); Serial.print(stateStr); Serial.println("\"");
  Serial.println("}");
}

void setup() {
  Serial.begin(115200);
  delay(200); // Aguarda a inicialização da UART virtual

  pinMode(PINO_SPO2, INPUT);
  pinMode(PINO_ALERTA, OUTPUT);
  digitalWrite(PINO_ALERTA, LOW);
  
  // Inicializa o buffer com o paciente saudável (100% SpO2)
  for(int i = 0; i < TAMANHO_JANELA; i++) {
    leituras[i] = 100; 
  }
  totalLeituras = TAMANHO_JANELA * 100;
  
  Serial.println(">>> Sistema Inicializado: Monitoramento de SpO2 <<<");
}

void loop() {
  if (millis() - ultimoTempo >= INTERVALO_LEITURA) {
    ultimoTempo = millis();
    
    // 1. LEITURA E VALIDAÇÃO (Mapeia o potenciômetro de 0-4095 para 60-100% de SpO2)
    int valorBruto = analogRead(PINO_SPO2);
    int spo2Atual = map(valorBruto, 0, 4095, 60, 100); 
    
    // 2. PROCESSAMENTO TEMPORAL (Atualiza Sliding Window)
    totalLeituras = totalLeituras - leituras[indiceLeitura];
    leituras[indiceLeitura] = spo2Atual;
    totalLeituras = totalLeituras + leituras[indiceLeitura];
    indiceLeitura = (indiceLeitura + 1) % TAMANHO_JANELA;
    
    int mediaSpO2 = totalLeituras / TAMANHO_JANELA;
    
    // Logs de observabilidade
    Serial.print("[INFO] SpO2 Lida: "); Serial.print(spo2Atual);
    Serial.print("% | Média da Janela (30s): "); Serial.print(mediaSpO2);
    Serial.print("% | Estado: "); Serial.println(estadoAtual == NORMAL ? "NORMAL" : "CRITICO");
    
    // 3. DECISÃO E ATUAÇÃO COM HISTERESE
    if (estadoAtual == NORMAL) {
      if (mediaSpO2 < 90) {
        estadoAtual = CRITICO;
        digitalWrite(PINO_ALERTA, HIGH); // Liga o atuador
        emitirEventoJSON("CRITICO", mediaSpO2);
        Serial.println(">>> ALERTA: Média de SpO2 Crítica! Acionando Pager. <<<");
      }
    } else if (estadoAtual == CRITICO) {
      // Histerese: O alarme não desliga em 90% para evitar oscilação. 
      // O paciente deve estabilizar em pelo menos 93% para cessar o alerta.
      if (mediaSpO2 >= 93) {
        estadoAtual = NORMAL;
        digitalWrite(PINO_ALERTA, LOW); // Desliga atuador
        emitirEventoJSON("NORMAL", mediaSpO2);
        Serial.println(">>> REARME: Paciente estabilizado. Desligando Pager. <<<");
      }
    }
  }

  delay(10); // Libera processamento para a simulação WebAssembly e flush do Serial
}