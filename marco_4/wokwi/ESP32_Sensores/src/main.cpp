#include <WiFi.h>
#include "DHT.h"
#include <math.h>
#include <PubSubClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h> 
  
const char * PROGMEM thingspeak_ca_cert = \
  "-----BEGIN CERTIFICATE-----\n" \
  "MIIDjjCCAnagAwIBAgIQAzrx5qcRqaC7KGSxHQn65TANBgkqhkiG9w0BAQsFADBh\n" \
  "MQswCQYDVQQGEwJVUzEVMBMGA1UEChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3\n" \
  "d3cuZGlnaWNlcnQuY29tMSAwHgYDVQQDExdEaWdpQ2VydCBHbG9iYWwgUm9vdCBH\n" \
  "MjAeFw0xMzA4MDExMjAwMDBaFw0zODAxMTUxMjAwMDBaMGExCzAJBgNVBAYTAlVT\n" \
  "MRUwEwYDVQQKEwxEaWdpQ2VydCBJbmMxGTAXBgNVBAsTEHd3dy5kaWdpY2VydC5j\n" \
  "b20xIDAeBgNVBAMTF0RpZ2lDZXJ0IEdsb2JhbCBSb290IEcyMIIBIjANBgkqhkiG\n" \
  "9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuzfNNNx7a8myaJCtSnX/RrohCgiN9RlUyfuI\n" \
  "2/Ou8jqJkTx65qsGGmvPrC3oXgkkRLpimn7Wo6h+4FR1IAWsULecYxpsMNzaHxmx\n" \
  "1x7e/dfgy5SDN67sH0NO3Xss0r0upS/kqbitOtSZpLYl6ZtrAGCSYP9PIUkY92eQ\n" \
  "q2EGnI/yuum06ZIya7XzV+hdG82MHauVBJVJ8zUtluNJbd134/tJS7SsVQepj5Wz\n" \
  "tCO7TG1F8PapspUwtP1MVYwnSlcUfIKdzXOS0xZKBgyMUNGPHgm+F6HmIcr9g+UQ\n" \
  "vIOlCsRnKPZzFBQ9RnbDhxSJITRNrw9FDKZJobq7nMWxM4MphQIDAQABo0IwQDAP\n" \
  "BgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUTiJUIBiV\n" \
  "5uNu5g/6+rkS7QYXjzkwDQYJKoZIhvcNAQELBQADggEBAGBnKJRvDkhj6zHd6mcY\n" \
  "1Yl9PMWLSn/pvtsrF9+wX3N3KjITOYFnQoQj8kVnNeyIv/iPsGEMNKSuIEyExtv4\n" \
  "NeF22d+mQrvHRAiGfzZ0JFrabA0UWTW98kndth/Jsw1HKj2ZL7tcu7XUIOGZX1NG\n" \
  "Fdtom/DzMNU+MeKNhJ7jitralj41E6Vf8PlwUHBHQRFXGU7Aj64GxJUTFy8bJZ91\n" \
  "8rGOmaFvE7FBcf6IKshPECBV1/MUReXgRPTqh5Uykw7+U0b6LJ3/iyK5S9kJRaTe\n" \
  "pLiaWN0bfVKfjllDiIGknibVb63dDcY3fe0Dkhvld1927jyNxF1WW6LZZm6zNTfl\n" \
  "MrY=\n" \
  "-----END CERTIFICATE-----\n";

#define mqttPort 8883
WiFiClientSecure client; 
const char* ssid = "Wokwi-GUEST";
const char* password = "";

const char* server = "mqtt3.thingspeak.com";
int status = WL_IDLE_STATUS; 
int connectionDelay = 1;
PubSubClient mqttClient( client );

// Segredos injetados em tempo de build (scripts/inject_env.py + .env ou ambiente).
#include "mqtt_secrets.h"
#if !defined(MQTT_CLIENT_ID) || !defined(MQTT_USERNAME) || !defined(MQTT_PASSWORD)
#error "Defina MQTT_CLIENT_ID, MQTT_USERNAME e MQTT_PASSWORD no .env (veja .env.example)"
#endif
const char* mqtt_client_id = MQTT_CLIENT_ID;
const char* mqtt_username  = MQTT_USERNAME;
const char* mqtt_password  = MQTT_PASSWORD;

#define SensoresChannelID 3499366
#define AtuadoresChannelID 3540202

#define DHTPIN 26
#define DHTTYPE DHT22
DHT dht(DHTPIN, DHTTYPE);
#define MQ2PIN 34         

// Janela deslizante: média das últimas N leituras válidas (buffer circular).
#define WINDOW_SIZE 5
struct SlidingWindow {
  float buf[WINDOW_SIZE];
  int count = 0;
  int head = 0;
  void push(float v) {
    buf[head] = v;
    head = (head + 1) % WINDOW_SIZE;
    if (count < WINDOW_SIZE) count++;
  }
  float average() const {
    float sum = 0.0;
    for (int i = 0; i < count; i++) sum += buf[i];
    return count ? sum / count : 0.0;
  }
};
SlidingWindow winT, winH, winPPM;

void mqttPublish(float t, float h, float ppm) {
  String topicString ="channels/" + String(SensoresChannelID) + "/publish";

  String payload = "field1=" + String(t) + "&field2=" + String(h) + "&field3=" + String(ppm);

  if(mqttClient.publish(topicString.c_str(), payload.c_str())){
    Serial.println("envio sucesso");
  } else {
    Serial.println("erro no envio.");
  }
}

int estadoAC = 2;
int estadoUMI = 2;
int estadoVENT = 2;
float limiteAC = 28.0;

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  String message = "";
  for (int i = 0; i < length; i++) {
    message += (char)payload[i];
  }

  String topicStr = String(topic);

  //Serial.println("novo dado recebido\n");
  //Serial.print(topic);
  //Serial.print("] ");
  //for (int i = 0; i < length; i++) {
    //Serial.print((char)payload[i]);
  //}
  //Serial.println();

  JsonDocument j;
  deserializeJson(j,message);

  String strAC = String(j["field1"]);
  String strUMI = String(j["field2"]);
  String strVENT = String(j["field3"]);

  if (strAC != "null"){
    Serial.println("novo dado recebido\n");
    Serial.println("ar-condicionado: " + strAC);
    estadoAC = strAC.toFloat();
  }
  if (strUMI != "null") {
    Serial.println("umidificador: " + strUMI);
    estadoUMI = strUMI.toFloat();
  }
  if (strVENT != "null") {
    Serial.println("ventilacao: " + strVENT);
    estadoVENT = strVENT.toFloat();
  }
  if (!j["field4"].isNull()) {
    float novoLimite = j["field4"].as<float>();
    if (!isnan(novoLimite) && novoLimite >= 16.0f && novoLimite <= 32.0f) {
      limiteAC = novoLimite;
    }
  }
}

void mqttConnect() {
  // Loop until connected.
  while ( !mqttClient.connected() )
  {
    // Connect to the MQTT broker.
    if ( mqttClient.connect( mqtt_client_id, mqtt_username, mqtt_password ) ) {
      Serial.print( "MQTT to " );
      Serial.print( server );
      Serial.print (" at port ");
      Serial.print( mqttPort );
      Serial.println( " successful." );
    } else {
      Serial.print( "MQTT connection failed, rc = " );
      // See https://pubsubclient.knolleary.net/api.html#state for the failure code explanation.
      Serial.print( mqttClient.state() );
      Serial.println( " Will try again in a few seconds" );
      delay( connectionDelay*1000 );
    }
  }
}

// Subscribe to ThingSpeak channel for updates.
void mqttSubscribe(){
  String myTopic = "channels/"+String(AtuadoresChannelID)+"/subscribe";
  mqttClient.subscribe(myTopic.c_str());
}

void connectWifi() {
  Serial.println("\nconectando wifi\n");
  WiFi.begin(ssid, password);
  while(WiFi.status() != WL_CONNECTED) {
  delay(500);
  }
  Serial.println("wifi conectado\n");
}

struct PontoCalibracao {
  int adc;
  float ppm;
};

const PontoCalibracao curvaMQ2[] = {
  {843, 0.1f},
  {1019, 0.2f},
  {1317, 0.4f},
  {1712, 1.0f},
  {2115, 3.0f},
  {2513, 8.0f},
  {2893, 23.0f},
  {3264, 76.0f},
  {3277, 79.0f},
  {3525, 229.0f},
  {3713, 692.0f},
  {3779, 1148.0f},
  {3830, 1820.0f},
  {3919, 5248.0f},
  {3977, 14454.0f},
  {3982, 15849.0f},
  {4014, 36308.0f},
  {4021, 45709.0f},
  {4031, 66069.0f},
  {4041, 100000.0f}
};
const int NUM_PONTOS = sizeof(curvaMQ2) / sizeof(curvaMQ2[0]);

float calcularPPM(int valorCru) {
  if (valorCru <= curvaMQ2[0].adc) return curvaMQ2[0].ppm;
  if (valorCru >= curvaMQ2[NUM_PONTOS - 1].adc) return curvaMQ2[NUM_PONTOS - 1].ppm;

  float logR = log10f((4095.0f / (float)valorCru) - 1.0f);
  for (int i = 0; i < NUM_PONTOS - 1; i++) {
    if (valorCru <= curvaMQ2[i + 1].adc) {
      float logR0 = log10f((4095.0f / (float)curvaMQ2[i].adc) - 1.0f);
      float logR1 = log10f((4095.0f / (float)curvaMQ2[i + 1].adc) - 1.0f);
      float frac = (logR - logR0) / (logR1 - logR0);
      float logP0 = log10f(curvaMQ2[i].ppm);
      float logP1 = log10f(curvaMQ2[i + 1].ppm);
      return powf(10.0f, logP0 + frac * (logP1 - logP0));
    }
  }
  return curvaMQ2[NUM_PONTOS - 1].ppm;
}

void esperarComMqtt(unsigned long ms) {
  unsigned long inicio = millis();
  while (millis() - inicio < ms) {
    if (mqttClient.connected()) {
      mqttClient.loop();
    }
    delay(100);
  }
}

void setup() {
  Serial.begin(115200);
  
  dht.begin();
  analogSetPinAttenuation(MQ2PIN, ADC_11db);
  pinMode(MQ2PIN, INPUT);

  connectWifi();

  // Configure the MQTT client
  mqttClient.setServer( server, mqttPort ); 

  client.setCACert(thingspeak_ca_cert);

  mqttClient.setCallback(mqttCallback);
  mqttClient.setBufferSize( 2048 );
  mqttClient.setKeepAlive( 60 );
}

void loop() {
  // Reconnect to WiFi if it gets disconnected.
  if (WiFi.status() != WL_CONNECTED) {
    connectWifi();
  }
  
  // Connect if MQTT client is not connected and resubscribe to channel updates.
  if (!mqttClient.connected()) {
    mqttConnect(); 
    mqttSubscribe();
  }

  // Call the loop to maintain connection to the server.
  mqttClient.loop();

  float t = dht.readTemperature();
  float h = dht.readHumidity();
  float ppm = calcularPPM(analogRead(MQ2PIN));
  Serial.printf("Temperatura: %.2f C | Umidade: %.2f %% | Gas: %.2f PPM\r\n", t, h, ppm);

  // Leituras inválidas (inclusive NaN do DHT) são descartadas e não entram na janela.
  bool tOk = !isnan(t) && t >= -40.0 && t <= 80.0;
  bool hOk = !isnan(h) && h >= 0.0 && h <= 100.0;
  bool ppmOk = !isnan(ppm) && ppm >= 0.1 && ppm <= 100000.0;

  if (!tOk) {
    Serial.print("dado invalido de temperatura ");
    Serial.println(t);
  }
  if (!hOk) {
    Serial.print("dado invalido de humidade ");
    Serial.println(h);
  }
  if (!ppmOk) {
    Serial.print("dado invalido de gas inflamavel ");
    Serial.println(ppm);
  }

  if (tOk && hOk && ppmOk) {
    winT.push(t);
    winH.push(h);
    winPPM.push(ppm);
    float avgT = winT.average();
    float avgH = winH.average();
    float avgPPM = winPPM.average();
    Serial.printf("Publicado (media %d/%d): Temperatura: %.2f C | Umidade: %.2f %% | Gas: %.2f PPM\r\n",
                  winT.count, WINDOW_SIZE, avgT, avgH, avgPPM);
    mqttPublish(avgT, avgH, avgPPM);
  }

  esperarComMqtt(8000);

  if (winT.count > 0) {
    float avgT = winT.average();
    float avgH = winH.average();
    float avgPPM = winPPM.average();

    if (estadoAC == 2) {
      Serial.println("ar-condicionado no estado inicial");
    } else if ((avgT > limiteAC && estadoAC == 1) || (avgT <= limiteAC && estadoAC == 0)) {
      Serial.println("ar-condicionado se comportou como esperado");
    } else {
      Serial.print("ar-condicionado nao se comportou como esperado: avgT = ");
      Serial.println(String(avgT) + " estadoAC = " + String(estadoAC));
    }

    if (estadoUMI == 2) {
      Serial.println("umidificador no estado inicial");
    } else if ((avgH < 40.0 && estadoUMI == 1) || (avgH >= 40.0 && estadoUMI == 0)) {
      Serial.println("umidificador se comportou como esperado");
    } else {
      Serial.print("umidificador nao se comportou como esperado: avgH = ");
      Serial.println(String(avgH) + " estadoUMI = " + String(estadoUMI));
    }

    if (estadoVENT == 2) {
      Serial.println("ventilacao no estado inicial");
    } else if ((avgPPM > 2000.0 && estadoVENT == 1) || (avgPPM <= 2000.0 && estadoVENT == 0)) {
      Serial.println("ventilacao se comportou como esperado");
    } else {
      Serial.print("ventilacao nao se comportou como esperado: avgPPM = ");
      Serial.println(String(avgPPM) + " estadoVENT = " + String(estadoVENT));
    }
  }

  Serial.println("aguardando proximo ciclo (16s total)");
  esperarComMqtt(8000);

  Serial.println("\n----\n");
}
